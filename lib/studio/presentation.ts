import { isUuid } from "../uuid.ts";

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

/**
 * המבנה של מצגת, כפי שהשרת מחזיר ושומר אותה. לכל שקופית מזהה יציב (D1 בארכיטקטורה המחוברת, ‏docs/CreativeMind-Connected-Architecture-v0.2.md):
 * UUID שהשרת מצמיד — לא המודל — ושנשאר עם השקופית בעריכה ובהזזה. "שקופית 4" היא רק מיקום; המזהה הוא הזהות, ועליו ייבנו בעתיד
 * "השקופית הזו מבוססת על פסקה ששינית" ו"התמונה הזו שייכת לשקופית הזו".
 */
export type Slide = { id: string; title: string; bullets: string[]; notes: string };
export type Deck = { title: string; slides: Slide[] };

/**
 * מצגת כפי שהיא מגיעה מבחוץ, לפני שהשרת הצמיד מזהים: מהמודל, מהמסד (מצגות שנשמרו לפני D1) או מהדפדפן. המזהה לא נבדק — הוא
 * יכול להיות חסר או מכל טיפוס (לפני D1 השמירה שמרה שדות לא מוכרים כמו שהם, והריצות שמרו את מה שהמודל החזיר); withSlideIds
 * הופכת אותה ל-Deck ומחליפה כל מזהה לא תקין
 */
export type SlideInput = Omit<Slide, "id"> & { id?: unknown };
export type DeckInput = { title: string; slides: SlideInput[] };

// אובייקט כלשהו (לא null) שאפשר לקרוא ממנו שדות לפי שם
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/**
 * בודקת את התוכן בלבד. המזהה לא נבדק כאן: מזהה חסר, לא תקין או מטיפוס אחר (למשל id: 1 במצגת ישנה) הוא לא סיבה לדחות את המצגת —
 * withSlideIds מחליפה אותו. דחייה הייתה הופכת מצגת ישנה ל"לא נמצאה" (deck_missing בריצה), אף שהתוכן שלה תקין
 */
export function isSlide(s: unknown): s is SlideInput {
  if (!isRecord(s)) return false;
  const { title, bullets, notes } = s;
  return typeof title === "string" && title.length <= 200
    && Array.isArray(bullets) && bullets.length <= MAX_BULLETS_PER_SLIDE
    && bullets.every((x) => typeof x === "string" && x.length <= MAX_BULLET_CHARS)
    && typeof notes === "string" && notes.length <= 3000;
}

/** בודקת שהנתונים (מה-AI, מהמסד או מהדפדפן) הם מצגת תקינה; אחרי בדיקה מוצלחת TypeScript יודע שזה DeckInput — המזהים עוד לא בטוחים */
export function isDeck(d: unknown): d is DeckInput {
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

/**
 * מצמידה מזהה יציב לכל שקופית: מזהה קיים ותקין (UUID) נשמר כמו שהוא; חסר, לא תקין, או כפול בתוך אותה מצגת — מוחלף במזהה חדש
 * (הכפול: הראשון נשאר, השאר מקבלים חדשים — כך שכפול בדפדפן עם אותו מזהה לא יוצר שתי שקופיות עם אותה זהות). הסדר והתוכן לא
 * משתנים. כל שקופית נבנית מחדש מהשדות המוכרים בלבד, כך ששדה נוסף שהגיע מבחוץ לא נשמר במסד. newId — בשביל הבדיקות
 */
export function withSlideIds(deck: DeckInput, newId: () => string = () => crypto.randomUUID()): Deck {
  const seen = new Set<string>();
  const slides = deck.slides.map((s): Slide => {
    const keep = isUuid(s.id) && !seen.has(s.id.toLowerCase());
    const id = keep ? (s.id as string) : newId();
    seen.add(id.toLowerCase());
    return { id, title: s.title, bullets: [...s.bullets], notes: s.notes };
  });
  return { title: deck.title, slides };
}

/**
 * מצגת שהמודל החזיר: כל שקופית מקבלת מזהה חדש מהשרת, גם אם המודל החזיר שדה id (לא מבקשים ממנו, אבל הסכמה לא אוסרת שדה נוסף).
 * המזהים הם של השרת בלבד (D1): מזהה שהמודל בחר יכול לחזור על עצמו בין מצגות — מודלים נוטים למזהים "יפים" כמו
 * aaaaaaaa-0000-... — ואז שתי שקופיות בשני תוצרים שונים היו חולקות זהות. בסבב תיקון keepSlideIdsByPosition מעבירה אחר כך את
 * המזהים הקודמים לפי מקום. newId — בשביל הבדיקות
 */
export function deckFromModel(deck: DeckInput, newId: () => string = () => crypto.randomUUID()): Deck {
  return withSlideIds({ title: deck.title, slides: deck.slides.map((s) => ({ title: s.title, bullets: s.bullets, notes: s.notes })) }, newId);
}

/**
 * אחרי סבב תיקון (revise, שלב 7): המודל מחזיר את המצגת כולה מחדש, ומזהים שלו — אם החזיר — לא נשמרים (deckFromModel). התיקון משנה
 * שקופיות במקומן (titles_kept בערכת הבדיקות), ולכן כשמספר השקופיות לא השתנה, כל שקופית מקבלת את המזהה של השקופית שהייתה באותו
 * מקום. כשהמספר השתנה הזהות לא ברורה, ונשארים המזהים החדשים (החלטה של אמיר). מזהה קודם שאינו תקין — גם הוא לא עובר
 */
export function keepSlideIdsByPosition(previous: DeckInput, next: Deck): Deck {
  if (previous.slides.length !== next.slides.length) return next;
  const fixed: DeckInput = { title: next.title, slides: next.slides.map((s, i) => ({ ...s, id: isUuid(previous.slides[i].id) ? previous.slides[i].id : s.id })) };
  return withSlideIds(fixed);
}

/**
 * המצגת כפי שהיא נשלחת למודל, כשמצגת קיימת נשלחת אליו (הביקורת וסבב התיקון, שלב 7): בלי מזהים. המזהים הם של השרת — המודל לא
 * אמור לראות אותם ולא להמציא אותם, ושליחה שלהם הייתה גם משנה את הבקשה בלי סיבה
 */
export function deckForModel(deck: DeckInput): { title: string; slides: { title: string; bullets: string[]; notes: string }[] } {
  return { title: deck.title, slides: deck.slides.map((s) => ({ title: s.title, bullets: s.bullets, notes: s.notes })) };
}
