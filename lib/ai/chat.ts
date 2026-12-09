import OpenAI from "openai";
import type { Stream } from "openai/streaming";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHAT_STREAM_CONTENT_TYPE, encodeChatEvent, type ChatEvent, type ChatMessageWire } from "./chat-events.ts";
import { charCount } from "../documents/limits.ts";
import { MAX_CHAT_PROMPT_CHARS, fitHistory, readChatConfig, type HistoryMessage } from "./chat-config.ts";
import { logAiError, logAiUsage, responseFinishReason, responsesRequest, textModel } from "./model.ts";
import { copilotTools } from "./tools/definitions.ts";
import { handleToolCall, type ToolTurnOptions } from "./tools/gateway.ts";
import { attachProposals } from "./tools/proposals.ts";

/**
 * מנוע השיחה — קוד השרת שמשותף לשני העוזרים: עמוד הבית (app/api/conversations) ועמוד הפרויקט (app/api/workspace).
 * כל נתיב אחראי לבדוק שהשיחה שייכת למשתמש ולבחור את הוראות המערכת שלו; המנוע אחראי לכל השאר: בדיקת ההודעה,
 * טעינת ההיסטוריה לפי ההגדרות (chat-config.ts), המכסה הכללית, הקריאה למודל, ושמירת השאלה והתשובה.
 *
 * הסדר בשיחה נקבע לפי seq ולא לפי created_at: שאלה ותשובה נשמרות באותה פקודה ומקבלות שעה זהה (supabase/schema.sql).
 * updated_at של השיחה מתעדכן בטריגר במסד בכל הודעה חדשה, ולא כאן.
 *
 * המנוע לא תלוי ב-Next: הוא מחזיר { status, body }, והנתיב הופך את זה לתגובה. ככה אפשר להריץ אותו גם בבדיקות.
 */

export type ChatResult = { status: number; body: Record<string, unknown> };
const reject = (status: number, error: string): ChatResult => ({ status, body: { error } });

// העמודות שיוצאות לדפדפן — במפורש, ולא שורה שלמה מהמסד
export const MESSAGE_COLUMNS = "id, role, content, created_at";
export const CONVERSATION_LIST_COLUMNS = "id, title, updated_at";

/** כמה הודעות נטענות לתצוגה כשפותחים שיחה: האחרונות, ולא הראשונות */
const MAX_LOADED_MESSAGES = 500;

/**
 * אורך התשובה שהמשתמש רואה, בטוקנים — 2000, הערך שהיה בשיחות עד היום. ‏lib/ai/model.ts מוסיף לזה את המקום
 * לחשיבה וקובע את שאר הפרמטרים. אם החשיבה בכל זאת ניצלה את כל התקרה לפני שנכתב טקסט, התשובה חוזרת ריקה,
 * ומטופלת למטה כשגיאה עם הסבר. מיוצא בשביל ה-runner של ערכת הבדיקות (scripts/eval-run.ts), שמבקש אותו אורך.
 */
export const CHAT_ANSWER_TOKENS = 2000;

type Role = "user" | "assistant";

/**
 * תור אחד כפי שהוא נשלח ל-Responses API (משלב 6 — lib/ai/model.ts, ‏responsesRequest): הוראות המערכת כהודעת developer
 * ראשונה, ואחריה הודעת ההקשר (lib/ai/context.ts — נתונים, לא הוראות), ההיסטוריה (מהישנה לחדשה, אחרי fitHistory), וההודעה
 * החדשה. אותו סדר שנשלח ב-chat.completions עד שלב 6 (system, ההקשר, ההיסטוריה, ההודעה), בצורה של ה-API הזה —
 * EasyInputMessage עם role ו-content (node_modules/openai/resources/responses/responses.d.ts, openai 4.104.0).
 *
 * למה developer ולא השדה instructions: במודלים מ-GPT-6.2 ואילך instructions נשלחות **אחרי** הקלט — "Models starting with
 * GPT-6.2, including Astra and Sol, append these instructions after `input`, beyond eligible cache breakpoints" (מדריך
 * ה-prompt caching של OpenAI, https://developers.openai.com/api/docs/guides/prompt-caching). כך המודל קרא את ההוראות אחרי
 * השיחה, ושום דבר לא נשמר במטמון: בריצה הראשונה עם instructions ‏(evals/runs/2026-12-09-stage6-responses) — 0 טוקנים
 * מהמטמון, מול 37,616 מתוך 46,521 בשלב 4. עם developer בתחילת הקלט (נבדק מול המודל, 9.12.2026): שיחה שנייה עם אותן
 * הוראות — 2,221 טוקנים מהמטמון, והמשך של אותה שיחה — 2,297, בלי שום הגדרה נוספת (המטמון האוטומטי של ה-API).
 * מקום אחד למנוע ול-runner של ערכת הבדיקות.
 */
