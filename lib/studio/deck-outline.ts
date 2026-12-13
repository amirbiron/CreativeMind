import { isUuid } from "../uuid.ts";

/**
 * מבנה התוכן של מצגת ב-Presentation Studio V2 (docs/presentation-studio-v2.md, שלב 1): DeckOutline v2, הסכמה שה-Presentation Architect
 * מחזיר (כרטיס התפקיד בניסוי, experiments/deck-design/cards/architect.txt בענף claude/presentation-v2-ad-test, והסכמה שנבדקה שם
 * ב-src/content.mjs). זה התוכן — מקור האמת, נפרד מהעיצוב (ה-HTML וה-CSS נשמרים בעמודה design). שקופית בנויה מבלוקים, ולכל בלוק צורה
 * שמתאימה לרעיון שלו (משפט, נקודות, ציטוט, נתון, השוואה, תהליך, נתונים לגרף), ולא רק מכותרת ונקודות כמו במבנה הקודם (lib/studio/presentation.ts, שהוסר בשלב 2א).
 *
 * ההגדרה נכנסה בשלב 1, ומשלב 2א זה המבנה היחיד: ה-Architect (presentation@4) מחזיר אותו, והנתיב, העורך, הריצות, ה-Reviewer וערכת
 * ההערכה עובדים איתו. קוד טהור בלי תלויות, כדי שגם הדפדפן יוכל לייבא אותו. ה-hash של התוכן — בשרת בלבד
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
  /**
   * ערך של נקודה בגרף: מספר סופי בטווח הזה (U3 — מספרים: סופי וגם טווח). מעבר לו מספר שלם כבר לא מדויק, וההפרשים והסכומים בגרף
   * (lib/studio/design/chart.ts) היו יכולים לגלוש ל-Infinity ולצייר NaN. 24 נקודות בתקרה הזו — עדיין סכום סופי
   */
  dataValueAbs: Number.MAX_SAFE_INTEGER,
  /** הנחות: הרבות ביותר שנמדדו — 4 */
  assumptions: { min: 0, max: 10 },
} as const;

export const SLIDE_ROLES = ["opening", "tension", "evidence", "turn", "proof", "peak", "ask", "recap", "section"] as const;
export const SLIDE_ENERGIES = ["quiet", "normal", "peak"] as const;
export const DECK_ARCS = ["pyramid", "narrative", "teaching", "other"] as const;
export const BLOCK_TYPES = ["statement", "points", "quote", "stat", "comparison", "process", "data"] as const;
export type SlideRole = (typeof SLIDE_ROLES)[number];
export type SlideEnergy = (typeof SLIDE_ENERGIES)[number];
export type DeckArc = (typeof DECK_ARCS)[number];

/**
 * הטיפוסים מקבלים את סוג המזהה כפרמטר: string — אחרי שהשרת הצמיד מזהים (withOutlineIds), ו-unknown — תוכן שמגיע מבחוץ (מהמודל,
 * מהמסד או מהדפדפן), שהמזהים שלו עוד לא נבדקו. כמו ב-D1 (withSlideIds במבנה הקודם): המזהה הוא הזהות של השקופית, הבלוק או הפריט,
 * והוא של השרת — UUID שנשאר איתם בעריכה ובהזזה
 */
/** המזהה: אחרי withOutlineIds — מחרוזת (UUID); בתוכן מבחוץ — רשות ומכל טיפוס (המודל מחזיר תוכן בלי מזהים) */
type Id<I> = [I] extends [string] ? { id: string } : { id?: unknown };
export type Item<I = string> = Id<I> & { text: string };
export type Block<I = string> =
  | (Id<I> & { type: "statement"; text: string })
  | (Id<I> & { type: "points"; items: Item<I>[] })
  | (Id<I> & { type: "quote"; text: string; attribution: string })
  | (Id<I> & { type: "stat"; value: string; label: string; context?: string; source: string })
  | (Id<I> & { type: "comparison"; columns: (Id<I> & { label: string; items: Item<I>[] })[]; verdict?: string })
  | (Id<I> & { type: "process"; steps: (Id<I> & { label: string; detail?: string })[] })
  | (Id<I> & { type: "data"; unit: string; series: (Id<I> & { label: string; points: (Id<I> & { label: string; value: number })[] })[]; source: string; takeaway: string });

