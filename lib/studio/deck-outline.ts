import { isUuid } from "../uuid.ts";

/**
 * מבנה התוכן של מצגת ב-Presentation Studio V2 (docs/presentation-studio-v2.md, שלב 1): DeckOutline v2, הסכמה שה-Presentation Architect
 * מחזיר (כרטיס התפקיד בניסוי, experiments/deck-design/cards/architect.txt בענף claude/presentation-v2-ad-test, והסכמה שנבדקה שם
 * ב-src/content.mjs). זה התוכן — מקור האמת, נפרד מהעיצוב (ה-HTML וה-CSS נשמרים בעמודה design). שקופית בנויה מבלוקים, ולכל בלוק צורה
 * שמתאימה לרעיון שלו (משפט, נקודות, ציטוט, נתון, השוואה, תהליך, נתונים לגרף), ולא רק מכותרת ונקודות כמו ב-lib/studio/presentation.ts.
 *
 * **בשלב 1 רק ההגדרה.** המחולל, העורך, הייצוא והריצות עוברים להשתמש בה בשלב 2, יחד עם ה-Architect שמייצר אותה; עד אז הם עובדים
 * עם lib/studio/presentation.ts. קוד טהור בלי תלויות, כדי שגם הדפדפן יוכל לייבא אותו. ה-hash של התוכן — בשרת בלבד
 * (deck-outline-hash.ts), כי הוא צריך את node:crypto.
 *
 * **התקרות מסרבות ולא חותכות (U3).** הן נגזרו ממדידה של התוכן האמיתי הארוך ביותר בניסוי (שש מצגות: ה-Spike, שלוש המצגות של שלב 2
 * ושני הבריפים החדשים), עם שוליים רחבים, ותואמות את התקרות של המבנה הקיים: שדה קצר (כותרת, תווית, ערך) עד 200 תווים — הארוך ביותר
 * שנמדד היה 77; שדה טקסט (משפט, פריט, פירוט, מקור) עד 500 — הארוך ביותר 184, וזו גם התקרה של נקודה במבנה הקיים; הערות מרצה עד 3000 —
 * הארוכות ביותר 683. המספרים של הבלוקים, הנקודות, העמודות והשלבים — מהכרטיס של ה-Architect.
 */

export const OUTLINE_LIMITS = {
  /** כותרת, תווית, ערך של נתון, ייחוס של ציטוט — בתווים */
  shortChars: 200,
  /** משפט, פריט, פירוט, מקור, מחשבת המפתח, הנחה, ושדות הטקסט של ההנחיה החזותית — בתווים */
  textChars: 500,
  notesChars: 3000,
  slides: { min: 1, max: 30 },
  /** בלוקים בשקופית: "Budget per live slide: at most 2 blocks… Read-alone: up to 3 blocks" (כרטיס ה-Architect) */
  blocks: { min: 1, max: 3 },
  points: { min: 2, max: 5 },
  comparisonColumns: { min: 2, max: 3 },
  /** פריטים בעמודה של השוואה: הכרטיס לא קובע תקרה; הרבים ביותר שנמדדו — 3 */
  comparisonItems: { min: 1, max: 8 },
  /** שלבים בתהליך: הכרטיס לא קובע תקרה; מבחני הלחץ של הניסוי הריצו 3 ו-7 */
  processSteps: { min: 2, max: 9 },
  /** סדרות בגרף: הרבות ביותר שנמדדו — 1 */
  dataSeries: { min: 1, max: 6 },
  /** נקודות בסדרה: הרבות ביותר שנמדדו — 5; 24 מכסה שנתיים של חודשים */
  dataPoints: { min: 1, max: 24 },
  /** הנחות: הרבות ביותר שנמדדו — 4 */
  assumptions: { min: 0, max: 10 },
} as const;

export const SLIDE_ROLES = ["opening", "tension", "evidence", "turn", "proof", "peak", "ask", "recap", "section"] as const;
export const SLIDE_ENERGIES = ["quiet", "normal", "peak"] as const;
export const DECK_ARCS = ["pyramid", "narrative", "teaching", "other"] as const;
export type SlideRole = (typeof SLIDE_ROLES)[number];
export type SlideEnergy = (typeof SLIDE_ENERGIES)[number];
export type DeckArc = (typeof DECK_ARCS)[number];