export function chatTurnInput(system: string, context: string, history: readonly HistoryMessage[], prompt: string) {
  return [
    { role: "developer" as const, content: system },
    { role: "user" as const, content: context },
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: "user" as const, content: prompt },
  ];
}

let configWarned = false;
function chatConfig() {
  const config = readChatConfig(process.env);
  if (!configWarned && config.warnings.length) {
    configWarned = true;
    for (const w of config.warnings) console.warn("[chat] הגדרה לא תקינה:", w);
  }
  return config;
}

/** רושם תקלה של השיחות בלוג של השרת, עם הקידומת [chat] (lib/ai/model.ts) */
export function logChatError(where: string, err: unknown) {
  logAiError("chat", where, err);
}

/** ההודעה של המשתמש: מחרוזת שאחרי trim יש בה טקסט, עד 12,000 תווים. מעל התקרה — סירוב, לא חיתוך. */
export function parsePrompt(value: unknown): string | ChatResult {
  if (typeof value !== "string" || !value.trim()) return reject(400, "כתבו הודעה לפני השליחה.");
  const prompt = value.trim();
  if (charCount(prompt) > MAX_CHAT_PROMPT_CHARS) {
    return reject(413, `ההודעה ארוכה מדי (עד ${MAX_CHAT_PROMPT_CHARS.toLocaleString("he-IL")} תווים).`);
  }
  return prompt;
}

/** ההודעות של שיחה לתצוגה: 500 האחרונות, מהישנה לחדשה */
export async function loadMessages(db: SupabaseClient, conversationId: string) {
  const { data, error } = await db.from("messages").select(MESSAGE_COLUMNS)
    .eq("conversation_id", conversationId).in("role", ["user", "assistant"])
    .order("seq", { ascending: false }).limit(MAX_LOADED_MESSAGES);
  if (error) throw error;
  return (data ?? []).reverse();
}

/**
 * תור אחד בשיחה, בזמן אמת (חוזה האירועים ב-lib/ai/chat-events.ts). השיחה כבר נבדקה בנתיב (שייכת למשתמש ולסוג הנכון).
 *
 * מה שנכשל **לפני** שהתשובה מתחילה — הודעה לא תקינה, אין מפתח, מכסה, ושגיאה של OpenAI על הבקשה עצמה (create זורק לפני
 * שמגיע טקסט) — חוזר כמו קודם: ChatResult עם סטטוס ושגיאה בעברית, והנתיב הופך אותו ל-JSON. משם והלאה — Response עם זרם
 * NDJSON: started, ‏status, ‏text_delta, ובסוף completed (אחרי השמירה) או error.
 *
 * השמירה כמו קודם: השאלה והתשובה נשמרות יחד, ורק כשהתשובה הושלמה. תשובה שנקטעה (שגיאה באמצע, או שהדפדפן ביטל)
 * לא נשמרת בכלל, וגם השאלה לא — כך אין בשיחה שאלה בלי תשובה. כשהדפדפן מבטל (סגר את הדף, עבר שיחה), הקריאה ל-OpenAI
 * מבוטלת דרך AbortController (‏signal ב-RequestOptions של openai 4.104, ‏node_modules/openai/core.d.ts).
 *
 * הביטול מגיע משני מקורות: cancel() של הזרם, ו-requestSignal — ה-signal של הבקשה (req.signal). השני נחוץ כי ניתוק לפני
 * שהזרם מתחיל לעבור לדפדפן לא מגיע ל-cancel(): ב-Next 15.5.29 ‏pipeToNodeResponse חוזרת בלי לקרוא את הזרם ובלי לבטל אותו
 * כשהתגובה כבר נסגרה (node_modules/next/dist/server/pipe-readable.js), בזמן ש-start() כבר קורא מ-OpenAI ושומר בסוף.
 * ה-signal של הבקשה מתבטל ב-close של התגובה לפני שהסתיימה (createAbortController ב-next/dist/server/web/spec-extension/
 * adapters/next-request.js, שמחובר לבקשה ב-next/dist/build/templates/app-route.js) — בכל רגע, גם בזמן create.
 *
 * תשובה שהזרם שלה נגמר בלי finish_reason לא נשמרת: ה-SDK מסיים את הלולאה בלי שגיאה גם כשהחיבור למודל נקטע לפני
 * "[DONE]" (fromSSEResponse ב-node_modules/openai/streaming.js), ובלי הבדיקה טקסט חלקי היה נשמר כתשובה שלמה.
 */
