/**
 * פעולות ה-AI של עורך המסמכים: הוראות המערכת, ההוראה של כל פעולה, בניית ההודעה, ועיבוד התשובה. מקום אחד לנתיב
 * (app/api/documents/ai) ולמי שבודק אותו: ה-runner של ערכת הבדיקות (scripts/eval-run.ts) בונה את הבקשה מכאן, ולכן
 * ה-baseline מודד בדיוק את מה שהעורך שולח. הבדיקה tests/e2e/ai-routes.e2e.mjs שומרת שהנתיב שולח את מה שנבנה כאן.
 *
 * הטקסטים עברו לכאן מהנתיב בלי שינוי. זה הפרומפט המפורט ביותר בפרויקט, ובמפרט שכבת האינטליגנציה V2 הוא נשאר הבסיס
 * של מוח "פעולות המסמך". קוד טהור בלי תלויות.
 */

/** ההוראה של כל פעולה קבועה. בקשה חופשית נבנית ב-customInstruction */
export const DOCUMENT_ACTIONS = {
  improve:
    "שפר את הניסוח של הקטע: משפטים ברורים וזורמים יותר, מילים מדויקות יותר, וחיבורים טבעיים בין המשפטים. " +
    "המשמעות, הטון והמידע נשארים כמו שהם — לא מוסיפים רעיונות ולא משמיטים פרטים.",
  shorten:
    "קצר את הקטע לכמחצית מאורכו. שמור על כל המידע החשוב, על המבנה (כותרות, רשימות) ועל הטון, והורד חזרות, " +
    "מילות קישור מיותרות ופירוט שלא מוסיף.",
  expand:
    "הרחב את הקטע: פרט את הרעיונות שכבר נמצאים בו, והוסף הסבר או דוגמה במקום שבו זה עוזר לקורא להבין. " +
    "אל תמציא עובדות, מספרים או מקורות שלא נמצאים בטקסט, ואל תוסיף נושאים חדשים.",
  fix:
    "תקן רק שגיאות: כתיב, דקדוק, פיסוק ורווחים. ניסוח שאינו שגוי נשאר בדיוק כמו שהוא, גם אם אפשר היה לכתוב אותו אחרת.",
} as const;

export type DocumentAction = keyof typeof DOCUMENT_ACTIONS;

/** האם זו אחת הפעולות הקבועות. ‏Object.hasOwn ולא in, כדי ש-"toString" לא ייחשב פעולה */
export function isDocumentAction(value: unknown): value is DocumentAction {
  return typeof value === "string" && Object.hasOwn(DOCUMENT_ACTIONS, value);
}

/** ההוראה של בקשה חופשית: הטקסט של המשתמש (אחרי trim ובדיקת אורך בנתיב), במילים שלו */
export function customInstruction(custom: string): string {
  return "הבקשה של המשתמש, במילים שלו: " + custom;
}

export const DOCUMENT_SYSTEM_PROMPT =
  "אתה עורך טקסט בתוך עורך מסמכי Markdown בעברית, באפליקציה CreativeMind. המשתמש כותב מסמך, סימן בו קטע, " +
  "וביקש פעולה על הקטע הזה בלבד. מה שתחזיר יוצג לו כהצעה, ואם יאשר — יחליף את הקטע המסומן במסמך, כמו שהוא.\n\n" +
  "לכן התשובה היא הקטע החדש בלבד: בלי פתיח כמו \"הנה הגרסה המשופרת\", בלי הסבר על מה ששינית, בלי מירכאות סביב " +
  "התשובה ובלי בלוק קוד שעוטף אותה. אם הקטע המקורי מתחיל בכותרת או ברשימה, גם התשובה מתחילה כך.\n\n" +
  "שמור על תחביר ה-Markdown של הקטע: כותרות, רשימות, רשימות משימות, הדגשות, קישורים, טבלאות ובלוקי קוד. " +
  "שמור גם על השפה: טקסט בעברית נשאר בעברית, ומונחים טכניים, שמות קבצים, פקודות וקוד נשארים כמו שהם — " +
  "קוד לא משנים, אלא אם הבקשה היא לתקן אותו.\n\n" +
  "לפעמים תקבל גם את שם המסמך ואת הטקסט שלפני הקטע ואחריו. הם שם רק כדי שהסגנון והמונחים שלך יתאימו למסמך — " +
  "אל תחזיר אותם, ואל תערוך אותם.";

/** אורך התשובה בטוקנים, לפני המקום לחשיבה ש-textRequest מוסיף (lib/ai/model.ts). הרחבה מחזירה טקסט ארוך יותר */
export function documentAnswerTokens(action: string): number {
  return action === "expand" ? 3500 : 2500;
}

/**
 * ההקשר שלפני הקטע ושם המסמך: עד max התווים **האחרונים** (נקודות קוד). כך זה עובד בנתיב מאז שנכתב — גם בשם המסמך,
 * שבו "האחרונים" מוזר, אבל הועבר כמו שהוא כדי שה-baseline ימדוד את מה שרץ היום. קיצור כאן אינו אובדן תוכן: זה
 * הקשר בלבד, והמסמך עצמו לא נשלח ולא משתנה.
 */
function clipEnd(value: unknown, max: number): string {
  return typeof value === "string" ? Array.from(value).slice(-max).join("") : "";
}

/** ההקשר שאחרי הקטע: עד 1,500 התווים הראשונים */
function clipStart(value: unknown, max: number): string {
  return typeof value === "string" ? Array.from(value).slice(0, max).join("") : "";
}

/**
 * ההודעות של פעולה על קטע מסומן. הקטע עטוף בתגיות, כדי שהמודל לא יתבלבל בינו לבין ההקשר. title, ‏before ו-after
 * מגיעים כמו שהם מהבקשה (גם כשאינם מחרוזת), והקיצור נעשה כאן.
 */
export function documentActionMessages(input: { instruction: string; text: string; title?: unknown; before?: unknown; after?: unknown }) {
  const title = clipEnd(input.title, 200);
  const before = clipEnd(input.before, 1500);
  const after = clipStart(input.after, 1500);
  const userMessage = [
    "הפעולה: " + input.instruction,
    title ? "שם המסמך: " + title : "",
    before ? "הטקסט שלפני הקטע (להקשר בלבד):\n<before>\n" + before + "\n</before>" : "",
    "הקטע המסומן — זה הטקסט שעליו עובדים:\n<selection>\n" + input.text + "\n</selection>",
    after ? "הטקסט שאחרי הקטע (להקשר בלבד):\n<after>\n" + after + "\n</after>" : "",
  ].filter(Boolean).join("\n\n");
  return [
    { role: "system" as const, content: DOCUMENT_SYSTEM_PROMPT },
    { role: "user" as const, content: userMessage },
  ];
}

/** המודל התבקש לא לעטוף בבלוק קוד; אם עטף בכל זאת, והקטע המקורי לא היה בלוק קוד — מסירים את העטיפה החיצונית */
export function unwrapFence(answer: string, original: string): string {
  const trimmed = answer.trim();
  if (original.trimStart().startsWith("```")) return trimmed;
  const m = /^```(?:markdown|md)?[ \t]*\n([\s\S]*?)\n```$/.exec(trimmed);
  return m ? m[1] : trimmed;
}
