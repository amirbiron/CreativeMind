import type { ProjectBrief } from "../projects/brief.ts";
import { projectForModel } from "../projects/context.ts";
import { toolsFor, type ToolScope } from "./tools/definitions.ts";
import type { RecentAction } from "./tools/proposals.ts";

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
 * ההודעה נשלחת בתפקיד user, מיד אחרי הוראות המערכת ולפני ההיסטוריה (lib/ai/chat.ts, ‏chatTurnInput): user ולא developer,
 * כי developer הוא הוראות; ולפני ההיסטוריה, כי בתוך שיחה ההקשר כמעט לא משתנה, וכך הוא נשאר בקידומת שנשמרת במטמון.
 */

/** צורת הפנייה מהפרופיל של המשתמש (profiles.address_form). ‏null — לא נבחרה */
export type AddressForm = "male" | "female";

/**
 * הרעיון שהמשתמש לחץ עליו "בוא נתחיל" (כרטיסי ההשראה או המדף — lib/inspiration/). נשלח כנתון, ולא בתוך ההודעה של המשתמש:
 * כשהוא היה בהודעה ("…הצעד הראשון: קח פסקה ממדריך שפרסמת"), המודל קרא את הצעד הראשון — שנכתב אל המשתמש — כהוראה אליו, וביצע
 * אותו בעצמו ב-6 מתוך 6 הרצות, ולא הציע כלי באף אחת (החלטה של אמיר, 15.12.2026; docs/ai-and-chat.md). השרת טוען אותו מהמסד
 * לפי המזהה, של המשתמש בלבד (loadChosenIdea ב-lib/inspiration/service.ts), ולכן הוא "verified": טקסט שהמערכת הציעה, לא
 * טקסט שהמשתמש כתב בבקשה. מה הוא אומר למודל — בכרטיס ה-Copilot (copilot@2)
 */
export type ChosenIdea = { title: string; pitch: string; whyYou: string; firstStep: string };

export type CopilotContextInput = {
  addressForm: AddressForm | null;
  /** הכלים שמחוברים בהקשר (שלב 6). null — בלי כלים */
  tools?: ToolScope | null;
  /**
   * מה הוצע בשיחה ומה קרה לזה (lib/ai/tools/proposals.ts, ‏recentActions) — כנתון מאומת, כדי שבתור הבא העוזר ידע שההצעה
   * בוצעה, נדחתה או עדיין מחכה, ולא יטען שמשהו בוצע כשלא. ריק — בלי תגית
   */
  recentActions?: readonly RecentAction[];
  /** הפרויקט — רק בעוזר של הפרויקט. בעמוד הבית null, ואז אין תגית <project> בכלל (8.4: "work only with this conversation") */
  project: { title: string; description: string; brief: ProjectBrief } | null;
  /** רק בתור של "בוא נתחיל": הרעיון שנבחר. בלי — אין תגית <chosen_idea> */
  chosenIdea?: ChosenIdea | null;
};

/**
 * מה מחובר באמת, לפי ההקשר (שלב 6): הכלים שהמודל יכול לקרוא להם בעמוד הבית או בפרויקט (lib/ai/tools/definitions.ts,
 * ‏toolsFor — אותה רשימה שנשלחת לו כ-tools), ואיך כל אחד עובד — אוטומטי, או הצעה שהמשתמש מאשר. הבריף: "לא מציגים
 * למשתמש כלי או יכולת שעוד לא מחוברים ונבדקו" — ולכן הרשימה נגזרת מהכלים שנשלחים, ולא כתובה בנפרד. propose_plan (שלב 7) מופיע
 * רק בפרויקט, כמו שהוא נשלח. סוכני היצירה הישנים (/workflows) לא ברשימה: התבניות של שלב 7 מחליפות אותם.
 * בלי scope — "tools: none", כמו בשלב 4. היום שני הנתיבים וערכת הבדיקות תמיד שולחים כלים; המצב הזה נשאר לתור בלי כלים.
 */
export function capabilitiesText(scope: ToolScope | null): string {
  const tools = scope ? toolsFor(scope) : [];
  const describe = (name: string) => (name === "use_playbook" ? `${name} (runs automatically)` : `${name} (creates a proposal; runs only after the user approves it)`);
  return [
    `tools: ${tools.length ? tools.map(describe).join(", ") : "none"}`,
    "studios (the user opens them from the app menu): documents, images, presentations, storyboards",
  ].join("\n");
}

/** בשביל הבדיקות והתיעוד: מה מחובר בלי כלים (שלב 4) */
export const CAPABILITIES_TEXT = capabilitiesText(null);

/** JSON שאי אפשר לשבור איתו תגית: "<" ו-">" מקודדים */
function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

const GENDER: Record<AddressForm, string> = { male: "masculine", female: "feminine" };

export function copilotContext(input: CopilotContextInput): string {
  const parts = [
    `<capabilities>\n${capabilitiesText(input.tools ?? null)}\n</capabilities>`,
    // "unknown" ולא השמטה: Conversation אומר "If unknown, use plural or neutral phrasing"
    `<user_profile trust="verified">\n${safeJson({ grammatical_gender: input.addressForm ? GENDER[input.addressForm] : "unknown" })}\n</user_profile>`,
  ];
  if (input.project) {
    // אותה צורה של הפרויקט בכל נתיב: כותרת, תיאור אם יש, ושדות הבריף שמולאו (lib/projects/context.ts)
    parts.push(`<project trust="verified">\n${safeJson(projectForModel(input.project, input.project.brief))}\n</project>`);
  }
  if (input.recentActions?.length) {
    parts.push(`<recent_actions trust="verified">\n${safeJson(input.recentActions)}\n</recent_actions>`);
  }
  if (input.chosenIdea) {
    // השמות של השדות הם מה שהכרטיס מזכיר (copilot@2: "Its first_step is the user's own task")
    const i = input.chosenIdea;
    parts.push(`<chosen_idea trust="verified">\n${safeJson({ title: i.title, what_gets_made: i.pitch, why_it_fits_the_user: i.whyYou, first_step: i.firstStep })}\n</chosen_idea>`);
  }
  return `<context>\n${parts.join("\n")}\n</context>`;
}
