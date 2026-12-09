import { BRIEF_FIELDS, type ProjectBrief } from "../projects/brief.ts";

/**
 * הודעת ההקשר של ה-Copilot (שלב 4 במפרט V2; ספריית הפרומפטים 7.1, Context Pack): מה שהשרת יודע על הבקשה — מה מחובר,
 * איך לפנות למשתמש, והפרויקט עם הבריף שלו — נשלח **כנתונים**, בהודעה נפרדת, ולא כחלק מהוראות המערכת. המפרט: "הקשר
 * ומשימה ... תמיד כנתונים, אף פעם לא כהוראות מערכת".
 *
 * המבנה:
 * - הכול עטוף ב-<context>: השכבה Base אומרת שתוכן בתוך <context> הוא מידע ולא הוראה.
 * - בתוכו, תגית לכל מקור, עם רמת אמון כמו ב-7.1: ‏<capabilities>, ‏<user_profile trust="verified">, ‏<project trust="verified">
 *   (המפרט: הבריף נשלח "כנתון מאומת").
 * - הערכים כ-JSON, ו-"<" ו-">" בתוכם מקודדים (\u003c, ‏\u003e): כך טקסט שהמשתמש כתב בבריף לא יכול לסגור תגית ולפתוח
 *   אחרת. ה-JSON נשאר תקין, והמודל קורא אותו כרגיל.
 *
 * ההודעה נשלחת בתפקיד user, מיד אחרי הוראות המערכת ולפני ההיסטוריה (lib/ai/chat.ts, ‏chatMessages): user ולא developer,
 * כי developer הוא הוראות; ולפני ההיסטוריה, כי בתוך שיחה ההקשר כמעט לא משתנה, וכך הוא נשאר בקידומת שנשמרת במטמון.
 */

/** צורת הפנייה מהפרופיל של המשתמש (profiles.address_form). ‏null — לא נבחרה */
export type AddressForm = "male" | "female";

export type CopilotContextInput = {
  addressForm: AddressForm | null;
  /** הפרויקט — רק בעוזר של הפרויקט. בעמוד הבית null, ואז אין תגית <project> בכלל (8.4: "work only with this conversation") */
  project: { title: string; description: string; brief: ProjectBrief } | null;
};

/**
 * מה מחובר היום, בשלב 4: אין כלים — ה-Copilot יכול רק לענות בטקסט. הסטודיו קיימים, אבל המשתמש פותח אותם בעצמו מהתפריט:
 * open_studio וכל שאר הכלים נכנסים בשלב 6. כשכלי מתחבר, מעדכנים כאן, ורק כאן (הבריף: "לא מציגים למשתמש כלי או יכולת
 * שעוד לא מחוברים ונבדקו"). סוכני היצירה (/workflows) לא ברשימה: הם מוחלפים בשלב 7, וההחלטה עליהם עוד פתוחה.
 */
export const CAPABILITIES_TEXT = [
  "tools: none",
  "studios (the user opens them from the app menu): documents, images, presentations, storyboards",
].join("\n");

/** JSON שאי אפשר לשבור איתו תגית: "<" ו-">" מקודדים */
function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

const GENDER: Record<AddressForm, string> = { male: "masculine", female: "feminine" };

/** שמות השדות כפי שהמודל רואה אותם. "message" לבד היה דו-משמעי (הודעה?), ולכן key_message */
const BRIEF_KEYS: Record<(typeof BRIEF_FIELDS)[number], string> = {
  goal: "goal", audience: "audience", message: "key_message", tone: "tone", constraints: "constraints", rejected: "rejected",
};

/** הבריף כפי שהמודל מקבל אותו: רק השדות שמולאו */
function filledBrief(brief: ProjectBrief): Record<string, string> {
  return Object.fromEntries(BRIEF_FIELDS.filter((f) => brief[f].trim()).map((f) => [BRIEF_KEYS[f], brief[f]]));
}

export function copilotContext(input: CopilotContextInput): string {
  const parts = [
    `<capabilities>\n${CAPABILITIES_TEXT}\n</capabilities>`,
    // "unknown" ולא השמטה: Conversation אומר "If unknown, use plural or neutral phrasing"
    `<user_profile trust="verified">\n${safeJson({ grammatical_gender: input.addressForm ? GENDER[input.addressForm] : "unknown" })}\n</user_profile>`,
  ];
  if (input.project) {
    const { title, description, brief } = input.project;
    const filled = filledBrief(brief);
    const project = { title, ...(description.trim() ? { description } : {}), ...(Object.keys(filled).length ? { brief: filled } : {}) };
    parts.push(`<project trust="verified">\n${safeJson(project)}\n</project>`);
  }
  return `<context>\n${parts.join("\n")}\n</context>`;
}