/** ההנחיה החזותית של ה-Architect למעצב: מה השקופית צריכה להראות ולמה. היא לא חלק מהתוכן שה-hash מכסה (deck-outline-hash.ts) */
export type VisualBrief = {
  role: SlideRole; focal: string; show: string; form: string; density: string; energy: SlideEnergy;
  image: "none" | { subject: string; mood: string; why: string };
  data_note?: string;
};
export type OutlineSlide<I = string> = Id<I> & { title: string; blocks: Block<I>[]; notes: string; visual_brief: VisualBrief };
export type DeckOutline<I = string> = {
  title: string; governing_thought: string; arc: DeckArc; live: boolean; assumptions: string[]; slides: OutlineSlide<I>[];
};
export type DeckOutlineInput = DeckOutline<unknown>;

// אובייקט כלשהו (לא null ולא מערך) שאפשר לקרוא ממנו שדות לפי שם
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
/**
 * הבדיקה אוספת בעיות, כל אחת עם הנתיב שלה ("slides[2].blocks[0].items: 1 items, expected 2–5"), ולא רק כן/לא: כשהמודל מחזיר מבנה
 * לא תקין, הבעיות חוזרות אליו בניסיון השני (כמו בניסוי — אחת משלוש המצגות של שלב 2 נזקקה לניסיון כזה), ונרשמות בלוג. הן באנגלית,
 * כי הן הולכות למודל ולא למשתמש, ובלי תוכן — רק נתיב, סוג הבעיה ומספרים (K7)
 */
type Problems = string[];
const L = OUTLINE_LIMITS;

// טקסט: מחרוזת שאינה רק רווחים, עד התקרה. optional — חסר (undefined) עובר; ריק או null לא
function checkText(p: Problems, path: string, v: unknown, max: number, optional = false): void {
  if (optional && v === undefined) return;
  if (typeof v !== "string") p.push(`${path}: expected a string`);
  else if (!v.trim()) p.push(`${path}: empty`);
  else if (v.length > max) p.push(`${path}: ${v.length} characters, at most ${max}`);
}
// מערך באורך שבטווח; each בודק כל איבר. מחזיר את המערך כשהוא מערך, כדי שהקורא לא יבדוק שוב
function checkList(p: Problems, path: string, v: unknown, range: { min: number; max: number }, each: (x: unknown, at: string) => void): void {
  if (!Array.isArray(v)) { p.push(`${path}: expected an array`); return; }
  if (v.length < range.min || v.length > range.max) p.push(`${path}: ${v.length} items, expected ${range.min}–${range.max}`);
  v.forEach((x, i) => each(x, `${path}[${i}]`));
}
// ערך מתוך רשימה סגורה: הטיפוס נבדק לפני החברות (U3)
function checkOneOf(p: Problems, path: string, v: unknown, values: readonly string[]): void {
  if (typeof v !== "string" || !values.includes(v)) p.push(`${path}: expected one of ${values.join(" | ")}`);
}
// אובייקט: אחרת בעיה אחת, והבדיקה של השדות שלו לא רצה
function asRecord(p: Problems, path: string, v: unknown): Record<string, unknown> | null {
  if (isRecord(v)) return v;
  p.push(`${path}: expected an object`);
  return null;
}

function checkItem(p: Problems, v: unknown, at: string): void {
  const r = asRecord(p, at, v);
  if (r) checkText(p, `${at}.text`, r.text, L.textChars);
}