export async function runChatTurn(opts: {
  /** הנתיב שקרא למנוע, לשורת השימוש בטוקנים בלוג (logAiUsage). למשל "POST /api/workspace/[id]" */
  route: string;
  db: SupabaseClient;
  conversationId: string;
  prompt: unknown;
  system: string;
  /** הודעת ההקשר (lib/ai/context.ts, ‏copilotContext) */
  context: string;
  /** ה-signal של הבקשה (req.signal): מתבטל כשהדפדפן מתנתק, גם לפני שהזרם התחיל */
  requestSignal: AbortSignal;
  /**
   * הכלים (שלב 6): המשתמש, הפרויקט של השיחה (נבדק בנתיב), ההקשר — עמוד הבית או פרויקט, שקובע אילו כלים זמינים
   * (lib/ai/tools/definitions.ts) — וגרסת הבריף שנשלח בהקשר. בלי — תור בלי כלים
   */
  tools?: ToolTurnOptions;
}): Promise<ChatResult | Response> {
  const { route, db, conversationId, system, context, requestSignal } = opts;
  const prompt = parsePrompt(opts.prompt);
  if (typeof prompt !== "string") return prompt;
  if (!process.env.OPENAI_API_KEY) return reject(503, "מנוע ה-AI עדיין לא הוגדר.");

  const config = chatConfig();
  // לפחות שורה אחת גם כשהזיכרון כבוי (0): ככה יודעים אם זו ההודעה הראשונה בשיחה, בשביל שם השיחה
  const { data: rows, error: historyError } = await db.from("messages").select("role, content")
    .eq("conversation_id", conversationId).in("role", ["user", "assistant"])
    .order("seq", { ascending: false }).limit(Math.max(config.historyMessages, 1));
  if (historyError) throw historyError;
  const isFirstTurn = !rows?.length;
  const history = fitHistory((rows ?? []) as HistoryMessage[], config.historyMessages, config.historyMaxChars);

  const { data: allowed, error: quotaError } = await db.rpc("reserve_global_ai");
  if (quotaError) throw quotaError;
  if (!allowed) return reject(429, "מכסת השימוש היומית נוצלה. נסו שוב מחר.");

  const model = textModel();
  const abort = new AbortController();
  // ניתוק של הדפדפן מבטל גם את הקריאה למודל — גם כשהוא קרה לפני שהזרם הגיע ל-cancel() (ההסבר למעלה)
  if (requestSignal.aborted) abort.abort();
  else requestSignal.addEventListener("abort", () => abort.abort(), { once: true });
  const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const tools = opts.tools ? copilotTools(opts.tools.scope) : null;
  /**
   * קריאה אחת למודל בתוך התור. בסבב האחרון שמותר (MAX_TOOL_ROUNDS) ‏tool_choice: "none" — המודל חייב לענות בטקסט, כך
   * שתור לא נגמר בקריאה לכלי בלי תשובה. השימוש בטוקנים מגיע בתשובה הסופית של כל קריאה (response.completed / incomplete)
   */
  const callModel = (input: OpenAI.Responses.ResponseInput, round: number) => ai.responses.create({
    ...responsesRequest(CHAT_ANSWER_TOKENS),
    input,
    stream: true,
    ...(tools ? { tools, ...(round >= MAX_TOOL_ROUNDS ? { tool_choice: "none" as const } : {}) } : {}),
  }, { signal: abort.signal });

  const baseInput: OpenAI.Responses.ResponseInput = chatTurnInput(system, context, history, prompt);
  let completion: Stream<OpenAI.Responses.ResponseStreamEvent>;
  try {
    completion = await callModel(baseInput, 1);
  } catch (err) {
    // הדפדפן התנתק בזמן create: אין מי שיקבל תשובה, וזו לא תקלה של המודל — לא רושמים שגיאה. הסטטוס לא מגיע לאף אחד
    if (abort.signal.aborted) return reject(499, "הבקשה בוטלה.");
    logChatError(`model ${model}`, err);
    return reject(502, "העוזר לא הצליח לענות כרגע. נסו שוב בעוד רגע.");
  }

  const encoder = new TextEncoder();
  let closed = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatEvent) => { if (!closed) controller.enqueue(encoder.encode(encodeChatEvent(event))); };
      try {
        send({ type: "started", conversationId });
        send({ type: "status", code: "thinking" });
        // הסבבים של התור: כל עוד המודל קורא לכלים (ולא עברנו את התקרה), התוצאות חוזרות אליו והוא ממשיך באותו תור
        let input = baseInput;
        let stream = completion;
        let answer = "";
        const proposalIds: string[] = [];
        let result: StreamedAnswer;
        for (let round = 1; ; round++) {
          result = await readAnswer(stream, answer ? withSeparator(send) : send);
          // הדפדפן ביטל: לא שומרים ולא רושמים שימוש — אין usage בזרם שנקטע (התשובה הסופית לא הגיעה)
          if (abort.signal.aborted) return;
          // בלי תשובה סופית (הזרם נקטע) — שורת שימוש עם null, כדי שתישאר עקבות לקריאה שעליה ייתכן ששילמנו
          logAiUsage(route, result.response ?? { object: "response", model: null });
          if (result.answer) answer += (answer ? ROUND_SEPARATOR : "") + result.answer;
          const calls = functionCalls(result.response);
          if (!calls.length || !opts.tools || round >= MAX_TOOL_ROUNDS) break;
          const outputs: OpenAI.Responses.ResponseInputItem[] = [];
          for (const call of calls) {
            const outcome = await handleToolCall({ ...opts.tools, db, conversationId }, call);
            if (outcome.proposal) {
              proposalIds.push(outcome.proposal.id);
              send({ type: "proposal", proposal: outcome.proposal });
            }
            outputs.push({ type: "function_call_output", call_id: call.call_id, output: outcome.output });
          }
          input = [...input, ...replayItems(result.response), ...outputs];
          stream = await callModel(input, round + 1);
        }
        result = { ...result, answer };
        if (!result.answer.trim()) {
          logChatError(`model ${model}`, { message: `תשובה ריקה, finish_reason=${result.finishReason ?? "none"}, usage=${JSON.stringify(result.response?.usage ?? null)}` });
          send({ type: "error", code: result.finishReason === "length" ? "length" : "empty_answer", retryable: true });
          return;
        }
        // הזרם נגמר בלי סמן סיום — החיבור למודל נקטע באמצע. הטקסט חלקי, ולכן לא נשמר ולא מוצג כתשובה. גם תור שנגמר
        // בקריאה לכלי אחרי התקרה (לא אמור לקרות: בסבב האחרון tool_choice הוא "none") לא נשמר — התשובה לא נגמרה
        if (!result.finishReason || result.finishReason === "tool_calls") {
          logChatError(`model ${model}`, { message: `התור נגמר בלי סיום (finish_reason=${result.finishReason ?? "none"}), אחרי ${result.answer.length} תווים` });
          send({ type: "error", code: "model_failed", retryable: true });
          return;
        }
        const messages = await saveTurn(db, conversationId, prompt, result.answer, result.model ?? model, isFirstTurn);
        // ההצעות של התור מקושרות להודעת העוזר שנשמרה, כדי שיוצגו מתחתיה גם אחרי טעינה מחדש. כשל בקישור לא מבטל את התור
        // (השאלה והתשובה כבר נשמרו), אבל נרשם: בלעדיו הכרטיסים לא יופיעו בטעינה הבאה
        const reply = messages.find((m) => m.role === "assistant");
        if (proposalIds.length && reply) {
          try {
            await attachProposals(db, proposalIds, reply.id);
          } catch (err) {
            logChatError("attach proposals", err);
          }
        }
        send({ type: "completed", messages });
      } catch (err) {
        if (abort.signal.aborted) return;
        logChatError(err instanceof SaveError ? "save turn" : `model ${model}`, err instanceof SaveError ? err.cause : err);
        send({ type: "error", code: err instanceof SaveError ? "save_failed" : "model_failed", retryable: true });
      } finally {
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
    cancel() {
      closed = true;
      abort.abort();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": CHAT_STREAM_CONTENT_TYPE, "Cache-Control": "no-store" } });
}

/** כשל בשמירה — כדי להבדיל אותו משגיאה של המודל, בהודעה למשתמש ובלוג. השגיאה של המסד ב-cause (ES2022) */
class SaveError extends Error {
  constructor(cause: unknown) {
    super("save failed", { cause });
  }
}

/** שומר את השאלה והתשובה יחד, ובהודעה הראשונה גם את שם השיחה. מחזיר את שתי ההודעות לפי seq */
async function saveTurn(db: SupabaseClient, conversationId: string, prompt: string, answer: string, model: string, isFirstTurn: boolean): Promise<ChatMessageWire[]> {
  const { data: saved, error: saveError } = await db.from("messages").insert([
    { conversation_id: conversationId, role: "user" satisfies Role, content: prompt },
    { conversation_id: conversationId, role: "assistant" satisfies Role, content: answer, model },
  ]).select(`${MESSAGE_COLUMNS}, seq`);
  if (saveError) throw new SaveError(saveError);

  if (isFirstTurn) {
    const title = Array.from(prompt.replace(/\s+/g, " ")).slice(0, 80).join("");
    const { error: titleError } = await db.from("conversations").update({ title }).eq("id", conversationId);
    // השם לא קריטי: השאלה והתשובה כבר נשמרו, והשיחה ממשיכה עם "שיחה חדשה". נרשם בלוג
    if (titleError) logChatError("conversation title", titleError);
  }

  // מוחזרות לפי seq, כדי שהשאלה תוצג לפני התשובה בלי להסתמך על הסדר שבו המסד החזיר אותן
  return (saved ?? [])
    .sort((a, b) => Number(a.seq) - Number(b.seq))
    .map(({ id, role, content, created_at }) => ({ id: String(id), role: role as Role, content: String(content), created_at: String(created_at) }));
}

/**
 * כמה סבבים של כלים מותרים בתור אחד, כולל הסבב שבו המודל עונה. **הנחה שלי:** 3 — מספיק ל-Playbook ואחריו הצעה, או לשתי
 * הצעות ואז תשובה; תקרה נמוכה שומרת על הזמן ועל העלות של תור (כל סבב הוא קריאה נוספת למודל). בסבב השלישי tool_choice
 * הוא "none" (callModel).
 */
export const MAX_TOOL_ROUNDS = 3;

/** מפריד בין טקסט של סבב אחד לטקסט של הסבב הבא — אותו מפריד בשמירה ובזרם (withSeparator), כדי שמה שנשמר הוא מה שהוצג */
const ROUND_SEPARATOR = "\n\n";

/** send שמקדים לחתיכת הטקסט הראשונה של סבב את המפריד — בסבב שאחרי סבב שכבר כתב טקסט */
function withSeparator(send: (e: ChatEvent) => void): (e: ChatEvent) => void {
  let first = true;
  return (e) => {
    if (e.type === "text_delta" && first) {
      first = false;
      send({ type: "text_delta", text: ROUND_SEPARATOR });
    }
    send(e);
  };
}

type FunctionCall = { call_id: string; name: string; arguments: string };

/** הקריאות לכלים מתוך התשובה הסופית של סבב (Response.output, פריטים מסוג function_call) */
function functionCalls(response: Record<string, unknown> | null): FunctionCall[] {
  const output = response && Array.isArray(response.output) ? response.output : [];
  return output.flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const i = item as Record<string, unknown>;
    return i.type === "function_call" && typeof i.call_id === "string" && typeof i.name === "string" && typeof i.arguments === "string"
      ? [{ call_id: i.call_id, name: i.name, arguments: i.arguments }]
      : [];
  });
}

