/**
 * פרופילי העבודה של ה-Copilot (המפרט V2, "פרופילי עבודה"; ספריית הפרומפטים 6.1): הפרופילים בשם, ועוד "אוטומטי".
 * הקובץ הזה הוא רק השמות והתוויות — מה שהדפדפן צריך כדי להציג את התגית. ההוראות עצמן (6.2) נמצאות ב-
 * lib/prompts/profiles.ts, שרק השרת מייבא (tests/prompts/client-boundary.test.ts).
 *
 * "אוטומטי" הוא ברירת המחדל: לא נשלחת הוראת פרופיל בכלל, והמודל מתאים את עצמו לפי מצבי השיחה שבכרטיס שלו. בקוד אין
 * בחירה אוטומטית לפי מילות מפתח (המפרט; 6.3 בספרייה לא תקף). הבחירה נשלחת עם כל הודעה, כמו הכלי של עמוד הבית, ולא
 * נשמרת עם השיחה.
 */

/**
 * "מהיר" (quick) הוסר ב-9.12.2026: הוא לא עבר את בדיקת ההשפעה שלו (6.4 — אורך חציוני קטן לפחות ב-50% מ-standard על
 * אותן בקשות). נמדד: 36.5 מילים מול 57 ב"מקצועי", 64% (evals/runs/2026-12-09-stage4-quick מול ‏-stage4-professional).
 * המפרט: "פרופיל שלא עובר אותה נמחק". להחזיר — אחרי שההוראה שלו משוכתבת ועוברת את הבדיקה.
 */
export const WORK_PROFILES = ["professional", "brainstorm", "deep", "critique"] as const;
export type WorkProfile = (typeof WORK_PROFILES)[number];

/** התוויות בממשק, לפי השמות בספריית הפרומפטים (6.1) */
export const WORK_PROFILE_LABELS: Readonly<Record<WorkProfile | "auto", string>> = {
  auto: "אוטומטי",
  professional: "מקצועי",
  brainstorm: "סיעור מוחות",
  deep: "עבודה עמוקה",
  critique: "ביקורת",
};

/**
 * הפרופיל מתוך הבקשה. כל ערך אחר — כולל "auto", חסר, או לא מחרוזת — הוא null, כלומר אוטומטי. ‏Object.hasOwn על
 * התוויות ולא includes על מחרוזת שלא נבדקה: טיפוס לפני חברות.
 */
export function workProfile(value: unknown): WorkProfile | null {
  return typeof value === "string" && value !== "auto" && (WORK_PROFILES as readonly string[]).includes(value) ? (value as WorkProfile) : null;
}
