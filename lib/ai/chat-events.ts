/**
 * חוזה האירועים של שיחה עם ה-Copilot בזמן אמת (המפרט V2, "Streaming"; ‏Copilot-Master-Specification.md ב-Ck, סעיף 5).
 * השרת שולח שורות NDJSON — אובייקט JSON אחד בכל שורה — והדפדפן קורא אותן אחת-אחת. קובץ אחד לשני הצדדים, בלי תלויות:
 * מנוע השיחה (lib/ai/chat.ts) בונה את האירועים, ו-lib/ai/chat-stream-client.ts בודק ומפענח אותם.
 *
 * האירועים, לפי החוזה, ומה שונה ממנו:
 * - started — בחוזה יש גם runId. עוד אין טבלת ריצות (copilot_runs), ולכן רק conversationId.
 * - status — רק "thinking": מודל חשיבה לא כותב טקסט עד שסיים לחשוב, ובלי זה המשתמש רואה מסך ריק. הדפדפן מציג רק קודים
 *   שהוא מכיר (allowlist), כמו בחוזה.
 * - text_delta — חלק מהתשובה, לפי הסדר.
 * - completed — נשלח רק אחרי שהשאלה והתשובה נשמרו. בחוזה יש messageId; כאן שתי ההודעות שנשמרו (מזהה, תפקיד, תוכן,
 *   שעה), כי הדפדפן מחליף בהן את מה שהציג בזמן הכתיבה.
 * - error — קוד ו-retryable, כמו בחוזה. ההודעה בעברית לפי הקוד, כאן (CHAT_ERROR_MESSAGES), ולא מהשרת.
 * proposal ו-artifact עוד לא קיימים: הם שייכים לכלים (שלב 6). הדפדפן מדלג על סוג אירוע שהוא לא מכיר, כדי שגרסה חדשה של
 * השרת לא תשבור דף ישן; שורה שאינה JSON תקין היא שגיאה.
 */

export const CHAT_STREAM_CONTENT_TYPE = "application/x-ndjson; charset=utf-8";

export type ChatMessageWire = { id: string; role: "user" | "assistant"; content: string; created_at: string };

export const CHAT_STATUS_CODES = ["thinking"] as const;
export type ChatStatusCode = (typeof CHAT_STATUS_CODES)[number];

export const CHAT_ERROR_MESSAGES = {
  model_failed: "העוזר לא הצליח לענות כרגע. נסו שוב בעוד רגע.",
  empty_answer: "העוזר החזיר תשובה ריקה. נסו שוב.",
  length: "העוזר הגיע למגבלת האורך של תשובה לפני שכתב טקסט. נסו שוב.",
  save_failed: "התשובה לא נשמרה. נסו שוב.",
} as const;
export type ChatErrorCode = keyof typeof CHAT_ERROR_MESSAGES;

export type ChatEvent =
  | { type: "started"; conversationId: string }
  | { type: "status"; code: ChatStatusCode }
  | { type: "text_delta"; text: string }
  | { type: "completed"; messages: ChatMessageWire[] }
  | { type: "error"; code: ChatErrorCode; retryable: boolean };

/** שורה אחת בזרם */
export function encodeChatEvent(event: ChatEvent): string {
  return JSON.stringify(event) + "\n";
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function isMessage(v: unknown): v is ChatMessageWire {
  return isRecord(v) && typeof v.id === "string" && (v.role === "user" || v.role === "assistant")
    && typeof v.content === "string" && typeof v.created_at === "string";
}

export class ChatStreamError extends Error {}

/**
 * אירוע אחד מתוך שורה. שורה ריקה — null. סוג לא מוכר — null (מדלגים). שורה שאינה JSON, או אירוע מוכר בלי השדות שלו —
 * ChatStreamError: זו תקלה בשרת, ולא משהו שמדלגים עליו בשקט.
 */
export function parseChatEvent(line: string): ChatEvent | null {
  if (!line.trim()) return null;
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    throw new ChatStreamError("שורה שאינה JSON בזרם התשובה");
  }
  if (!isRecord(v) || typeof v.type !== "string") throw new ChatStreamError("אירוע בלי type בזרם התשובה");
  switch (v.type) {
    case "started":
      if (typeof v.conversationId === "string") return { type: "started", conversationId: v.conversationId };
      break;
    case "status":
      // קוד שהדף לא מכיר — מדלגים, לפי ה-allowlist
      if (typeof v.code !== "string") break;
      return (CHAT_STATUS_CODES as readonly string[]).includes(v.code) ? { type: "status", code: v.code as ChatStatusCode } : null;
    case "text_delta":
      if (typeof v.text === "string") return { type: "text_delta", text: v.text };
      break;
    case "completed":
      if (Array.isArray(v.messages) && v.messages.every(isMessage)) return { type: "completed", messages: v.messages };
      break;
    case "error":
      if (typeof v.code === "string" && typeof v.retryable === "boolean") {
        const code = Object.hasOwn(CHAT_ERROR_MESSAGES, v.code) ? (v.code as ChatErrorCode) : "model_failed";
        return { type: "error", code, retryable: v.retryable };
      }
      break;
    default:
      return null;
  }
  throw new ChatStreamError(`אירוע ${v.type} בלי השדות שלו בזרם התשובה`);
}

/**
 * מפרק טקסט שמגיע בחתיכות לשורות שלמות: push מחזיר את השורות שהושלמו, end את מה שנשאר. חתיכה יכולה להסתיים באמצע
 * שורה — ואף באמצע תו: את הפענוח מבייטים לטקסט עושה TextDecoder עם stream: true, אצל מי שקורא.
 */
export function lineSplitter() {
  let buffer = "";
  return {
    push(chunk: string): string[] {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      return lines;
    },
    end(): string[] {
      const rest = buffer;
      buffer = "";
      return rest ? [rest] : [];
    },
  };
}
