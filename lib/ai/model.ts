import { APIError } from "openai";

/**
 * מודל הטקסט — המקום היחיד שבו נקבע איך האתר קורא למודל: איזה מודל, ואילו פרמטרים נשלחים. כל נתיבי הטקסט עוברים
 * דרך כאן: מנוע השיחה (lib/ai/chat.ts), כלי ה-AI של עורך המסמכים, המצגות, לוחות הסיפור וסוכני היצירה.
 *
 * למה מרכזי: כשהמודל ב-Render הוחלף ל-gpt-6.2-sol, כל נתיב בנה את הבקשה לבד, וחלק מהם שלחו פרמטרים שהמודל
 * החדש לא מקבל. ככה החלפת מודל בעתיד היא שינוי במקום אחד, והבדיקה tests/ai/model.test.ts שומרת שאף נתיב לא
 * שולח את הפרמטרים האלה ישירות.
 *
 * מה לא נשלח, ולמה:
 * - temperature, ‏top_p, ‏logprobs, ‏top_logprobs: מדריך המעבר של OpenAI לדור הזה — "When migrating Chat Completions
 *   requests, omit `temperature`, `top_p`, `logprobs`, and `top_logprobs`." (https://developers.openai.com/api/docs/guides/latest-model)
 * - max_tokens: ב-openai 4.104 הוא מסומן deprecated ו"לא תואם למודלים של חשיבה"; במקומו max_completion_tokens,
 *   שכולל גם את טוקני החשיבה. מקור: node_modules/openai/resources/chat/completions/completions.d.ts.
 *
 * מה כן נשלח:
 * - reasoning_effort: "medium" — ההמלצה במדריך ("Start with `medium` for a new integration."), ובהחלטה שלנו: מתאים
 *   לרוב המצבים, וקבוע בקוד ולא במשתנה סביבה. הערכים שה-SDK מכיר: low, ‏medium, ‏high (ReasoningEffort ב-shared.d.ts).
 * - max_completion_tokens: אורך התשובה שהנתיב צריך, ועוד REASONING_ALLOWANCE_TOKENS (‏25,000) לחשיבה (ראו למטה).
 */

/**
 * ברירת המחדל כש-OPENAI_TEXT_MODEL לא מוגדר. הפרמטרים כאן מותאמים למודל חשיבה (reasoning_effort, בלי temperature),
 * ולכן גם ברירת המחדל היא המודל שהם נכתבו בשבילו, ולא gpt-4o-mini כמו קודם.
 */
export const DEFAULT_TEXT_MODEL = "gpt-6.2-sol";

/**
 * המקום שנשמר לחשיבה, בנוסף לאורך התשובה. החשיבה לא קבועה: המודל מחליט לפי מורכבות הבקשה. מדריך החשיבה של OpenAI:
 * "the models may generate anywhere from a few hundred to tens of thousands of reasoning tokens", ולהתחלה הוא ממליץ
 * "reserving at least 25,000 tokens for reasoning and outputs" (https://developers.openai.com/api/docs/guides/reasoning).
 * לכן 25,000, לפי ההמלצה הזו. התקרה היא הנקודה שבה התשובה נקטעת, ולא הצריכה הרגילה: תקרה בגובה הממוצע הייתה חותכת
 * כל בקשה שצריכה יותר מהרגיל. והיא לא עלות קבועה: משלמים רק על מה שנוצר בפועל (פלט, כולל חשיבה: ‏10$ למיליון טוקנים
 * ב-gpt-6.2-sol). כמה חשיבה נוצרה בפועל מופיע בתשובה ב-usage.completion_tokens_details.reasoning_tokens
 * (CompletionUsage ב-node_modules/openai/resources/completions.d.ts) — אחרי תקופה בפרודקשן אפשר למדוד ולהוריד.
 */
export const REASONING_ALLOWANCE_TOKENS = 25_000;

/** שם המודל: OPENAI_TEXT_MODEL מ-Render, או ברירת המחדל */
export function textModel(): string {
  return process.env.OPENAI_TEXT_MODEL || DEFAULT_TEXT_MODEL;
}

/**
 * הבסיס לכל קריאה ל-chat.completions. answerTokens הוא אורך התשובה שהנתיב צריך (הטקסט שהמשתמש רואה), והתקרה
 * שנשלחת היא התשובה ועוד המקום לחשיבה. אם בכל זאת נוצלה כולה, התשובה חוזרת ריקה או נקטעת (finish_reason
 * "length"), וכל נתיב צריך לטפל בזה.
 */
export function textRequest(answerTokens: number) {
  return {
    model: textModel(),
    reasoning_effort: "medium" as const,
    max_completion_tokens: answerTokens + REASONING_ALLOWANCE_TOKENS,
  };
}

/**
 * רושם תקלה של AI בלוג של השרת, בלי תוכן ההודעות. בלי זה כל כישלון נבלע בהודעה כללית למשתמש ולא נשאר ממנו כלום.
 * tag הוא הקידומת בלוג — למשל "chat" נרשם כ-[chat].
 */
export function logAiError(tag: string, where: string, err: unknown) {
  if (err instanceof APIError) {
    console.error(`[${tag}] ${where}: OpenAI ${err.status ?? "-"} ${err.code ?? ""} ${err.message}`);
  } else if (typeof err === "object" && err !== null && "message" in err) {
    const e = err as { message: unknown; code?: unknown };
    console.error(`[${tag}] ${where}:`, String(e.message), e.code ? `(${String(e.code)})` : "");
  } else {
    console.error(`[${tag}] ${where}:`, err);
  }
}
