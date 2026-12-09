import OpenAI from "openai";
import type { Stream } from "openai/streaming";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHAT_STREAM_CONTENT_TYPE, encodeChatEvent, type ChatEvent, type ChatMessageWire } from "./chat-events.ts";
import { charCount } from "../documents/limits.ts";
import { MAX_CHAT_PROMPT_CHARS, fitHistory, readChatConfig, type HistoryMessage } from "./chat-config.ts";
import { logAiError, logAiUsage, textModel, textRequest } from "./model.ts";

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
 * ההודעות שנשלחות למודל בתור אחד: הוראות המערכת, הודעת ההקשר (lib/ai/context.ts — נתונים, לא הוראות), ההיסטוריה
 * (מהישנה לחדשה, אחרי fitHistory), וההודעה החדשה. ההקשר לפני ההיסטוריה: בתוך שיחה הוא כמעט לא משתנה, וכך הוא חלק
 * מהקידומת שנשמרת במטמון. מקום אחד למנוע ול-runner של ערכת הבדיקות, כדי שהערכה תשלח בדיוק את המבנה שהעוזרים שולחים.
 */
export function chatMessages(system: string, context: string, history: readonly HistoryMessage[], prompt: string) {
  return [
    { role: "system" as const, content: system },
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
  let completion: Stream<OpenAI.Chat.Completions.ChatCompletionChunk>;
  try {
    const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    // stream_options.include_usage: השימוש בטוקנים מגיע בחתיכה האחרונה (ChatCompletionStreamOptions ב-
    // node_modules/openai/resources/chat/completions/completions.d.ts); בלעדיו אין מה לרשום ב-logAiUsage
    completion = await ai.chat.completions.create({
      ...textRequest(CHAT_ANSWER_TOKENS),
      messages: chatMessages(system, context, history, prompt),
      stream: true,
      stream_options: { include_usage: true },
    }, { signal: abort.signal });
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
        const result = await readAnswer(completion, send);
        // הדפדפן ביטל: לא שומרים ולא רושמים שימוש — אין usage בזרם שנקטע (החתיכה האחרונה לא הגיעה)
        if (abort.signal.aborted) return;
        logAiUsage(route, { model: result.model, usage: result.usage, choices: [{ finish_reason: result.finishReason }] });
        if (!result.answer.trim()) {
          logChatError(`model ${model}`, { message: `תשובה ריקה, finish_reason=${result.finishReason ?? "none"}, usage=${JSON.stringify(result.usage)}` });
          send({ type: "error", code: result.finishReason === "length" ? "length" : "empty_answer", retryable: true });
          return;
        }
        // הזרם נגמר בלי סמן סיום — החיבור למודל נקטע באמצע. הטקסט חלקי, ולכן לא נשמר ולא מוצג כתשובה
        if (!result.finishReason) {
          logChatError(`model ${model}`, { message: `הזרם נגמר בלי finish_reason, אחרי ${result.answer.length} תווים` });
          send({ type: "error", code: "model_failed", retryable: true });
          return;
        }
        const messages = await saveTurn(db, conversationId, prompt, result.answer, result.model ?? model, isFirstTurn);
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

type StreamedAnswer = { answer: string; model: string | null; usage: unknown; finishReason: string | null };

/** קורא את הזרם של OpenAI: שולח כל חתיכת טקסט כ-text_delta, ואוסף את התשובה, המודל, השימוש ו-finish_reason */
async function readAnswer(stream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>, send: (e: ChatEvent) => void): Promise<StreamedAnswer> {
  const out: StreamedAnswer = { answer: "", model: null, usage: null, finishReason: null };
  for await (const chunk of stream) {
    if (typeof chunk.model === "string") out.model = chunk.model;
    if (chunk.usage) out.usage = chunk.usage;
    const choice = chunk.choices[0];
    const text = choice?.delta?.content;
    if (typeof text === "string" && text) {
      out.answer += text;
      send({ type: "text_delta", text });
    }
    if (choice?.finish_reason) out.finishReason = choice.finish_reason;
  }
  return out;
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