/**
 * מה שחוזר למודל מהסבב הקודם, לפני תוצאות הכלים: הקריאות לכלים, והטקסט שכתב באותו סבב. בלי מזהי הפריטים ובלי פריטי
 * reasoning — אצל OpenAI לא נשמר כלום (store: false, ‏responsesRequest), ולכן הקלט לא יכול להפנות לפריט שמור. סבב מלא
 * כזה (function_call בלי reasoning, ואחריו function_call_output) נבדק מול המודל האמיתי ב-9.12.2026 והחזיר תשובה תקינה.
 */
function replayItems(response: Record<string, unknown> | null): OpenAI.Responses.ResponseInputItem[] {
  const output = response && Array.isArray(response.output) ? response.output : [];
  return output.flatMap((item): OpenAI.Responses.ResponseInputItem[] => {
    if (typeof item !== "object" || item === null) return [];
    const i = item as Record<string, unknown>;
    if (i.type === "function_call" && typeof i.call_id === "string" && typeof i.name === "string" && typeof i.arguments === "string") {
      return [{ type: "function_call", call_id: i.call_id, name: i.name, arguments: i.arguments }];
    }
    if (i.type === "message" && i.role === "assistant" && Array.isArray(i.content)) {
      const text = i.content.map((c) => (typeof c === "object" && c !== null && (c as Record<string, unknown>).type === "output_text" ? String((c as Record<string, unknown>).text ?? "") : "")).join("");
      return text ? [{ role: "assistant", content: text }] : [];
    }
    return [];
  });
}

