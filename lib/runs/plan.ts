import { BUDGET_ESTIMATES, DAILY_BUDGET_MICROS, type BudgetKind } from "../ai/budget-estimates.ts";
import { charCount } from "../documents/limits.ts";
import { IMAGE_RATIO_LABELS, IMAGE_SIZES, IMAGE_STYLES, type ImageRatio, type ImageStyle } from "../studio/image.ts";
import { isUuid } from "../uuid.ts";

/**
 * התוכנית של ריצה (WorkPlan) ותבניות הזרימה — שלב 7 במפרט V2 ("Creative Director", "תבניות זרימה"). קוד טהור בלי תלויות שרת,
 * כי כרטיס האישור בדפדפן (components/chat/ProposalCard.tsx) מציג את אותה תוכנית שהשרת בדק.
 *
 * **רק תבניות (החלטה של אמיר, 9.12.2026):** ה-Director בוחר תבנית מהקוד וממלא אותה — בריף, פרמטרים וקריטריוני קבלה. תוכנית
 * מותאמת אישית לא זמינה עדיין; כשאף תבנית לא מתאימה, ה-Director מחזיר no_template. השלבים של כל תבנית נבנים כאן (planSteps),
 * ולא נכתבים על ידי המודל, ולכן אין צורך בבדיקת גרף: התלויות קבועות בקוד.
 *
 * שתי התבניות (אמיר, 9.12.2026):
 * - launch (השקה) — שמות ← עצירה לבחירת שם ← מצגת ← שתי תמונות ← ביקורת ← [סבב תיקון אחד למצגת ← ביקורת שנייה].
 * - deck_from_document (מצגת ממסמך) — מצגת ממסמך של הפרויקט ← ביקורת ← [סבב תיקון ← ביקורת שנייה].
 * ה-Reviewer בודק את המצגת (כמו בדוגמה של ג'נספארק, 9.14: review על deck). סבב התיקון רץ רק כשהביקורת ביקשה תיקון.
 */

