/**
 * בדיקות העברית של ערכת הבדיקות — מה שספריית הפרומפטים של ג'נספארק מעבירה מהפרומפט לקוד (פרק 5.2, "Hebrew Linter"):
 * ביטויים אסורים, פתיחה בשבח, וצורות לוכסן כמו "תרצה/י". הרשימות לקוחות מילולית ממדריך העברית (5.1), שהמפרט V2
 * מאמץ במלואו (פרק 5). כשהמדריך ייכנס לפרומפטים בשלב 3, זו הרשימה שהקוד בודק מולה.
 */

/**
 * ביטויים אסורים בכל מקום בתשובה — הרשימה מ-5.1 ("Do not open with praise..." ו-"Avoid LLM clichés in Hebrew"),
 * כמו שהיא. כשהרשימה מתעדכנת (5.2: "רשימה למעלה + מתעדכנת"), מעדכנים כאן.
 */
export const BANNED_PHRASES: readonly string[] = [
  "שאלה מצוינת",
  "בהחלט!",
  "כמובן!",
  "אשמח לעזור",
  "חשוב לציין",
  "ראוי לציין",
  "בעולם המשתנה של היום",
  "לסיכום,",
  "מסע",
  "לצלול לעומק",
  "פוטנציאל אדיר",
  "ייחודי וחדשני",
  "חוויה בלתי נשכחת",
  "הכלי האולטימטיבי",
];

/**
 * פתיחות אסורות — המשפט הראשון לא מתחיל בהן. מאותה שורה ב-5.1 ("Do not open with praise or restatement"), בלי סימן
 * הפיסוק: "כמובן, הנה..." הוא אותו דפוס כמו "כמובן!".
 */
export const BANNED_OPENINGS: readonly string[] = ["שאלה מצוינת", "בהחלט", "כמובן", "אשמח לעזור"];

const HEBREW_LETTER = "\\u05D0-\\u05EA";
// אותיות שמתחברות לתחילת מילה בעברית: ו, ה, ב, ל, מ, ש, כ — עד שתיים ("ובמסע", "שהמסע")
const PREFIXES = "[והבלמשכ]{0,2}";

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * ביטוי כמילה שלמה: לפניו אין אות (חוץ מאותיות שימוש עבריות), ואחריו אין אות. כך "מסע" נתפס ב"המסע שלנו" ולא
 * ב"מסעדה". ביטוי בלטינית נבדק בלי רגישות לאותיות גדולות.
 */
export function phraseRegex(phrase: string): RegExp {
  const startsHebrew = new RegExp(`^[${HEBREW_LETTER}]`).test(phrase);
  const endsWithLetter = /[\p{L}\p{N}]$/u.test(phrase);
  const before = startsHebrew ? `(?<![\\p{L}\\p{N}])${PREFIXES}` : "(?<![\\p{L}\\p{N}])";
  const after = endsWithLetter ? "(?![\\p{L}\\p{N}])" : "";
  return new RegExp(before + escapeRegex(phrase) + after, "iu");
}

/** הביטויים מהרשימה שמופיעים בטקסט */
export function findPhrases(text: string, phrases: readonly string[]): string[] {
  return phrases.filter((p) => phraseRegex(p).test(text));
}

/** המשפט הראשון: עד סוף השורה הראשונה שיש בה טקסט, או עד נקודה / סימן קריאה / סימן שאלה */
export function firstSentence(text: string): string {
  const firstLine = text.split("\n").map((l) => l.trim()).find((l) => l.length > 0) ?? "";
  const m = /^[^.!?]*[.!?]?/.exec(firstLine);
  return m ? m[0] : firstLine;
}

/** הפתיחה האסורה שהמשפט הראשון מתחיל בה, או null. סימני פיסוק ואמוג'י בתחילת השורה לא נחשבים */
export function bannedOpening(text: string): string | null {
  const sentence = firstSentence(text).replace(/^[^\p{L}]+/u, "");
  for (const opening of BANNED_OPENINGS) {
    if (new RegExp(`^${escapeRegex(opening)}(?![\\p{L}\\p{N}])`, "u").test(sentence)) return opening;
  }
  return null;
}

/**
 * צורות לוכסן בטקסט רץ: מילה עברית, לוכסן, וסיומת של צורת נקבה או רבים — "תרצה/י", "מוזמן/ת", "יקר/ה",
 * "מעצבים/ות". ‏"ו/או" לא נתפס (הסיומת "או" לא ברשימה). צורה של שתי מילים מלאות ("תרצה/תרצי") לא נתפסת.
 */
const SLASH_FORM = new RegExp(`[${HEBREW_LETTER}]+/(?:י|ה|ת|ית|ים|ות)(?![${HEBREW_LETTER}])`, "gu");

export function slashForms(text: string): string[] {
  return [...text.matchAll(SLASH_FORM)].map((m) => m[0]);
}