type StreamedAnswer = { answer: string; model: string | null; finishReason: string | null; response: Record<string, unknown> | null };

/** הסטטוס "failed" של תשובה, או אירוע error בזרם — כשל של המודל באמצע התשובה */
class ModelStreamError extends Error {}

/**
 * קורא את הזרם של Responses API: שולח כל חתיכת טקסט כ-text_delta, ואוסף את התשובה ואת התשובה הסופית (עם usage
 * וסטטוס). האירועים לפי ResponseStreamEvent ב-openai 4.104.0 (node_modules/openai/resources/responses/responses.d.ts):
 * ‏response.output_text.delta — חתיכת טקסט; ‏response.completed / response.incomplete — הסוף, עם התשובה המלאה;
 * ‏response.failed ו-error — כשל. אירוע בשם error ה-SDK כבר זורק בעצמו (fromSSEResponse ב-openai/streaming.js), והטיפול
 * כאן הוא לגיבוי. finishReason נגזר מהסטטוס באותם ערכים של chat.completions (responseFinishReason): ‏"stop", ‏"length".
 * זרם שנגמר בלי אירוע סיום — finishReason נשאר null, והמנוע לא שומר את התשובה (ההסבר ב-runChatTurn).
 */
async function readAnswer(stream: AsyncIterable<OpenAI.Responses.ResponseStreamEvent>, send: (e: ChatEvent) => void): Promise<StreamedAnswer> {
  const out: StreamedAnswer = { answer: "", model: null, finishReason: null, response: null };
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") {
      if (event.delta) {
        out.answer += event.delta;
        send({ type: "text_delta", text: event.delta });
      }
    } else if (event.type === "response.completed" || event.type === "response.incomplete") {
      out.response = event.response as unknown as Record<string, unknown>;
      out.model = typeof event.response.model === "string" ? event.response.model : null;
      out.finishReason = responseFinishReason(out.response);
    } else if (event.type === "response.failed") {
      throw new ModelStreamError(`response.failed: ${event.response.error?.code ?? "-"} ${event.response.error?.message ?? ""}`.trim());
    } else if (event.type === "error") {
      throw new ModelStreamError(`error: ${event.code ?? "-"} ${event.message}`);
    }
  }
  return out;
}
