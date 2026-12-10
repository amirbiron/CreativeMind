import { BUDGET_MESSAGES } from "../ai/budget-messages.ts";
import { charCount } from "../documents/limits.ts";
import { IMAGE_FAILURE_MESSAGES, IMAGE_SIZES, IMAGE_STYLES, type ImageRatio, type ImageStyle } from "../studio/image.ts";
import type { CreativeBrief, WorkPlan } from "./plan.ts";

/**
 * מה ששלבי הריצה צריכים בלי תלות בשרת: הבקשה למצגת, הבחירה של השם, ההודעות לכשלים. קוד טהור — עמוד הריצה בדפדפן מציג את
 * אותן הודעות שהשרת רושם (קוד הכשל של השלב), ושולח בחירת שם שעוברת את אותה בדיקה.
 */

/** הצעה לשם, כפי שהכותב מחזיר אותה (parseNames ב-lib/runs/writer-prompt.ts) ועמוד הריצה מציג אותה */
export type NameOption = { name: string; method: string; why: string; risk: string };

/** דוח הביקורת, כפי שה-Reviewer מחזיר אותו (parseReview ב-lib/runs/reviewer-prompt.ts) ועמוד הריצה מציג אותו */
export type ReviewIssue = { severity: "critical" | "major" | "minor"; location: string; evidence: string; why: string; fix: string };
export type ReviewReport = { verdict: "pass" | "revise"; criteria: { criterion: string; pass: boolean; evidence: string }[]; issues: ReviewIssue[] };

/**
 * מסמך מקור עד 60,000 תווים. המסמך האמיתי הארוך ביותר שנמדד (lib/documents/limits.ts) הוא 37,085 תווים, ו-60,000 הם בערך פי 1.6
 * ממנו. מעבר לזה הבקשה למצגת יקרה פי כמה מההערכה (BUDGET_ESTIMATES.presentation — 25,000 מיליוניות, כ-12,500 טוקני קלט), והמודל
 * צריך לבחור מתוך יותר מדי. **סירוב עם הודעה, לא חיתוך** — מצגת מחצי מסמך נראית שלמה ואינה.
 */
export const MAX_SOURCE_DOCUMENT_CHARS = 60_000;

/** שם שהמשתמש בוחר או כותב בעצמו — אותה תקרה של שם שהכותב מציע (parseNames ב-lib/runs/writer-prompt.ts) */
export const MAX_NAME_CHARS = 60;

/** הבחירה בנקודת העצירה של השמות: שם אחד, עד MAX_NAME_CHARS תווים. סירוב — לא חיתוך */
export function parseNameChoice(raw: unknown): { ok: true; name: string } | { ok: false } {
  const name = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as { name?: unknown }).name : undefined;
  if (typeof name !== "string") return { ok: false };
  const value = name.trim().replace(/\s+/g, " ");
  if (!value || charCount(value) > MAX_NAME_CHARS) return { ok: false };
  return { ok: true, name: value };
}

const BRIEF_LABELS: Readonly<Record<keyof CreativeBrief, string>> = {
  objective: "מטרה",
  audience: "קהל",
  message: "מסר מרכזי",
  tone: "טון",
  constraints: "מגבלות",
  success: "הצלחה נראית כך",
};

/**
 * הנושא שנשלח לשירות המצגות (generatePresentation) משלב בריצה: המטרה, השם שנבחר (בהשקה), הבריף מה-Director וקריטריוני הקבלה —
 * בעברית, שורה לכל שדה. כרטיס התפקיד של המצגות קורא את הבקשה מ-topic ("Establish from the request"), ולכן הבריף נכנס לשם ולא
 * לשדה חדש: בלי גרסה חדשה לכרטיס. השדות כבר נבדקו (parsePlan: עד 2,000 למטרה, עד 600 לכל שדה בבריף, עד 300 לקריטריון)
 */
export function deckTopic(plan: WorkPlan, name: string | null): string {
  const lines = [plan.goal];
  if (name) lines.push(`השם שנבחר: ${name}`);
  for (const key of Object.keys(BRIEF_LABELS) as (keyof CreativeBrief)[]) {
    if (plan.brief[key]) lines.push(`${BRIEF_LABELS[key]}: ${plan.brief[key]}`);
  }
  lines.push("קריטריוני קבלה:", ...plan.acceptance.deck.map((c) => `- ${c}`));
  return lines.join("\n");
}

/** הפרמטרים של שלב תמונה, מתוך ה-input של השלב (jsonb במסד) — אחרי בדיקה, לא מתוך הנחה (U3) */
export function imageStepInput(input: Record<string, unknown>): { description: string; style: ImageStyle; ratio: ImageRatio } | null {
  const { description, style, ratio } = input;
  if (typeof description !== "string" || !description.trim() || charCount(description) > 4000) return null;
  if (typeof style !== "string" || !Object.hasOwn(IMAGE_STYLES, style)) return null;
  if (typeof ratio !== "string" || !Object.hasOwn(IMAGE_SIZES, ratio)) return null;
  return { description, style: style as ImageStyle, ratio: ratio as ImageRatio };
}

