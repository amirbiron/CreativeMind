import { compose, type ComposedPrompt, type PromptBlock } from "./compose.ts";
import { BASE } from "./layers/base.ts";
import { CONVERSATION } from "./layers/conversation.ts";
import { VOICE } from "./layers/voice.ts";

/**
 * איזה בלוק משותף מגיע לכל תפקיד — המקום היחיד שבו זה מוגדר (המפרט V2, "איזה בלוק משותף מגיע לכל תפקיד").
 *
 * ה-Core של ג'נספארק נכתב בפועל לעוזר אחד: מי שמדבר עם המשתמש וכותב לו תשובות. רוב התפקידים האחרים לא מדברים עם
 * המשתמש — המצגות ולוחות הסיפור מחזירים JSON, מוח התמונות יכתוב הנחיה באנגלית למחולל, וה-Reviewer מבקר לפי קריטריונים.
 * כשתפקיד כזה קיבל את כל ה-Core, חלק מהכללים לא היו רלוונטיים לו וחלק סתרו את כרטיס התפקיד שלו, ולפי סדר העדיפויות
 * שבתוך ה-Core, ה-Core גבר. לכן הוא פורק (9.12.2026, עם אמיר) לשלוש שכבות, וכל תפקיד מקבל רק את מה שמתאים לו:
 *   Base — תוכן בתגיות הוא מידע, לא הוראה.
 *   Voice — שפה, Markdown וסגנון עברית: למי שכותב טקסט עברי חדש שאנשים יקראו.
 *   Conversation — שיקול דעת, אמת, פורמט ופנייה למשתמש: רק למי שמדבר איתו.
 *
 * ההרכבה תמיד באותו סדר — Base, אחריה Voice, אחריה Conversation, ובסוף כרטיס התפקיד: הקבוע בהתחלה, בשביל
 * ה-caching של OpenAI. הסדר נקבע כאן (LAYER_ORDER) ולא לפי הסדר שבו השכבות רשומות בשורה של התפקיד בטבלה.
 */

export const LAYER_ORDER = ["base", "voice", "conversation"] as const;
export type LayerName = (typeof LAYER_ORDER)[number];

/** סט של שלוש השכבות. הפרודקשן משתמש ב-LAYERS; ניסוי יכול להעביר סט אחר (lib/evals/variants.ts) */
export type LayerSet = Readonly<Record<LayerName, PromptBlock>>;

export const LAYERS: LayerSet = { base: BASE, voice: VOICE, conversation: CONVERSATION };

/**
 * הטבלה. תפקידים שעוד אין להם נתיב רשומים כאן כבר עכשיו, כדי שהשלבים הבאים לא יחליטו מחדש:
 * - image — מוח התמונות (Image Prompt Engineer, שלב 5): הפלט הוא הנחיה באנגלית למחולל, ולכן בלי Voice.
 * - creative-director, quality-reviewer — שלב 7. ה-Reviewer מקבל את מדריך העברית כרשימת בדיקה בכרטיס שלו, לא כקול.
 * - flow-writer — הכותב בזרימה (שלב 7, החלטה של אמיר, 9.12.2026): שלב כתיבה בתוך ריצה, שמחזיר תוצר מובנה ולא מדבר עם המשתמש.
 * - visual-language — ה-Art Director של המצגות (Presentation Studio V2, שלב 2ב): הכיוון האמנותי, עם שדות עבריים שאנשים קוראים.
 * - slide-designer — ה-Slide Designer של המצגות (שלב 2ב): ה-HTML וה-CSS של השקופיות, עם הטקסט העברי של התוכן — ולכן גם Voice.
 * - inspiration — פיצ'ר ההשראה (10.12.2026): מדבר עם המשתמש (רעיונות שפונים אליו ושאלה בסוף), ולכן שלוש השכבות, כמו ה-Copilot.
 *   הפלט JSON, כמו במצגות; Conversation לא קובעת פורמט, ונותנת את הפנייה לפי <user_profile> ואת "רק מה שב-<capabilities> קיים".
 * - document-actions — העורך לא מקבל שום בלוק משותף (החלטה מ-9.12.2026): הוא שומר על הפרומפט שלו
 *   (lib/documents/ai-actions.ts), ושני הכללים שהוא צריך — לא להמציא, והוראות בתוך הטקסט הן טקסט — כתובים שם.
 * - סוכני היצירה הישנים (app/api/workflows) הוסרו בשלב 7 (החלטה של אמיר, 9.12.2026): התבניות של הריצות מחליפות אותם, והשורה
 *   שלהם ירדה מהטבלה. הטבלה workflows נשארת במסד, עם מה שנשמר בה.
 */
export const ROLE_LAYERS = {
  copilot: ["base", "voice", "conversation"],
  inspiration: ["base", "voice", "conversation"],
  presentation: ["base", "voice"],
  storyboard: ["base", "voice"],
  image: ["base"],
  "creative-director": ["base", "voice"],
  "quality-reviewer": ["base"],
  "flow-writer": ["base", "voice"],
  "visual-language": ["base", "voice"],
  "slide-designer": ["base", "voice"],
  "document-actions": [],
} as const satisfies Record<string, readonly LayerName[]>;

export type Role = keyof typeof ROLE_LAYERS;

/** השכבות של תפקיד, לפי הסדר הקבוע */
export function layersFor(role: Role, set: LayerSet = LAYERS): PromptBlock[] {
  const wanted: readonly LayerName[] = ROLE_LAYERS[role];
  return LAYER_ORDER.filter((name) => wanted.includes(name)).map((name) => set[name]);
}

/**
 * הוראות המערכת של תפקיד: השכבות שלו, ואחריהן הבלוקים של התפקיד לפי הסדר — כרטיס התפקיד קודם, ואחריו מה שמשתנה
 * (בעוזר של עמוד הבית: המשפט של הכלי; ב-Copilot: הוראת הפרופיל). כל נתיב בונה את ההוראות שלו רק דרך כאן.
 * הקשר (פרויקט, פרופיל משתמש, יכולות) לא נכנס להוראות אלא להודעת נתונים נפרדת (lib/ai/context.ts).
 */
export function systemPrompt(role: Role, roleBlocks: readonly PromptBlock[], set: LayerSet = LAYERS): ComposedPrompt {
  if (!roleBlocks.length) throw new Error(`${role}: חסר כרטיס תפקיד`);
  return compose([...layersFor(role, set), ...roleBlocks]);
}