export const TEMPLATE_IDS = ["launch", "deck_from_document"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export const TEMPLATE_LABELS: Readonly<Record<TemplateId, string>> = {
  launch: "השקה: שמות, מצגת ותמונות",
  deck_from_document: "מצגת ממסמך",
};

/** הבריף היצירתי — הפסקה הראשונה של ה-Director (9.3: ‏"objective, audience, single-minded message, tone, constraints, what success looks like") */
export type CreativeBrief = { objective: string; audience: string; message: string; tone: string; constraints: string; success: string };
export type ImageSpec = { description: string; style: ImageStyle; ratio: ImageRatio };
export type Assumption = { text: string; impact: string };

type PlanBase = { goal: string; brief: CreativeBrief; deck: { count: number; audience: string }; assumptions: Assumption[] };
export type LaunchPlan = PlanBase & {
  template: "launch";
  names: { count: number };
  images: [ImageSpec, ImageSpec];
  acceptance: { names: string[]; deck: string[]; images: string[] };
};
export type DeckFromDocumentPlan = PlanBase & {
  template: "deck_from_document";
  /** המסמך מהפרויקט; השם נשמר לתצוגה בכרטיס. הבעלות נבדקת בשרת כשהתוכנית נבנית, ושוב כשהשלב רץ */
  document: { id: string; title: string };
  acceptance: { deck: string[] };
};
export type WorkPlan = LaunchPlan | DeckFromDocumentPlan;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

// ---- בדיקה. השגיאות באנגלית: הן חוזרות ל-Director כשהתוכנית לא תקינה, ובלוג

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** מחרוזת שאחרי trim אינה ריקה, ועד max תווים — אחרת שגיאה (סירוב, לא חיתוך) */
function text(v: unknown, field: string, max: number, required = true): string | { error: string } {
  if (v === null || v === undefined || (typeof v === "string" && !v.trim())) return required ? { error: `${field} is required` } : "";
  if (typeof v !== "string") return { error: `${field} must be a string` };
  const value = v.trim();
  if (charCount(value) > max) return { error: `${field} is too long (${charCount(value)} > ${max})` };
  return value;
}

const failed = (r: unknown): r is { error: string } => isRecord(r) && typeof r.error === "string";

/** 2–4 קריטריוני קבלה בדיקים (9.3: ‏"2–4 acceptance criteria"), כל אחד עד 300 תווים */
function criteria(v: unknown, field: string): string[] | { error: string } {
  if (!Array.isArray(v) || v.length < 2 || v.length > 4) return { error: `${field} must have 2–4 acceptance criteria` };
  const out: string[] = [];
  for (const c of v) {
    const r = text(c, `${field} item`, 300);
    if (failed(r)) return r;
    out.push(r as string);
  }
  return out;
}

function brief(v: unknown): CreativeBrief | { error: string } {
  if (!isRecord(v)) return { error: "brief must be an object" };
  const out: Record<string, string> = {};
  for (const [key, required] of [["objective", true], ["audience", true], ["message", true], ["tone", false], ["constraints", false], ["success", true]] as const) {
    const r = text(v[key], `brief.${key}`, 600, required);
    if (failed(r)) return r;
    out[key] = r as string;
  }
  return out as CreativeBrief;
}

function intIn(v: unknown, field: string, min: number, max: number): number | { error: string } {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : { error: `${field} must be an integer between ${min} and ${max}` };
}

function image(v: unknown, i: number): ImageSpec | { error: string } {
  if (!isRecord(v)) return { error: `images[${i}] must be an object` };
  // תיאור עד 4,000 — אותה תקרה של סטודיו התמונות ושל generate_image
  const description = text(v.description, `images[${i}].description`, 4000);
  if (failed(description)) return description;
  if (typeof v.style !== "string" || !Object.hasOwn(IMAGE_STYLES, v.style)) return { error: `images[${i}].style must be one of: ${Object.keys(IMAGE_STYLES).join(", ")}` };
  if (typeof v.ratio !== "string" || !Object.hasOwn(IMAGE_SIZES, v.ratio)) return { error: `images[${i}].ratio must be one of: ${Object.keys(IMAGE_SIZES).join(", ")}` };
  return { description: description as string, style: v.style as ImageStyle, ratio: v.ratio as ImageRatio };
}

function assumptions(v: unknown): Assumption[] | { error: string } {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 5) return { error: "assumptions must be a list of up to 5" };
  const out: Assumption[] = [];
  for (const a of v) {
    if (!isRecord(a)) return { error: "each assumption must be an object" };
    const t = text(a.text, "assumption.text", 300);
    const impact = text(a.impact, "assumption.impact", 300, false);
    for (const r of [t, impact]) if (failed(r)) return r;
    out.push({ text: t as string, impact: impact as string });
  }
  return out;
}

/**
 * התוכנית אחרי בדיקה — הארגומנטים של הצעת run_workflow (מה שהמשתמש מאשר), ושוב לפני שהריצה נוצרת. goal — המטרה כפי שה-Copilot
 * ניסח אותה בהצעה; document.title — מהמסד, לא מהמודל.
 */
