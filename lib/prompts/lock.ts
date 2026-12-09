import { createHash } from "node:crypto";
import { blockKey, type PromptBlock } from "./compose.ts";

/**
 * נעילת הגרסאות: לכל בלוק שפורסם, ה-sha256 של הטקסט שלו (בקידוד UTF-8). גרסה שפורסמה לא משתנה (המפרט V2, "מבנה
 * הפרומפט": "כל בלוק נשמר כגרסה שלא משתנה") — שינוי בטקסט הוא גרסה חדשה. קובץ הנעילה שומר גם גרסאות שכבר לא בקוד,
 * כהיסטוריה, כדי שאי אפשר יהיה להחזיר מספר גרסה ישן עם טקסט אחר.
 */
export type VersionLock = Record<string, string>;

export const blockHash = (b: PromptBlock) => createHash("sha256").update(b.text, "utf8").digest("hex");

/** הבעיות בין הבלוקים שבקוד לבין קובץ הנעילה: בלוק שהטקסט שלו השתנה, בלוק שלא נרשם, ומפתח כפול */
export function lockProblems(blocks: readonly PromptBlock[], lock: VersionLock): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const b of blocks) {
    const key = blockKey(b);
    if (!/^[a-z0-9-]+$/.test(b.id) || !Number.isInteger(b.version) || b.version < 1) problems.push(`${key}: מזהה או גרסה לא תקינים`);
    if (seen.has(key)) problems.push(`${key}: מופיע פעמיים`);
    seen.add(key);
    const hash = blockHash(b);
    if (!Object.hasOwn(lock, key)) problems.push(`${key}: בלוק חדש שלא נרשם בקובץ הנעילה (npm run prompts:lock)`);
    else if (lock[key] !== hash) problems.push(`${key}: הטקסט של גרסה שפורסמה השתנה — צריך גרסה חדשה (${b.id}@${b.version + 1}), לא עריכה`);
  }
  return problems;
}

/** קובץ נעילה עם הבלוקים החדשים שנוספו לו. בלוק שכבר רשום לא משתנה כאן לעולם — גם אם ה-hash שלו שונה */
export function withNewBlocks(blocks: readonly PromptBlock[], lock: VersionLock): { lock: VersionLock; added: string[] } {
  const next: VersionLock = { ...lock };
  const added: string[] = [];
  for (const b of blocks) {
    const key = blockKey(b);
    if (!Object.hasOwn(next, key)) {
      next[key] = blockHash(b);
      added.push(key);
    }
  }
  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
  return { lock: sorted, added };
}