/**
 * הטיפוסים מקבלים את סוג המזהה כפרמטר: string — אחרי שהשרת הצמיד מזהים (withOutlineIds), ו-unknown — תוכן שמגיע מבחוץ (מהמודל,
 * מהמסד או מהדפדפן), שהמזהים שלו עוד לא נבדקו. כמו ב-D1 (lib/studio/presentation.ts): המזהה הוא הזהות של השקופית, הבלוק או הפריט,
 * והוא של השרת — UUID שנשאר איתם בעריכה ובהזזה
 */
export type Item<I = string> = { id: I; text: string };
export type Block<I = string> =
  | { type: "statement"; id: I; text: string }
  | { type: "points"; id: I; items: Item<I>[] }
  | { type: "quote"; id: I; text: string; attribution: string }
  | { type: "stat"; id: I; value: string; label: string; context?: string; source: string }
  | { type: "comparison"; id: I; columns: { id: I; label: string; items: Item<I>[] }[]; verdict?: string }
  | { type: "process"; id: I; steps: { id: I; label: string; detail?: string }[] }
  | { type: "data"; id: I; unit: string; series: { id: I; label: string; points: { id: I; label: string; value: number }[] }[]; source: string; takeaway: string };

/** ההנחיה החזותית של ה-Architect למעצב: מה השקופית צריכה להראות ולמה. היא לא חלק מהתוכן שה-hash מכסה (deck-outline-hash.ts) */
export type VisualBrief = {
  role: SlideRole; focal: string; show: string; form: string; density: string; energy: SlideEnergy;
  image: "none" | { subject: string; mood: string; why: string };
  data_note?: string;
};
export type OutlineSlide<I = string> = { id: I; title: string; blocks: Block<I>[]; notes: string; visual_brief: VisualBrief };
export type DeckOutline<I = string> = {
  title: string; governing_thought: string; arc: DeckArc; live: boolean; assumptions: string[]; slides: OutlineSlide<I>[];
};
export type DeckOutlineInput = DeckOutline<unknown>;

// אובייקט כלשהו (לא null ולא מערך) שאפשר לקרוא ממנו שדות לפי שם
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
// טקסט חובה: מחרוזת שאינה רק רווחים, עד התקרה
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max;
// טקסט רשות: חסר (undefined), או טקסט חובה
const optionalText = (v: unknown, max: number) => v === undefined || text(v, max);
const short = (v: unknown) => text(v, OUTLINE_LIMITS.shortChars);
const long = (v: unknown) => text(v, OUTLINE_LIMITS.textChars);
// מערך באורך שבטווח, שכל איבר בו עובר את הבדיקה
const list = (v: unknown, range: { min: number; max: number }, each: (x: unknown) => boolean): v is unknown[] =>
  Array.isArray(v) && v.length >= range.min && v.length <= range.max && v.every(each);
// ערך מתוך רשימה סגורה: הטיפוס נבדק לפני החברות (U3)
const oneOf = (v: unknown, values: readonly string[]) => typeof v === "string" && values.includes(v);

const isItem = (v: unknown) => isRecord(v) && long(v.text);

function isBlock(v: unknown): boolean {
  if (!isRecord(v)) return false;
  switch (v.type) {
    case "statement": return long(v.text);
    case "points": return list(v.items, OUTLINE_LIMITS.points, isItem);
    case "quote": return long(v.text) && short(v.attribution);
    case "stat": return short(v.value) && short(v.label) && optionalText(v.context, OUTLINE_LIMITS.textChars) && long(v.source);
    case "comparison":
      return list(v.columns, OUTLINE_LIMITS.comparisonColumns, (c) => isRecord(c) && short(c.label) && list(c.items, OUTLINE_LIMITS.comparisonItems, isItem))
        && optionalText(v.verdict, OUTLINE_LIMITS.textChars);
    case "process":
      return list(v.steps, OUTLINE_LIMITS.processSteps, (s) => isRecord(s) && short(s.label) && optionalText(s.detail, OUTLINE_LIMITS.textChars));
    case "data":
      return short(v.unit) && long(v.source) && long(v.takeaway)
        && list(v.series, OUTLINE_LIMITS.dataSeries, (s) => isRecord(s) && short(s.label)
          && list(s.points, OUTLINE_LIMITS.dataPoints, (p) => isRecord(p) && short(p.label) && typeof p.value === "number" && Number.isFinite(p.value)));
    default: return false;
  }
}

function isVisualBrief(v: unknown): v is VisualBrief {
  if (!isRecord(v)) return false;
  const img = v.image;
  return oneOf(v.role, SLIDE_ROLES) && short(v.focal) && long(v.show) && long(v.form) && short(v.density) && oneOf(v.energy, SLIDE_ENERGIES)
    && (img === "none" || (isRecord(img) && long(img.subject) && short(img.mood) && long(img.why)))
    && optionalText(v.data_note, OUTLINE_LIMITS.textChars);
}

