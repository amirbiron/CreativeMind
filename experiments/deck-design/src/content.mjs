/**
 * התוכן: סכמת DeckOutline v2 (מכרטיס ה-Architect, deck-role-cards-v2.md) ב-Zod, הצמדת מזהים, וחתימות (בריף 2.1, 2.8).
 */
import crypto from "node:crypto";
import { z } from "zod";

const text = z.string().trim().min(1);
const item = z.object({ id: z.string().optional(), text });

const Statement = z.object({ type: z.literal("statement"), id: z.string().optional(), text });
const Points = z.object({ type: z.literal("points"), id: z.string().optional(), items: z.array(item).min(2).max(5) });
const Quote = z.object({ type: z.literal("quote"), id: z.string().optional(), text, attribution: text });
const Stat = z.object({
  type: z.literal("stat"), id: z.string().optional(), value: text, label: text, context: text.optional(), source: text,
});
const Comparison = z.object({
  type: z.literal("comparison"), id: z.string().optional(),
  columns: z.array(z.object({ id: z.string().optional(), label: text, items: z.array(item).min(1) })).min(2).max(3),
  verdict: text.optional(),
});
// 2–9 שלבים: הכרטיס לא קובע תקרה, ומבחני הלחץ מריצים 3 ו-7
const Process = z.object({
  type: z.literal("process"), id: z.string().optional(),
  steps: z.array(z.object({ id: z.string().optional(), label: text, detail: text.optional() })).min(2).max(9),
});
const Data = z.object({
  type: z.literal("data"), id: z.string().optional(), unit: text,
  series: z.array(z.object({
    id: z.string().optional(), label: text,
    points: z.array(z.object({ id: z.string().optional(), label: text, value: z.number().finite() })).min(1),
  })).min(1),
  source: text, takeaway: text,
});
export const Block = z.discriminatedUnion("type", [Statement, Points, Quote, Stat, Comparison, Process, Data]);

const VisualBrief = z.object({
  role: z.enum(["opening", "tension", "evidence", "turn", "proof", "peak", "ask", "recap", "section"]),
  focal: text, show: text, form: text, density: text,
  energy: z.enum(["quiet", "normal", "peak"]),
  image: z.union([z.literal("none"), z.object({ subject: text, mood: text, why: text })]),
  data_note: text.optional(),
});

export const Slide = z.object({
  id: z.string().optional(), title: text, blocks: z.array(Block).min(1).max(3), notes: z.string(), visual_brief: VisualBrief,
});

/** DeckOutline v2, ועוד שדות הבריף של הניסוי (כותרת, קהל) והסימון שהתוכן מדומה */
export const DeckFile = z.object({
  _synthetic: z.object({ is_synthetic: z.literal(true), note_he: text }),
  deck_title: text, audience: text,
  governing_thought: text, arc: z.enum(["pyramid", "narrative", "teaching", "other"]), live: z.boolean(),
  assumptions: z.array(z.string()), slides: z.array(Slide).min(1),
});

/** מזהה קצר עם קידומת. אקראי, כמו ב-D1 בפרודקשן (crypto.randomUUID); ייחודי בתוך המצגת */
function makeIdFactory() {
  const used = new Set();
  return (prefix) => {
    for (;;) {
      const id = `${prefix}_${crypto.randomBytes(3).toString("hex")}`;
      if (!used.has(id)) { used.add(id); return id; }
    }
  };
}

/**
 * מצמיד מזהים אחרי המודל (בריף 2.1, בדיוק כמו D1): ‏sl_* לשקופיות, ‏b_* לסוגי תוכן, ‏i_* לפריטים, לעמודות, לשלבים, לסדרות
 * ולנקודות. מזהה שהגיע בקלט מוחלף תמיד. מחזיר עותק; הקלט לא משתנה.
 */
export function assignIds(deck) {
  const next = makeIdFactory();
  const copy = structuredClone(deck);
  for (const s of copy.slides) {
    s.id = next("sl");
    for (const b of s.blocks) {
      b.id = next("b");
      if (b.type === "points") b.items.forEach((it) => (it.id = next("i")));
      if (b.type === "comparison") b.columns.forEach((c) => { c.id = next("i"); c.items.forEach((it) => (it.id = next("i"))); });
      if (b.type === "process") b.steps.forEach((st) => (st.id = next("i")));
      if (b.type === "data") b.series.forEach((se) => { se.id = next("i"); se.points.forEach((p) => (p.id = next("i"))); });
    }
  }
  return copy;
}

/** JSON קנוני: מפתחות ממוינים בכל רמה, בלי רווחים. מערכים שומרים על הסדר (הסדר הוא חלק מהתוכן) */
export function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") {
    return "{" + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
  }
  return JSON.stringify(v);
}
export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

/** content_hash של שקופית: title, ‏blocks, ‏notes. ה-Visual Brief לא נכלל (בריף 2.8) */
export const slideContentHash = (s) => sha256(canonical({ title: s.title, blocks: s.blocks, notes: s.notes }));
export const deckContentHash = (deck) =>
  sha256(canonical(deck.slides.map((s) => ({ id: s.id, content: slideContentHash(s) }))));

/**
 * design_hash. ‏design = { tokens, css (משותף), slides: { [slideId]: עיצוב השקופית }, assets: { [slot]: sha256 של הקובץ } }.
 * עיצוב השקופית: ב-A וב-C ‏{ html, css } (לפני המיזוג), וב-B ‏{ scene }. בלי intent_he — הוא תיאור, לא חלק מהעיצוב.
 * לשקופית: הטוקנים, ה-CSS המשותף, העיצוב שלה, ושיוך הנכסים שהיא משתמשת בהם.
 */
export function slideDesignHash(design, slideId) {
  const s = design.slides[slideId];
  if (!s) throw new Error(`אין עיצוב לשקופית ${slideId}`);
  const raw = JSON.stringify(s);
  const slots = [...new Set([...raw.matchAll(/data-asset=\\?"([^"\\]+)\\?"|"asset":"([^"]+)"/g)].map((m) => m[1] ?? m[2]))].sort();
  const assets = Object.fromEntries(slots.map((k) => [k, design.assets?.[k] ?? null]));
  return sha256(canonical({ tokens: design.tokens, css: design.css, slide: s, assets }));
}
export function deckDesignHash(design) {
  return sha256(canonical({ tokens: design.tokens, css: design.css, slides: design.slides, assets: design.assets ?? {} }));
}
export const artifactHash = (contentHash, designHash) => sha256(contentHash + ":" + designHash);

/** DeckOutline v2 כפי שה-Architect מחזיר (שלב 2): בלי שדות הבריף של ה-Spike */
export const DeckOutline = z.object({
  governing_thought: text, arc: z.enum(["pyramid", "narrative", "teaching", "other"]), live: z.boolean(),
  assumptions: z.array(z.string()), slides: z.array(Slide).min(1),
});
