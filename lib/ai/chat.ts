import OpenAI, { APIError } from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { charCount } from "../documents/limits.ts";
import { MAX_CHAT_PROMPT_CHARS, fitHistory, readChatConfig, type HistoryMessage } from "./chat-config.ts";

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
 * תקרת האורך של תשובה, בטוקנים. max_completion_tokens ולא max_tokens: ב-openai 4.104 ‏max_tokens מסומן deprecated
 * ו"לא תואם למודלים של חשיבה", ו-max_completion_tokens כולל גם את טוקני החשיבה.
 * מקור: node_modules/openai/resources/chat/completions/completions.d.ts, ‏ChatCompletionCreateParamsBase.
 * 2000 הוא הערך שהיה בשיחות עד היום. במודל עם חשיבה (gpt-6.2-sol מציין "Reasoning token support") החשיבה נספרת
 * מתוך התקרה הזו — אם היא נוצלה כולה לפני שנכתב טקסט, התשובה חוזרת ריקה, ומטופלת למטה כשגיאה עם הסבר.
 */
const MAX_ANSWER_TOKENS = 2000;

// אין כאן temperature בכוונה: המודל שמוגדר ב-Render (gpt-6.2-sol) לא מקבל אותו. מדריך המעבר של OpenAI:
// "When migrating Chat Completions requests, omit `temperature`, `top_p`, `logprobs`, and `top_logprobs`."
// מקור: https://developers.openai.com/api/docs/guides/latest-model

type Role = "user" | "assistant";

let configWarned = false;
function chatConfig() {
  const config = readChatConfig(process.env);
  if (!configWarned && config.warnings.length) {
    configWarned = true;
    for (const w of config.warnings) console.warn("[chat] הגדרה לא תקינה:", w);
  }
  return config;
}

/** רושם תקלה בלוג של השרת, בלי תוכן ההודעות. בלי זה כל כישלון נבלע בהודעה כללית למשתמש ולא נשאר ממנו כלום. */
export function logChatError(where: string, err: unknown) {
  if (err instanceof APIError) {
    console.error(`[chat] ${where}: OpenAI ${err.status ?? "-"} ${err.code ?? ""} ${err.message}`);
  } else if (typeof err === "object" && err !== null && "message" in err) {
    const e = err as { message: unknown; code?: unknown };
    console.error(`[chat] ${where}:`, String(e.message), e.code ? `(${String(e.code)})` : "");
  } else {
    console.error(`[chat] ${where}:`, err);
  }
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
 * תור אחד בשיחה: שולח למודל את הוראות המערכת, את ההיסטוריה ואת ההודעה החדשה, ושומר את השאלה ואת התשובה.
 * השיחה כבר נבדקה בנתיב (שייכת למשתמש ולסוג הנכון). מחזיר סטטוס וגוף לדפדפן: { messages } או { error }.
 */
export async function runChatTurn(opts: {
  db: SupabaseClient;
  conversationId: string;
  prompt: unknown;
  system: string;
}): Promise<ChatResult> {
  const { db, conversationId, system } = opts;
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

  const model = process.env.OPENAI_TEXT_MODEL || "gpt-4o-mini";
  let completion: OpenAI.Chat.Completions.ChatCompletion;
  try {
    const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    completion = await ai.chat.completions.create({
      model,
      messages: [
        { role: "system", content: system },
        ...history.map((m) => ({ role: m.role, content: m.content })),
        { role: "user", content: prompt },
      ],
      max_completion_tokens: MAX_ANSWER_TOKENS,
    });
  } catch (err) {
    logChatError(`model ${model}`, err);
    return reject(502, "העוזר לא הצליח לענות כרגע. נסו שוב בעוד רגע.");
  }

  const choice = completion.choices[0];
  const answer = choice?.message?.content ?? "";
  if (!answer.trim()) {
    const reason = choice?.finish_reason ?? "none";
    logChatError(`model ${model}`, { message: `תשובה ריקה, finish_reason=${reason}, usage=${JSON.stringify(completion.usage ?? null)}` });
    const error = reason === "length"
      ? "העוזר הגיע למגבלת האורך של תשובה לפני שכתב טקסט. נסו שוב."
      : "העוזר החזיר תשובה ריקה. נסו שוב.";
    return reject(502, error);
  }

  const { data: saved, error: saveError } = await db.from("messages").insert([
    { conversation_id: conversationId, role: "user" satisfies Role, content: prompt },
    { conversation_id: conversationId, role: "assistant" satisfies Role, content: answer, model: completion.model },
  ]).select(`${MESSAGE_COLUMNS}, seq`);
  if (saveError) throw saveError;

  if (isFirstTurn) {
    const title = Array.from(prompt.replace(/\s+/g, " ")).slice(0, 80).join("");
    const { error: titleError } = await db.from("conversations").update({ title }).eq("id", conversationId);
    if (titleError) logChatError("conversation title", titleError);
  }

  // מוחזרות לפי seq, כדי שהשאלה תוצג לפני התשובה בלי להסתמך על הסדר שבו המסד החזיר אותן
  const messages = (saved ?? [])
    .sort((a, b) => Number(a.seq) - Number(b.seq))
    .map(({ id, role, content, created_at }) => ({ id, role, content, created_at }));
  return { status: 200, body: { messages } };
}
