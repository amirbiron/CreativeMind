import OpenAI from "openai";
import type { Stream } from "openai/streaming";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHAT_STREAM_CONTENT_TYPE, encodeChatEvent, type ChatEvent, type ChatMessageWire, type ProposalView } from "./chat-events.ts";
import { charCount } from "../documents/limits.ts";
import { MAX_CHAT_PROMPT_CHARS, fitHistory, readChatConfig, type HistoryMessage } from "./chat-config.ts";
import { BUDGET_MESSAGES, reserveBudget, settleBudget } from "./budget.ts";
import { sumCosts, textCostMicros } from "./cost.ts";
import { aiUsage, logAiError, logAiUsage, responseFinishReason, responsesRequest, textModel } from "./model.ts";
import { ROUND_SEPARATOR, runToolRounds, toolChoiceFor } from "./tool-rounds.ts";
import { copilotTools } from "./tools/definitions.ts";
import { handleToolCall, type ToolTurnOptions } from "./tools/gateway.ts";
import { attachProposals, linkedProposalIds } from "./tools/proposals.ts";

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
  /** המשתמש המחובר (נבדק בנתיב) — בשביל התקציב היומי (lib/ai/budget.ts) */
  userId: string;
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

  // התקציב היומי (שלב 7): הערכה לכל התור, גם כשיש בו כמה סבבים, ונסגרת בסוף לפי סכום העלויות של הסבבים
  const reserved = await reserveBudget(db, opts.userId, "chat");
  if (!reserved.ok) return reject(429, BUDGET_MESSAGES[reserved.reason]);
  const ticket = reserved.ticket;
  /**
   * העלות של כל קריאה למודל בתור, לפי הסדר: מקום נפתח לפני הקריאה (null), ומתמלא כשהתשובה הסופית הגיעה. קריאה שנכשלה או זרם
   * שנקטע נשארים null — ואז העלות של התור לא ידועה, וההערכה נשארת (sumCosts, ‏settleBudget). כך תור שנכשל באמצע לא נסגר
   * בעלות חלקית שנראית כמו מדידה
   */
  const costs: (number | null)[] = [];
  const settle = () => settleBudget(db, ticket, sumCosts(costs), route);

  const model = textModel();
  const abort = new AbortController();
  // ניתוק של הדפדפן מבטל גם את הקריאה למודל — גם כשהוא קרה לפני שהזרם הגיע ל-cancel() (ההסבר למעלה)
  if (requestSignal.aborted) abort.abort();
  else requestSignal.addEventListener("abort", () => abort.abort(), { once: true });
  const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const tools = opts.tools ? copilotTools(opts.tools.scope) : null;
  /**
   * קריאה אחת למודל בתוך התור. בסבב האחרון שמותר ‏tool_choice: "none" (toolChoiceFor ב-lib/ai/tool-rounds.ts) — המודל חייב
   * לענות בטקסט. השימוש בטוקנים מגיע בתשובה הסופית של כל קריאה (response.completed / incomplete)
   */
  const callModel = (input: OpenAI.Responses.ResponseInput, round: number) => {
    // מקום לעלות של הקריאה הזו, לפני שהיא יוצאת: אם היא נכשלת, המקום נשאר null (העלות לא ידועה)
    costs.push(null);
    return ai.responses.create({
      ...responsesRequest(CHAT_ANSWER_TOKENS),
      input,
      stream: true,
      ...(tools ? { tools, ...toolChoiceFor(round) } : {}),
    }, { signal: abort.signal });
  };

  const baseInput: OpenAI.Responses.ResponseInput = chatTurnInput(system, context, history, prompt);
  let completion: Stream<OpenAI.Responses.ResponseStreamEvent>;
  try {
    completion = await callModel(baseInput, 1);
  } catch (err) {
    // הקריאה לא התחילה להחזיר תשובה: העלות לא ידועה, וההערכה נשארת
    await settle();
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
        // הסבבים של התור (lib/ai/tool-rounds.ts): כל עוד המודל קורא לכלים, ולא עברנו את התקרה, התוצאות חוזרות אליו והוא
        // ממשיך באותו תור. הסבב הראשון כבר נפתח למעלה (completion), כדי ששגיאה על הבקשה עצמה תחזור כ-JSON לפני הזרם
        const proposals: ProposalView[] = [];
        const rounds = await runToolRounds({
          input: baseInput,
          withTools: tools !== null,
          call: async (input, { round, hasText }) => {
            const stream = round === 1 ? completion : await callModel(input, round);
            // בסבב שאחרי סבב שכבר כתב טקסט — המפריד לפני החתיכה הראשונה, אותו מפריד שמחבר את הטקסט לשמירה
            const r = await readAnswer(stream, hasText ? withSeparator(send) : send);
            // הדפדפן ביטל: לא שומרים ולא רושמים שימוש — אין usage בזרם שנקטע (התשובה הסופית לא הגיעה)
            if (abort.signal.aborted) return null;
            // בלי תשובה סופית (הזרם נקטע) — שורת שימוש עם null, כדי שתישאר עקבות לקריאה שעליה ייתכן ששילמנו
            logAiUsage(route, r.response ?? { object: "response", model: null });
            // העלות של הסבב הזה (המקום האחרון שנפתח ב-callModel); בלי תשובה סופית — נשאר null
            if (r.response) costs[costs.length - 1] = textCostMicros(aiUsage(r.response));
            return { text: r.answer, response: r.response, finishReason: r.finishReason, model: r.model };
          },
          handle: async (call) => {
            // runToolRounds קורא ל-handle רק כש-withTools נכון, כלומר כשיש opts.tools; הבדיקה כאן שומרת על החוזה
            if (!opts.tools) throw new Error("קריאה לכלי בתור בלי כלים");
            const outcome = await handleToolCall({ ...opts.tools, db, conversationId }, call);
            if (outcome.proposal) {
              proposals.push(outcome.proposal);
              send({ type: "proposal", proposal: outcome.proposal });
            }
            return outcome.output;
          },
        });
        if (!rounds) return;
        const result = { answer: rounds.text, finishReason: rounds.last.finishReason, model: rounds.last.model, response: rounds.last.response };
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
        // (השאלה והתשובה כבר נשמרו, ולא נשמרות שוב). הדפדפן מקבל את ההצעות שקושרו בפועל, וכמה לא קושרו — ומציג את זה במפורש
        const reply = messages.find((m) => m.role === "assistant");
        const linked = reply && proposals.length && opts.tools
          ? await linkProposals(db, opts.tools.userId, conversationId, proposals, reply.id)
          : [];
        send({ type: "completed", messages, proposals: linked, unattachedProposals: proposals.length - linked.length });
      } catch (err) {
        if (abort.signal.aborted) return;
        logChatError(err instanceof SaveError ? "save turn" : `model ${model}`, err instanceof SaveError ? err.cause : err);
        send({ type: "error", code: err instanceof SaveError ? "save_failed" : "model_failed", retryable: true });
      } finally {
        // התקציב נסגר בכל מסלול שהזרם נגמר בו: הצלחה, שגיאה, וגם ביטול של הדפדפן (ואז העלות לא ידועה — נשארת ההערכה)
        await settle();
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

/**
 * קישור ההצעות להודעה, עם ניסיון חוזר אחד. attach_action_proposals מחזירה כמה שורות קושרו, וזה הערוץ של הכשל (K11): פחות
 * מהמספר המבוקש — לא כל ההצעות קושרו, גם בלי חריגה. בניסיון החוזר הפונקציה מקשרת רק את מה שעוד לא קושר (message_id is null),
 * ולכן הספירה מצטברת. מחזיר כמה קושרו לפי מה שהפונקציה דיווחה; כל חריגה נרשמת בלוג. כשזה פחות מהמבוקש, linkProposals קוראת
 * את המצב האמיתי מהמסד
 */
async function attachWithRetry(db: SupabaseClient, ids: readonly string[], messageId: string): Promise<number> {
  let attached = 0;
  for (let attempt = 1; attempt <= 2 && attached < ids.length; attempt++) {
    try {
      attached += await attachProposals(db, ids, messageId);
    } catch (err) {
      logChatError(`attach proposals (ניסיון ${attempt})`, err);
    }
  }
  return attached;
}

/**
 * מקשר את ההצעות להודעת העוזר ומחזיר את אלה שמקושרות בפועל, עם messageId. כשהקישור הצליח במלואו — כולן. אחרת (חריגה או פחות
 * שורות מהמבוקש, גם אחרי הניסיון החוזר) — המצב נקרא מהמסד (linkedProposalIds): חריגה לא אומרת שהעדכון לא נכנס, ופחות שורות
 * לא אומר אילו. אם גם הקריאה נכשלת — אף הצעה לא מוצגת כאילו נשמרה בשיחה (הן יופיעו בטעינה הבאה אם בכל זאת קושרו), ונרשם בלוג
 */
async function linkProposals(db: SupabaseClient, userId: string, conversationId: string, proposals: readonly ProposalView[], messageId: string): Promise<ProposalView[]> {
  const ids = proposals.map((p) => p.id);
  const attached = await attachWithRetry(db, ids, messageId);
  let linked: Set<string>;
  if (attached === ids.length) {
    linked = new Set(ids);
  } else {
    try {
      linked = await linkedProposalIds(db, userId, conversationId, ids, messageId);
    } catch (err) {
      logChatError("attach proposals (קריאת המצב)", err);
      linked = new Set();
    }
    logChatError("attach proposals", { message: `לפי המסד קושרו ${linked.size} מתוך ${ids.length} הצעות` });
  }
  return proposals.filter((p) => linked.has(p.id)).map((p) => ({ ...p, messageId }));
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