export function parsePlan(raw: unknown): ParseResult<WorkPlan> {
  if (!isRecord(raw)) return { ok: false, error: "plan must be an object" };
  const goal = text(raw.goal, "goal", 2000);
  const b = brief(raw.brief);
  const deck = isRecord(raw.deck) ? raw.deck : {};
  const deckCount = intIn(deck.count, "deck.count", 3, 12);
  // קהל המצגת עד 300 יחידות — אותה תקרה של נתיב המצגות
  const deckAudience = text(deck.audience, "deck.audience", 300, false);
  const a = assumptions(raw.assumptions);
  for (const r of [goal, b, deckCount, deckAudience, a]) if (failed(r)) return { ok: false, error: r.error };
  const acceptance = isRecord(raw.acceptance) ? raw.acceptance : {};
  const base = { goal: goal as string, brief: b as CreativeBrief, deck: { count: deckCount as number, audience: deckAudience as string }, assumptions: a as Assumption[] };

  if (raw.template === "launch") {
    const names = isRecord(raw.names) ? raw.names : {};
    const n = intIn(names.count, "names.count", 4, 10);
    if (failed(n)) return { ok: false, error: n.error };
    if (!Array.isArray(raw.images) || raw.images.length !== 2) return { ok: false, error: "images must have exactly 2 items" };
    const imgs = raw.images.map(image);
    for (const r of imgs) if (failed(r)) return { ok: false, error: r.error };
    const acc = { names: criteria(acceptance.names, "acceptance.names"), deck: criteria(acceptance.deck, "acceptance.deck"), images: criteria(acceptance.images, "acceptance.images") };
    for (const r of Object.values(acc)) if (failed(r)) return { ok: false, error: r.error };
    return { ok: true, value: { template: "launch", ...base, names: { count: n as number }, images: imgs as [ImageSpec, ImageSpec], acceptance: acc as LaunchPlan["acceptance"] } };
  }
  if (raw.template === "deck_from_document") {
    const doc = isRecord(raw.document) ? raw.document : {};
    if (!isUuid(doc.id)) return { ok: false, error: "document.id must be one of the listed documents" };
    const title = text(doc.title, "document.title", 200);
    const deckAcc = criteria(acceptance.deck, "acceptance.deck");
    for (const r of [title, deckAcc]) if (failed(r)) return { ok: false, error: r.error };
    return { ok: true, value: { template: "deck_from_document", ...base, document: { id: doc.id, title: title as string }, acceptance: { deck: deckAcc as string[] } } };
  }
  return { ok: false, error: `template must be one of: ${TEMPLATE_IDS.join(", ")}` };
}

// ---- השלבים

export type StepKind = "names" | "presentation" | "image" | "review" | "fix";

/** שלב כפי שנשמר ב-workflow_steps (create_workflow_run ב-supabase/schema.sql) */
export type StepSpec = {
  seq: number;
  key: string;
  kind: StepKind;
  depends_on: string[];
  condition?: "review_revise";
  requires_approval?: boolean;
  /** מה שהשלב צריך כדי לרוץ: המשימה, הקריטריונים, והפרמטרים מהתוכנית. התוצרים של שלבים קודמים נטענים מהמסד בזמן הריצה */
  input: Record<string, unknown>;
};

/** התוויות של השלבים בעמוד הריצה */
export const STEP_LABELS: Readonly<Record<string, string>> = {
  names: "שמות",
  deck: "מצגת",
  image_1: "תמונה ראשונה",
  image_2: "תמונה שנייה",
  review: "ביקורת",
  fix: "תיקון המצגת",
  review_2: "ביקורת שנייה",
};

const reviewSteps = (seq: number, after: string, criteria: string[]): StepSpec[] => [
  { seq, key: "review", kind: "review", depends_on: [after], input: { target: "deck", acceptance: criteria } },
  { seq: seq + 1, key: "fix", kind: "fix", depends_on: ["review"], condition: "review_revise", input: { target: "deck", review: "review" } },
  { seq: seq + 2, key: "review_2", kind: "review", depends_on: ["fix"], condition: "review_revise", input: { target: "deck", acceptance: criteria } },
];

/** השלבים של תבנית, מהתוכנית שאושרה. הסדר והתלויות קבועים כאן — לא מהמודל */
export function planSteps(plan: WorkPlan): StepSpec[] {
  if (plan.template === "launch") {
    return [
      { seq: 1, key: "names", kind: "names", depends_on: [], requires_approval: true, input: { count: plan.names.count, acceptance: plan.acceptance.names } },
      { seq: 2, key: "deck", kind: "presentation", depends_on: ["names"], input: { count: plan.deck.count, audience: plan.deck.audience, acceptance: plan.acceptance.deck } },
      { seq: 3, key: "image_1", kind: "image", depends_on: ["deck"], input: { ...plan.images[0], acceptance: plan.acceptance.images } },
      { seq: 4, key: "image_2", kind: "image", depends_on: ["image_1"], input: { ...plan.images[1], acceptance: plan.acceptance.images } },
      ...reviewSteps(5, "image_2", plan.acceptance.deck),
    ];
  }
  return [
    { seq: 1, key: "deck", kind: "presentation", depends_on: [], input: { count: plan.deck.count, audience: plan.deck.audience, documentId: plan.document.id, acceptance: plan.acceptance.deck } },
    ...reviewSteps(2, "deck", plan.acceptance.deck),
  ];
}