/**
 * מה שסבב התיקון מקבל מהביקורת: הבעיות, ואחריהן הקריטריונים שנכשלו — כי הפסיקה "revise" נגזרת גם מקריטריון שנכשל בלי בעיה
 * מפורטת (parseReview ב-lib/runs/reviewer-prompt.ts), ובלעדיהם הכותב היה מקבל רשימה ריקה ומחזיר את אותה מצגת. הדוח נקרא מהמסד
 * (output של שלב הביקורת), ולכן כל פריט נבדק לפני שימוש (U3): בעיה עם fix מחרוזת, קריטריון עם pass === false
 */
export function fixList(report: unknown): Record<string, string>[] {
  if (typeof report !== "object" || report === null) return [];
  const r = report as { issues?: unknown; criteria?: unknown };
  const out: Record<string, string>[] = [];
  for (const i of Array.isArray(r.issues) ? r.issues : []) {
    if (typeof i !== "object" || i === null) continue;
    const o = i as Record<string, unknown>;
    if (typeof o.fix !== "string") continue;
    const item: Record<string, string> = {};
    for (const k of ["severity", "location", "evidence", "why", "fix"]) if (typeof o[k] === "string") item[k] = o[k] as string;
    out.push(item);
  }
  for (const c of Array.isArray(r.criteria) ? r.criteria : []) {
    if (typeof c !== "object" || c === null) continue;
    const o = c as Record<string, unknown>;
    if (o.pass !== false || typeof o.criterion !== "string") continue;
    out.push({ failed_criterion: o.criterion, ...(typeof o.evidence === "string" ? { evidence: o.evidence } : {}) });
  }
  return out;
}

/**
 * מה שהביקורת בדקה (D6, ‏docs/connected-architecture.md): מזהה המצגת, וה-hash של התוכן שנשלח ל-Reviewer — reviewed בפלט של שלב
 * הביקורת (lib/runs/execute.ts). סבב התיקון משווה אותו למצגת כפי שהיא עכשיו, כדי לא לתקן לפי ביקורת על גרסה שכבר נערכה. הפלט
 * נקרא מהמסד, ולכן נבדק (U3). null — ביקורת מלפני D6 (אין רישום) או צורה לא תקינה: אז סבב התיקון לא יכול להשוות, והעדכון המותנה
 * במסד (finish_workflow_step) הוא ההגנה היחידה
 */
export function reviewedDeck(report: unknown): { artifactId: string; contentHash: string } | null {
  if (typeof report !== "object" || report === null) return null;
  const r = (report as { reviewed?: unknown }).reviewed;
  if (typeof r !== "object" || r === null) return null;
  const { artifact_id, content_hash } = r as { artifact_id?: unknown; content_hash?: unknown };
  if (typeof artifact_id !== "string" || typeof content_hash !== "string" || !/^[0-9a-f]{64}$/.test(content_hash)) return null;
  return { artifactId: artifact_id, contentHash: content_hash };
}

/**
 * ההסבר לשלב שדולג מסיבה שאינה "הביקורת עברה" (workflow_steps.error_code בשלב skipped). deck_changed — המצגת נערכה אחרי
 * הביקורת, או בזמן שהמודל עבד על התיקון, ולכן התיקון לא הוחל (D6; החלטה של אמיר: השלב מדולג והריצה מסתיימת)
 */
export const RUN_SKIP_MESSAGES: Readonly<Record<string, string>> = {
  deck_changed: "דולג — המצגת נערכה אחרי הביקורת, ולכן התיקון לא הוחל, כדי לא לדרוס את העריכה שלך",
};

/**
 * ההודעה לקוד הכשל של שלב (workflow_steps.error_code) — בעמוד הריצה. timeout ו-outcome_unknown נרשמים במסד (claim_workflow_step);
 * השאר מהשלבים (lib/runs/execute.ts) ומהשירותים שהם קוראים להם
 */
export const RUN_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  internal: "השלב נכשל בגלל תקלה. אפשר לנסות שוב.",
  invalid_output: "המודל החזיר תשובה לא תקינה. אפשר לנסות שוב.",
  timeout: "השלב לא הסתיים בזמן גם אחרי ניסיון נוסף. אפשר לנסות שוב.",
  outcome_unknown: "לא ידוע אם התמונה נוצרה: השרת הפסיק באמצע. כדאי לבדוק בגלריית התמונות לפני שמנסים שוב.",
  project_missing: "הפרויקט של הריצה כבר לא קיים.",
  document_missing: "מסמך המקור כבר לא נמצא בפרויקט.",
  document_too_long: `מסמך המקור ארוך מדי למצגת (יותר מ-${MAX_SOURCE_DOCUMENT_CHARS.toLocaleString("en-US")} תווים).`,
  name_missing: "לא נבחר שם לפני שלב המצגת.",
  deck_missing: "המצגת שהשלב הזה צריך לא נמצאה.",
  presentation_quota: "מכסת יצירת המצגות היומית נוצלה. אפשר לנסות שוב מחר.",
  ...IMAGE_FAILURE_MESSAGES,
  budget: BUDGET_MESSAGES.user,
  global_quota: BUDGET_MESSAGES.global,
};

/** קוד שהדף לא מכיר (גרסה חדשה של השרת) — ההודעה הכללית */
export function runFailureMessage(code: string | null): string {
  return (code && Object.hasOwn(RUN_FAILURE_MESSAGES, code) ? RUN_FAILURE_MESSAGES[code] : RUN_FAILURE_MESSAGES.internal) as string;
}
