import type { SupabaseClient } from "@supabase/supabase-js";
import { charCount } from "../documents/limits.ts";

/**
 * הפרופיל היצירתי (פיצ'ר ההשראה): שדה טקסט חופשי אחד בהגדרות, שבו המשתמש מספר על עצמו — תחומי עניין, סגנונות, מה כבר
 * יצר ומה היה רוצה ליצור. אופציונלי, ואפשר לערוך ולמחוק בכל עת. נשמר ב-profiles.creative_profile עם מונה גרסה
 * (save_creative_profile ב-supabase/schema.sql), ונשלח למודל רק בתור השראה (lib/inspiration/context.ts).
 */

/**
 * אותה תקרה כמו בבדיקה במסד (profiles_creative_profile_length ב-supabase/schema.sql) ובטופס (CreativeProfileCard, שמייבא אותה
 * מכאן). מסרבים לטקסט ארוך יותר, לא חותכים (U3). 10,000 — החלטה של אמיר (13.12.2026), במקום 2,000 שהיו עד אז
 */
export const CREATIVE_PROFILE_MAX = 10_000;

/** הטקסט מתוך בקשה, אחרי trim — או undefined כשהוא לא מחרוזת או ארוך מהתקרה */
export function parseCreativeProfile(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.trim();
  return charCount(t) <= CREATIVE_PROFILE_MAX ? t : undefined;
}

export type CreativeProfile = { text: string; version: number };

/** הפרופיל של המשתמש. שורה שחסרה — פרופיל ריק בגרסה 0 (השמירה הראשונה יוצרת אותה). כשל בקריאה — נזרק */
export async function loadCreativeProfile(db: SupabaseClient, userId: string): Promise<CreativeProfile> {
  const { data, error } = await db.from("profiles").select("creative_profile, creative_profile_version").eq("id", userId).maybeSingle();
  if (error) throw error;
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    text: typeof row.creative_profile === "string" ? row.creative_profile : "",
    version: typeof row.creative_profile_version === "number" ? row.creative_profile_version : 0,
  };
}

/**
 * הפרופיל להשראה. **כשל בקריאה לא עוצר את ההשראה:** הוא נרשם בלוג (log), וההשראה ממשיכה כאילו הפרופיל ריק — הפיצ'ר
 * צריך לעבוד גם בלי פרופיל (דרישה מהתוכנית), וזה בדיוק המצב הזה
 */
export async function creativeProfileOrEmpty(db: SupabaseClient, userId: string, log: (err: unknown) => void): Promise<string> {
  try {
    return (await loadCreativeProfile(db, userId)).text;
  } catch (err) {
    log(err);
    return "";
  }
}

export type SaveCreativeProfileResult = { kind: "saved"; version: number } | { kind: "conflict"; version: number };

/**
 * שומר אם baseVersion היא הגרסה העדכנית — השוואה ועדכון באותה פעולה, תחת נעילת שורה (save_creative_profile). שמירה מעותק
 * ישן (לשונית אחרת) לא דורסת: מחזירה conflict עם הגרסה הנוכחית. כשל במסד — נזרק. תשובה בלי צורה צפויה — נזרקת, כי היא לא
 * מוכיחה שהשמירה קרתה (K11)
 */
export async function saveCreativeProfile(db: SupabaseClient, baseVersion: number, text: string): Promise<SaveCreativeProfileResult> {
  const { data, error } = await db.rpc("save_creative_profile", { p_base_version: baseVersion, p_text: text });
  if (error) throw error;
  const r = (data ?? null) as Record<string, unknown> | null;
  if (!r || typeof r.version !== "number" || typeof r.conflict !== "boolean") throw new Error("save_creative_profile: unexpected reply");
  return r.conflict ? { kind: "conflict", version: r.version } : { kind: "saved", version: r.version };
}