/**
 * השלבים של כל תבנית במילים — לעמוד תבניות העבודה (app/workflows), לפני שיש תוכנית. נקודת העצירה לבחירת השם כתובה כשלב, כי
 * למשתמש היא כזו. הבדיקה ב-tests/runs/plan.test.ts מוודאת שהסדר זהה ל-planSteps (בלי שלבי סבב התיקון), כדי שהטקסט לא יתיישן
 */
export const TEMPLATE_FLOW: Readonly<Record<TemplateId, readonly string[]>> = {
  launch: ["שמות", "אתם בוחרים שם", "מצגת", "תמונה ראשונה", "תמונה שנייה", "ביקורת"],
  deck_from_document: ["מצגת", "ביקורת"],
};

/** סוג התקציב של כל סוג שלב (lib/ai/budget.ts): תיקון המצגת הוא קריאה של המצגות */
export const STEP_BUDGET_KIND: Readonly<Record<StepKind, BudgetKind>> = {
  names: "writer",
  presentation: "presentation",
  image: "image",
  review: "review",
  fix: "presentation",
};

/**
 * הערכת העלות של ריצה, במיליוניות דולר — סכום ההערכות של השלבים (BUDGET_ESTIMATES), כולל סבב התיקון, ולכן "עד". המפרט V2:
 * "לפני ריצה ארוכה, המשתמש רואה הערכת עלות ומאשר". הקריאה ל-Director כבר קרתה כשהתוכנית נבנתה, ולא נכללת כאן
 */
export function planEstimateMicros(plan: WorkPlan): number {
  return planSteps(plan).reduce((sum, s) => sum + BUDGET_ESTIMATES[STEP_BUDGET_KIND[s.kind]], 0);
}

/** ההערכה כאחוז מהתקציב היומי, מעוגל למעלה — לכרטיס ("עד 25% מהתקציב היומי") */
export function estimatePercent(micros: number): number {
  return Math.ceil((micros / DAILY_BUDGET_MICROS) * 100);
}

/** הפרטים של התוכנית בכרטיס האישור — אותם שדות שהשרת בדק */
export function planDetails(plan: WorkPlan): { label: string; value: string }[] {
  const steps = planSteps(plan).filter((s) => !s.condition).map((s) => STEP_LABELS[s.key] ?? s.key).join(" ← ");
  const rows = [
    { label: "תבנית", value: TEMPLATE_LABELS[plan.template] },
    { label: "מטרה", value: plan.brief.objective },
    { label: "קהל", value: plan.brief.audience },
    { label: "מסר מרכזי", value: plan.brief.message },
    ...(plan.template === "deck_from_document" ? [{ label: "מסמך המקור", value: plan.document.title }] : []),
    { label: "שלבים", value: steps + " (ואם הביקורת מבקשת — סבב תיקון אחד)" },
    { label: "מצגת", value: `${plan.deck.count} שקופיות` },
    ...(plan.template === "launch" ? [
      { label: "שמות", value: `${plan.names.count} הצעות, ואתם בוחרים אחד לפני שהמצגת נבנית` },
      ...plan.images.map((img, i) => ({ label: `תמונה ${i + 1}`, value: `${img.description} (${IMAGE_STYLES[img.style]}, ${IMAGE_RATIO_LABELS[img.ratio]})` })),
    ] : []),
    { label: "עלות משוערת", value: `עד ${estimatePercent(planEstimateMicros(plan))}% מהתקציב היומי` },
  ];
  if (plan.assumptions.length) rows.push({ label: "הנחות", value: plan.assumptions.map((a) => a.text).join(" · ") });
  return rows;
}
