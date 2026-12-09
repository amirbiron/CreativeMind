import { isUuid } from "../uuid.ts";

/**
 * מי אדמין: רשימת מזהי משתמשים (Supabase, ‏auth.users.id) במשתנה הסביבה ADMIN_USER_IDS, מופרדים בפסיקים. אותו דפוס של
 * CodeBot (user_roles.py: ‏is_admin לפי ADMIN_USER_IDS), לבקשת אמיר (9.12.2026). קוד שרת בלבד: המשתנה לא מגיע לדפדפן (אין לו
 * קידומת NEXT_PUBLIC_), והמזהה שנבדק מגיע מבדיקת ההתחברות של השרת (db.auth.getUser), לא מהבקשה.
 *
 * נכשל סגור: משתנה ריק או חסר — אין אדמינים. ערך שאינו UUID נזרק מהרשימה ונרשם בלוג (בלי הערך עצמו), כדי ששגיאת הקלדה
 * ב-Render לא תהפוך בשקט ל"אין אדמין" בלי עקבות.
 *
 * מה אדמין מקבל (שלב 7): בלי מכסות — לא התקציב היומי, לא התקרה של כל המשתמשים יחד, ולא המכסות של הסטודיו (תמונות, מצגות,
 * לוחות סיפור). ההוצאה שלו לא נרשמת בטבלת התקציב, ולכן לא נספרת בתקרה הכללית; היא נרשמת בלוג ([ai-cost]).
 */

let cached: { raw: string; ids: ReadonlySet<string> } | null = null;

export function adminUserIds(env: Record<string, string | undefined> = process.env): ReadonlySet<string> {
  const raw = env.ADMIN_USER_IDS ?? "";
  if (cached && cached.raw === raw) return cached.ids;
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const ids = new Set(parts.filter(isUuid).map((s) => s.toLowerCase()));
  const invalid = parts.filter((s) => !isUuid(s)).length;
  if (invalid > 0) console.error(`[admin] ADMIN_USER_IDS: ${invalid} ערכים שאינם מזהה משתמש תקין — לא נכללו`);
  cached = { raw, ids };
  return ids;
}

export function isAdmin(userId: string, env: Record<string, string | undefined> = process.env): boolean {
  return isUuid(userId) && adminUserIds(env).has(userId.toLowerCase());
}
