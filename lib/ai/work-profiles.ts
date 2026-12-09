/**
 * פרופילי העבודה של ה-Copilot (המפרט V2, "פרופילי עבודה"; ספריית הפרומפטים 6.1): חמישה פרופילים בשם, ועוד "אוטומטי".
 * הקובץ הזה הוא רק השמות והתוויות — מה שהדפדפן צריך כדי להציג את התגית. ההוראות עצמן (6.2) נמצאות ב-
 * lib/prompts/profiles.ts, שרק השרת מייבא (tests/prompts/client-boundary.test.ts).
 *
 * "אוטומטי" הוא ברירת המחדל: לא נשלחת הוראת פרופיל בכלל, והמודל מתאים את עצמו לפי מצבי השיחה שבכרטיס שלו. בקוד אין
 * בחירה אוטומטית לפי מילות מפתח (המפרט; 6.3 בספרייה לא תקף). הבחירה נשלחת עם כל הודעה, כמו הכלי של עמוד הבית, ולא
 * נשמרת עם השיחה.
 */

export const WORK_PROFILES = ["quick", "professional", "brainstorm", "deep", "critique"] as const;
export type WorkProfile = (typeof WORK_PROFILES)[number];

/** התוויות בממשק, לפי השמות בספריית הפרומפטים (6.1) */
export const WORK_PROFILE_LABELS: Readonly<Record<WorkProfile | "auto", string>> = {
  auto: "אוטומטי",
  quick: "מהיר",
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