function checkBlock(p: Problems, v: unknown, at: string): void {
  const b = asRecord(p, at, v);
  if (!b) return;
  switch (b.type) {
    case "statement": checkText(p, `${at}.text`, b.text, L.textChars); return;
    case "points": checkList(p, `${at}.items`, b.items, L.points, (x, i) => checkItem(p, x, i)); return;
    case "quote": checkText(p, `${at}.text`, b.text, L.textChars); checkText(p, `${at}.attribution`, b.attribution, L.shortChars); return;
    case "stat":
      checkText(p, `${at}.value`, b.value, L.shortChars); checkText(p, `${at}.label`, b.label, L.shortChars);
      checkText(p, `${at}.context`, b.context, L.textChars, true); checkText(p, `${at}.source`, b.source, L.textChars);
      return;
    case "comparison":
      checkList(p, `${at}.columns`, b.columns, L.comparisonColumns, (x, c) => {
        const col = asRecord(p, c, x);
        if (!col) return;
        checkText(p, `${c}.label`, col.label, L.shortChars);
        checkList(p, `${c}.items`, col.items, L.comparisonItems, (y, i) => checkItem(p, y, i));
      });
      checkText(p, `${at}.verdict`, b.verdict, L.textChars, true);
      return;
    case "process":
      checkList(p, `${at}.steps`, b.steps, L.processSteps, (x, s) => {
        const step = asRecord(p, s, x);
        if (!step) return;
        checkText(p, `${s}.label`, step.label, L.shortChars); checkText(p, `${s}.detail`, step.detail, L.textChars, true);
      });
      return;
    case "data":
      checkText(p, `${at}.unit`, b.unit, L.shortChars); checkText(p, `${at}.source`, b.source, L.textChars); checkText(p, `${at}.takeaway`, b.takeaway, L.textChars);
      checkList(p, `${at}.series`, b.series, L.dataSeries, (x, s) => {
        const series = asRecord(p, s, x);
        if (!series) return;
        checkText(p, `${s}.label`, series.label, L.shortChars);
        checkList(p, `${s}.points`, series.points, L.dataPoints, (y, pt) => {
          const point = asRecord(p, pt, y);
          if (!point) return;
          checkText(p, `${pt}.label`, point.label, L.shortChars);
          if (typeof point.value !== "number" || !Number.isFinite(point.value) || Math.abs(point.value) > L.dataValueAbs) p.push(`${pt}.value: expected a finite number up to ${L.dataValueAbs} in absolute value`);
        });
      });
      return;
    default: checkOneOf(p, `${at}.type`, b.type, BLOCK_TYPES);
  }
}

function checkVisualBrief(p: Problems, v: unknown, at: string): void {
  const vb = asRecord(p, at, v);
  if (!vb) return;
  checkOneOf(p, `${at}.role`, vb.role, SLIDE_ROLES);
  checkText(p, `${at}.focal`, vb.focal, L.shortChars); checkText(p, `${at}.show`, vb.show, L.textChars);
  checkText(p, `${at}.form`, vb.form, L.textChars); checkText(p, `${at}.density`, vb.density, L.shortChars);
  checkOneOf(p, `${at}.energy`, vb.energy, SLIDE_ENERGIES);
  if (vb.image !== "none") {
    const img = isRecord(vb.image) ? vb.image : null;
    if (!img) p.push(`${at}.image: expected "none" or {subject, mood, why}`);
    else { checkText(p, `${at}.image.subject`, img.subject, L.textChars); checkText(p, `${at}.image.mood`, img.mood, L.shortChars); checkText(p, `${at}.image.why`, img.why, L.textChars); }
  }
  checkText(p, `${at}.data_note`, vb.data_note, L.textChars, true);
}

function checkSlide(p: Problems, v: unknown, at: string): void {
  const s = asRecord(p, at, v);
  if (!s) return;
  checkText(p, `${at}.title`, s.title, L.shortChars);
  checkList(p, `${at}.blocks`, s.blocks, L.blocks, (x, b) => checkBlock(p, x, b));
  if (typeof s.notes !== "string") p.push(`${at}.notes: expected a string`);
  else if (s.notes.length > L.notesChars) p.push(`${at}.notes: ${s.notes.length} characters, at most ${L.notesChars}`);
  checkVisualBrief(p, s.visual_brief, `${at}.visual_brief`);
}

/**
 * הבעיות במבנה של התוכן (מהמודל, מהמסד או מהדפדפן); רשימה ריקה — תקין. המזהים לא נבדקים כאן — מזהה חסר או לא תקין הוא לא סיבה
 * לדחות את התוכן; withOutlineIds מחליפה אותו. שדות לא מוכרים לא נבדקים, ו-withOutlineIds לא מעבירה אותם הלאה
 */
export function outlineProblems(d: unknown): string[] {
  const p: Problems = [];
  const deck = asRecord(p, "deck", d);
  if (!deck) return p;
  checkText(p, "title", deck.title, L.shortChars);
  checkText(p, "governing_thought", deck.governing_thought, L.textChars);
  checkOneOf(p, "arc", deck.arc, DECK_ARCS);
  if (typeof deck.live !== "boolean") p.push("live: expected a boolean");
  checkList(p, "assumptions", deck.assumptions, L.assumptions, (x, at) => checkText(p, at, x, L.textChars));
  checkList(p, "slides", deck.slides, L.slides, (x, at) => checkSlide(p, x, at));
  return p;
}

