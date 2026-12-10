import { capabilitiesText, type AddressForm } from "../ai/context.ts";
import type { ProjectForModel } from "../projects/context.ts";
import type { Direction } from "./directions.ts";
import type { IdeaTags } from "./ideas.ts";

/**
 * הודעת הנתונים של ההשראה — ההקשר כנתונים, בהודעה נפרדת, ולא בהוראות (כמו ב-Copilot, lib/ai/context.ts). הכול בתוך <context>,
 * שהשכבה Base אומרת שהוא מידע ולא הוראה.
 *
 * התגיות:
 * - <capabilities> ו-<user_profile> — אותן תגיות של ה-Copilot, כי שכבת Conversation מפנה אליהן בשמן: מה קיים במערכת (מקור
 *   אחד — capabilitiesText, בלי כלים: ההשראה לא קוראת לכלים), ובאיזו לשון לפנות.
 * - השאר בשמות של ג'נספארק, כמו שהכרטיס (lib/inspiration/prompt.ts) מתאר אותן. ערך חסר נכתב במילים שג'נספארק בחר ("ריק", "אין").
 *
 * הערכים כ-JSON, ו-"<" ו-">" בתוכם מקודדים: כך טקסט שהמשתמש כתב בפרופיל לא יכול לסגור תגית ולפתוח אחרת (אותו safeJson).
 */

export type PastIdea = { title: string; tags: IdeaTags };

export type InspirationContextInput = {
  addressForm: AddressForm | null;
  /** הפרופיל היצירתי, כמו שנשמר; ריק — לא מולא */
  profile: string;
  /** במסך הבית null. בפרויקט: הפרויקט כפי שנשלח לכל תפקיד (כותרת, תיאור, בריף שמולא) ו-5 הפריטים האחרונים */
  project: (ProjectForModel & { recent_items: { type: string; title: string }[] }) | null;
  /** 5 ההצעות האחרונות באותו מקום (הבית, או אותו פרויקט), מהחדשה לישנה */
  alreadySuggested: readonly PastIdea[];
  /** הטקסט שהיה בתיבה כשנלחץ הכפתור; ריק — אין */
  moment: string;
  direction: Direction;
  /** "עוד מהכיוון הזה" — הרעיון שעליו נלחץ */
  liked: PastIdea | null;
  /** רעיונות שסומנו "לא בכיוון" באותו מקום */
  notInterested: readonly PastIdea[];
};

function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

const GENDER: Record<AddressForm, string> = { male: "masculine", female: "feminine" };

export function inspirationContext(input: InspirationContextInput): string {
  const tag = (name: string, body: string) => `<${name}>\n${body}\n</${name}>`;
  const parts = [
    tag("capabilities", capabilitiesText(null)),
    `<user_profile trust="verified">\n${safeJson({ grammatical_gender: input.addressForm ? GENDER[input.addressForm] : "unknown" })}\n</user_profile>`,
    tag("פרופיל_יצירתי", input.profile.trim() ? safeJson(input.profile.trim()) : "ריק"),
    tag("הקשר_פרויקט", input.project ? safeJson(input.project) : "אין — המשתמש נמצא במסך הבית"),
    tag("כבר_הוצע_למשתמש", input.alreadySuggested.length ? safeJson(input.alreadySuggested) : "אין"),
    tag("הרגע", input.moment.trim() ? safeJson(input.moment.trim()) : "אין"),
    tag("כיוון_מוצע", safeJson(input.direction)),
  ];
  if (input.liked) parts.push(tag("אהבתי", safeJson(input.liked)));
  if (input.notInterested.length) parts.push(tag("לא_בכיוון", safeJson(input.notInterested)));
  return `<context>\n${parts.join("\n")}\n</context>`;
}
