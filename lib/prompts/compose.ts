/**
 * שכבת הפרומפטים המשותפת (שלב 3 במפרט שכבת האינטליגנציה V2, "מבנה הפרומפט"): כל הוראות מערכת נבנות מבלוקים, באותו
 * סדר — הקבוע ראשון (השכבות המשותפות שהתפקיד מקבל, לפי הטבלה ב-lib/prompts/roles.ts), אחר כך כרטיס התפקיד של
 * הנתיב, ובסוף, כשיש, חלק משתנה (היום רק הקשר הפרויקט בעוזר של הפרויקט). הסדר הזה הוא בשביל ה-caching של OpenAI,
 * שעובד על קידומת זהה. נתיבים לא קוראים ל-compose ישירות אלא ל-systemPrompt (roles.ts).
 *
 * כל בלוק הוא גרסה שלא משתנה: מזהה ומספר גרסה, והטקסט. שינוי בטקסט הוא גרסה חדשה, והבדיקה
 * tests/prompts/blocks.test.ts נכשלת אם טקסט של גרסה שכבר נרשמה ב-lib/prompts/versions.lock.json השתנה. כל הוראות
 * מערכת שנבנות כאן יודעות מאילו גרסאות הן הורכבו (versions), וכל ריצה של ערכת הבדיקות שומרת את הרשימה.
 */

export type PromptBlock = {
  /** שם הבלוק, למשל "voice" או "assistant-project" */
  readonly id: string;
  /** מספר גרסה שלם, מ-1. טקסט חדש — מספר חדש */
  readonly version: number;
  readonly text: string;
};

export type ComposedPrompt = {
  /** הוראות המערכת שנשלחות למודל */
  text: string;
  /** הבלוקים שמהם הן הורכבו, לפי הסדר, בצורה "id@version" */
  versions: string[];
};

export const blockKey = (b: PromptBlock) => `${b.id}@${b.version}`;

/**
 * מחבר בלוקים לשורת הוראות אחת: שורה ריקה בין בלוק לבלוק, ואחרי האחרון — tail כמו שהוא (בלי מפריד), כי בעוזר של
 * הפרויקט הבלוק האחרון נגמר ב"הקשר הפרויקט: " וה-JSON בא מיד אחריו, כמו שהיה תמיד.
 */
export function compose(blocks: readonly PromptBlock[], tail = ""): ComposedPrompt {
  return { text: blocks.map((b) => b.text).join("\n\n") + tail, versions: blocks.map(blockKey) };
}