/** בודקת שהתוכן תקין (outlineProblems ריקה); אחרי בדיקה מוצלחת TypeScript יודע שזה DeckOutlineInput — המזהים עוד לא בטוחים */
export function isDeckOutline(d: unknown): d is DeckOutlineInput {
  return outlineProblems(d).length === 0;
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

// עותק של התוכן בלי אף מזהה, בכל רמה
function stripIds<T>(v: T): T {
  if (Array.isArray(v)) return v.map(stripIds) as T;
  if (isRecord(v)) return Object.fromEntries(Object.entries(v).filter(([k]) => k !== "id").map(([k, x]) => [k, stripIds(x)])) as T;
  return v;
}

/**
 * תוכן שהמודל החזיר: כל שקופית, בלוק ופריט מקבלים מזהה חדש מהשרת, גם אם המודל החזיר שדה id (הכרטיס אומר לו לא ליצור מזהים, אבל
 * הסכמה לא אוסרת שדה נוסף). אותה סיבה של deckFromModel ב-D1: מזהה שהמודל בחר יכול לחזור על עצמו בין מצגות. newId — בשביל הבדיקות
 */
export function outlineFromModel(deck: DeckOutlineInput, newId: () => string = () => crypto.randomUUID()): DeckOutline {
  return withOutlineIds(stripIds(deck), newId);
}

/**
 * אחרי סבב תיקון: המודל מחזיר את המצגת כולה מחדש, עם מזהים חדשים (outlineFromModel). התיקון משנה שקופיות במקומן, ולכן כשמספר
 * השקופיות לא השתנה, כל שקופית מקבלת את המזהה של השקופית שהייתה באותו מקום — אותו כלל של keepSlideIdsByPosition במבנה הקודם
 * (החלטה של אמיר). הבלוקים והפריטים שומרים על המזהים החדשים: מה שבתוך שקופית יכול להשתנות בתיקון, והזהות שלו לא ברורה
 */
export function keepOutlineIdsByPosition(previous: DeckOutlineInput, next: DeckOutline): DeckOutline {
  if (previous.slides.length !== next.slides.length) return next;
  return withOutlineIds({ ...next, slides: next.slides.map((s, i) => ({ ...s, id: isUuid(previous.slides[i].id) ? previous.slides[i].id : s.id })) });
}

/**
 * התוכן כפי שהוא נשלח למודל כשמצגת קיימת נשלחת אליו (הביקורת וסבב התיקון בריצה): בלי מזהים. המזהים הם של השרת — המודל לא אמור
 * לראות אותם ולא להמציא אותם, ושליחה שלהם הייתה גם משנה את הבקשה בלי סיבה. המעצב (שלב 2ב) כן מקבל אותם: הוא מצביע עליהם
 */
export function outlineForModel(deck: DeckOutlineInput): DeckOutlineInput {
  return stripIds(deck);
}

/** השדות של המצגת כולה, כפי שהם נשמרים בעמודה outline (supabase/schema.sql). הכותרת והשקופיות — בעמודות title ו-slides */
export type OutlineColumn = Pick<DeckOutline, "governing_thought" | "arc" | "live" | "assumptions">;

/** מצגת ← העמודות שבהן היא נשמרת: title, ‏slides ו-outline */
export function outlineColumns(deck: DeckOutline): { title: string; slides: OutlineSlide[]; outline: OutlineColumn } {
  return { title: deck.title, slides: deck.slides, outline: { governing_thought: deck.governing_thought, arc: deck.arc, live: deck.live, assumptions: deck.assumptions } };
}

/**
 * שורה מהמסד ← מצגת, לפני בדיקה: הכותרת והשקופיות מהעמודות שלהן, ושאר השדות מ-outline. שורה בלי outline (או עם outline שאינו
 * אובייקט) נותנת מצגת בלי השדות האלה, ו-isDeckOutline דוחה אותה — הקורא מחליט מה לעשות בזה
 */
export function deckFromColumns(row: { title: unknown; slides: unknown; outline: unknown }): unknown {
  const o = isRecord(row.outline) ? row.outline : {};
  return { title: row.title, governing_thought: o.governing_thought, arc: o.arc, live: o.live, assumptions: o.assumptions, slides: row.slides };
}
