import { charCount } from "../documents/limits.ts";

/**
 * ההגדרות של זיכרון השיחה, והחישוב של איזו היסטוריה נשלחת למודל. קוד טהור, בלי שרת ובלי מסד, כדי שייבדק לבד
 * (tests/ai/chat-config.test.ts). משמש את שני העוזרים: עמוד הבית ועמוד הפרויקט (lib/ai/chat.ts).
 *
 * שתי תקרות, ושתיהן חלות יחד:
 * - מספר הודעות (AI_CHAT_HISTORY_MESSAGES): כמה מההודעות האחרונות בשיחה המודל רואה. כל שאלה וכל תשובה הן הודעה.
 * - מספר תווים (AI_CHAT_HISTORY_MAX_CHARS): כמה טקסט ההיסטוריה יכולה לתפוס בסך הכול. מספר הודעות לא מבטיח גודל —
 *   הודעה של משתמש יכולה להגיע ל-12,000 תווים — ולכן התקרה השנייה היא זו ששומרת שהבקשה תיכנס למודל.
 *
 * ברירת המחדל של תקרת התווים נגזרת ממגבלת הקלט של המודל שמוגדר ב-Render: ‏gpt-6.2-sol, ‏922,000 טוקנים לכל היותר
 * (מקור: https://developers.openai.com/api/docs/models/gpt-6.2-sol). הטוקנייזר של המודל לא מפורסם שם, ולכן היחס
 * נמדד ב-o200k_base של OpenAI כקירוב: עברית רגילה ≈ 0.34–0.39 טוקן לתו, ואמוג'י ≈ 1.75 טוקן לתו (המקרה הגרוע).
 * 400,000 תווים הם ≈ 150,000 טוקנים בעברית, ופחות מ-700,000 גם אם כל ההיסטוריה אמוג'י — עם מקום להוראות ולהודעה
 * החדשה. במודל עם חלון קטן יותר צריך להוריד את הערך במשתנה הסביבה.
 */

export const DEFAULT_HISTORY_MESSAGES = 50;
export const DEFAULT_HISTORY_MAX_CHARS = 400_000;

// תקרות עליונות לערך שבמשתנה הסביבה: הגנה מטעות הקלדה (אפס מיותר), לא המלצה
const MAX_HISTORY_MESSAGES = 500;
const MAX_HISTORY_CHARS = 2_000_000;

/** הודעה של משתמש בשיחה: אותה תקרה בדפדפן (maxLength) ובשרת. "תו" הוא נקודת קוד, כמו ב-limits.ts. */
export const MAX_CHAT_PROMPT_CHARS = 12_000;

export type ChatConfig = { historyMessages: number; historyMaxChars: number; warnings: string[] };

/**
 * קורא מספר שלם ממשתנה סביבה. ריק או חסר — ברירת המחדל, בשקט. ערך לא תקין (לא מספר שלם, או מחוץ לטווח) — ברירת
 * המחדל ואזהרה, כדי שטעות בהגדרה תיראה בלוג במקום להפיל את השיחות.
 */
function readInt(env: Record<string, string | undefined>, name: string, fallback: number, max: number, warnings: string[]): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw)) {
    warnings.push(`${name}="${raw}" אינו מספר שלם; משתמשים בברירת המחדל ${fallback}.`);
    return fallback;
  }
  const value = Number(raw);
  if (value > max) {
    warnings.push(`${name}=${raw} גדול מהתקרה ${max}; משתמשים בברירת המחדל ${fallback}.`);
    return fallback;
  }
  return value;
}

/** ההגדרות מתוך משתני הסביבה. 0 הוא ערך חוקי: בלי זיכרון בכלל. */
export function readChatConfig(env: Record<string, string | undefined>): ChatConfig {
  const warnings: string[] = [];
  return {
    historyMessages: readInt(env, "AI_CHAT_HISTORY_MESSAGES", DEFAULT_HISTORY_MESSAGES, MAX_HISTORY_MESSAGES, warnings),
    historyMaxChars: readInt(env, "AI_CHAT_HISTORY_MAX_CHARS", DEFAULT_HISTORY_MAX_CHARS, MAX_HISTORY_CHARS, warnings),
    warnings,
  };
}

export type HistoryMessage = { role: "user" | "assistant"; content: string };

/**
 * מקבל את ההודעות מהחדשה לישנה, ומחזיר את מה שנשלח למודל — מהישנה לחדשה. לוקחים מהחדשה אחורה עד שמגיעים לאחת
 * התקרות, ועוצרים: לא מדלגים על הודעה ארוכה כדי להכניס ישנות יותר ממנה, כי אז המודל היה רואה שיחה עם חור באמצע.
 */
export function fitHistory(newestFirst: readonly HistoryMessage[], maxMessages: number, maxChars: number): HistoryMessage[] {
  const picked: HistoryMessage[] = [];
  let used = 0;
  for (const message of newestFirst) {
    if (picked.length >= maxMessages) break;
    const size = charCount(message.content);
    if (used + size > maxChars) break;
    used += size;
    picked.push(message);
  }
  return picked.reverse();
}
