/**
 * המבנה של מצגת והחוקים שלה — מקום אחד לשרת (app/api/presentations), לעורך (app/presentations/page.tsx), ולכל מה
 * שבודק את הפלט של המודל. קוד טהור בלי תלויות, ולכן אפשר לייבא אותו גם מהדפדפן וגם מבדיקות.
 *
 * **הוראות המערכת לא כאן** אלא ב-presentation-prompt.ts: הקובץ הזה נטען גם בדפדפן (הדף מייבא ממנו), ומשלב 3 ההוראות
 * כוללות את השכבות המשותפות (lib/prompts/layers), שלא חושפים למשתמש (המפרט הקודם, סעיף 9). עד שלב 3 ההוראה ישבה כאן כקבוע מחרוזת, וה-bundler השמיט
 * אותה מה-JavaScript של הדף כי הדף לא משתמש בה (נבדק בבנייה של 9.12.2026). ההפרדה לא נשענת על ההשמטה הזו — שתלויה
 * בניתוח של ה-bundler, ובקריאה לפונקציה ברמת המודול (systemPrompt) היא לא מובטחת. הבדיקה tests/prompts/client-boundary.test.ts
 * נכשלת אם קובץ של הדפדפן מגיע, בשרשרת הייבוא, לשכבת הפרומפטים.
 *
 * **תקרת הנקודות בשקופית:** עד דצמבר 2026 היו לה שלושה ערכים — הפרומפט ביקש "עד 5", הבדיקה בשרת אפשרה 8, והעורך
 * חתך ל-8 וכתב "עד 8". ההחלטה (אמיר, 9.12.2026): 5. מכאן נגזרים הטקסט בפרומפט, הבדיקה בשרת, והחיתוך והתווית בעורך,
 * ולכן שינוי עתידי הוא שינוי בשורה אחת. לפני ההורדה נבדק שאין במסד מצגות שמורות (ולכן אין שקופיות עם 6–8 נקודות
 * שהיו נכשלות בשמירה הבאה).
 */
export const MAX_BULLETS_PER_SLIDE = 5;

/** אורך נקודה אחת, בתווים */
export const MAX_BULLET_CHARS = 500;

/** המבנה של מצגת, כפי שה-AI מחזיר אותה וכפי שהיא נשמרת במסד */
export type Slide = { title: string; bullets: string[]; notes: string };
export type Deck = { title: string; slides: Slide[] };

// אובייקט כלשהו (לא null) שאפשר לקרוא ממנו שדות לפי שם
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

export function isSlide(s: unknown): s is Slide {
  if (!isRecord(s)) return false;
  const { title, bullets, notes } = s;
  return typeof title === "string" && title.length <= 200
    && Array.isArray(bullets) && bullets.length <= MAX_BULLETS_PER_SLIDE
    && bullets.every((x) => typeof x === "string" && x.length <= MAX_BULLET_CHARS)
    && typeof notes === "string" && notes.length <= 3000;
}

/** בודקת שהנתונים (מה-AI או מהדפדפן) הם מצגת תקינה; אחרי בדיקה מוצלחת TypeScript יודע שזה Deck */
export function isDeck(d: unknown): d is Deck {
  if (!isRecord(d)) return false;
  const { title, slides } = d;
  return typeof title === "string" && title.trim().length > 0 && title.length <= 200
    && Array.isArray(slides) && slides.length >= 1 && slides.length <= 30 && slides.every(isSlide);
}

/**
 * הנקודות מתוך תיבת הטקסט בעורך: נקודה בכל שורה, עד MAX_BULLETS_PER_SLIDE, וכל אחת עד MAX_BULLET_CHARS.
 * החיתוך כאן ולא רק בשרת, כדי שמה שהמשתמש רואה בעורך הוא מה שיישמר.
 */
export function bulletsFromText(text: string): string[] {
  return text.split("\n").slice(0, MAX_BULLETS_PER_SLIDE).map((x) => x.slice(0, MAX_BULLET_CHARS));
}