function isOutlineSlide(v: unknown): boolean {
  return isRecord(v) && short(v.title) && list(v.blocks, OUTLINE_LIMITS.blocks, isBlock)
    && typeof v.notes === "string" && v.notes.length <= OUTLINE_LIMITS.notesChars && isVisualBrief(v.visual_brief);
}

/**
 * בודקת שהתוכן (מהמודל, מהמסד או מהדפדפן) הוא DeckOutline תקין. המזהים לא נבדקים כאן — מזהה חסר או לא תקין הוא לא סיבה לדחות את
 * התוכן; withOutlineIds מחליפה אותו. שדות לא מוכרים לא נבדקים, ו-withOutlineIds לא מעבירה אותם הלאה
 */
export function isDeckOutline(d: unknown): d is DeckOutlineInput {
  if (!isRecord(d)) return false;
  return short(d.title) && long(d.governing_thought) && oneOf(d.arc, DECK_ARCS) && typeof d.live === "boolean"
    && list(d.assumptions, OUTLINE_LIMITS.assumptions, long) && list(d.slides, OUTLINE_LIMITS.slides, isOutlineSlide);
}

/**
 * מצמידה מזהים יציבים לשקופיות, לבלוקים ולכל הפריטים שבתוכם (פריטים, עמודות, שלבים, סדרות ונקודות), באותו כלל כמו withSlideIds ב-D1:
 * מזהה קיים ותקין (UUID) נשמר; חסר, לא תקין, או כפול בתוך המצגת — מוחלף במזהה חדש (הכפול: הראשון נשאר). המזהים ייחודיים בכל המצגת,
 * לא רק בתוך ההורה שלהם, כי המעצב והעורך מצביעים עליהם ישירות. הכול נבנה מחדש מהשדות המוכרים בלבד, כך ששדה נוסף שהגיע מבחוץ לא
 * נשמר; הסדר והתוכן לא משתנים, והקלט לא משתנה. newId — בשביל הבדיקות
 */
export function withOutlineIds(deck: DeckOutlineInput, newId: () => string = () => crypto.randomUUID()): DeckOutline {
  const seen = new Set<string>();
  const id = (v: unknown): string => {
    const keep = isUuid(v) && !seen.has(v.toLowerCase());
    const out = keep ? (v as string) : newId();
    seen.add(out.toLowerCase());
    return out;
  };
  const item = (x: Item<unknown>): Item => ({ id: id(x.id), text: x.text });
  const block = (b: Block<unknown>): Block => {
    switch (b.type) {
      case "statement": return { type: b.type, id: id(b.id), text: b.text };
      case "points": return { type: b.type, id: id(b.id), items: b.items.map(item) };
      case "quote": return { type: b.type, id: id(b.id), text: b.text, attribution: b.attribution };
      case "stat": return { type: b.type, id: id(b.id), value: b.value, label: b.label, ...(b.context === undefined ? {} : { context: b.context }), source: b.source };
      case "comparison": return {
        type: b.type, id: id(b.id), columns: b.columns.map((c) => ({ id: id(c.id), label: c.label, items: c.items.map(item) })),
        ...(b.verdict === undefined ? {} : { verdict: b.verdict }),
      };
      case "process": return { type: b.type, id: id(b.id), steps: b.steps.map((s) => ({ id: id(s.id), label: s.label, ...(s.detail === undefined ? {} : { detail: s.detail }) })) };
      case "data": return {
        type: b.type, id: id(b.id), unit: b.unit,
        series: b.series.map((s) => ({ id: id(s.id), label: s.label, points: s.points.map((p) => ({ id: id(p.id), label: p.label, value: p.value })) })),
        source: b.source, takeaway: b.takeaway,
      };
    }
  };
  const brief = (v: VisualBrief): VisualBrief => ({
    role: v.role, focal: v.focal, show: v.show, form: v.form, density: v.density, energy: v.energy,
    image: v.image === "none" ? "none" : { subject: v.image.subject, mood: v.image.mood, why: v.image.why },
    ...(v.data_note === undefined ? {} : { data_note: v.data_note }),
  });
  return {
    title: deck.title, governing_thought: deck.governing_thought, arc: deck.arc, live: deck.live, assumptions: [...deck.assumptions],
    slides: deck.slides.map((s) => ({ id: id(s.id), title: s.title, blocks: s.blocks.map(block), notes: s.notes, visual_brief: brief(s.visual_brief) })),
  };
}
