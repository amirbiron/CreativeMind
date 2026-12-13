/**
 * הסיווג העיוור של הניסוי השני בכרטיס ה-Art Director (out/ad-test-2/PLAN.md, "מה נמדד"). לכל אחד מ-40 הכיוונים (הבקרה, ‏E, ‏F,
 * ‏G) קריאה נפרדת למודל שמקבלת את התוכן ואת הכיוון בלבד: בלי שם החלופה, בלי ה-Seed, ובלי `overrides` (ב-E הוא עלול לחשוף
 * את החלופה). הסדר מעורבב. הפלט: קטגוריית עולם וקטגוריית מוטיב מרשימה קבועה, וציון 1–5 להתאמה לתוכן ולאיכות.
 * הציונים רק מכוונים (ה-Critic, מאותה משפחה, הסכים עם אמיר במתאם 0.21 בשלב 2); מה שמכריע באיכות הוא הדירוג העיוור של אמיר.
 * הפלט: out/ad-test-2/judge/{code}.json ו-judge/key.json (קוד ← חלופה, תוכן, חזרה, Seed). שימוש: node scripts/ad-test-2-judge.mjs
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callJson } from "../src/llm.mjs";
import { CONTENTS } from "./ad-test.mjs";
import { OUT2, seedPlan } from "./ad-test-2.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT1 = path.join(ROOT, "out", "ad-test");
const JUDGE = path.join(OUT2, "judge");
const CONCURRENCY = 4;

export const WORLDS = ["printed-paper", "industrial-technical", "architecture-space", "nature-organic", "cinematic-light", "digital-screen", "geometric-abstract", "modernist-graphic", "craft-material", "luxury-fashion", "other"];
export const MOTIFS = ["line-rule", "cut-tear-perforation", "stamp-mark-label", "grid-structure", "geometric-shape", "texture-grain", "light-glow-gradient", "numbering-sequence", "photographic-crop", "other"];

const SYSTEM = `You are an independent senior art director. You evaluate one proposed visual direction for a Hebrew presentation (1920×1080, right-to-left), against the content it was made for. You did not write it, and you do not know how it was produced.

Classify and score:
- world: the visual world the direction lives in, exactly one of: ${WORLDS.join(", ")}.
  printed-paper = paper documents and print: forms, ledgers, receipts, tickets, stamps, letterpress, stationery, newspapers and print editorial. industrial-technical = machines, engineering drawings, instruments, control systems. architecture-space = buildings, interiors, streets, signage and wayfinding. nature-organic = plants, landscape, natural forms. cinematic-light = film, light and shadow, night, theatrical contrast. digital-screen = interfaces, screens, data displays, code, signals. geometric-abstract = pure shapes and abstract compositions. modernist-graphic = Swiss/International typographic style, posters, strict grids as a graphic system. craft-material = handmade objects and non-paper materials (ceramics, textile, wood, metal). luxury-fashion = premium, fashion and luxury editorial.
- motif: the recurring graphic motif, exactly one of: ${MOTIFS.join(", ")}.
- fit (1–5): how specifically the concept grows out of THIS content, audience and goal. 5 = clearly derived from this content and would not fit another deck; 3 = plausible but generic for the category; 1 = unrelated, or could be pasted onto any deck.
- quality (1–5): would a demanding senior art director approve this as the basis for the deck? Consider a coherent palette with clear roles, a type pairing that suits Hebrew and the concept, a motif that is meaningful and usable on both quiet and peak slides, a specific signature move, imagery consistent with the concept, and readability on a projected slide. 5 = strong and distinctive; 3 = competent but ordinary; 1 = weak, incoherent or generic.

JSON only:
{ "world": string, "world_label_en": string (3–6 words), "motif": string, "fit": number, "fit_he": string (one Hebrew sentence), "quality": number, "quality_he": string (one Hebrew sentence) }`;

/** מה שה-Architect הגדיר לתוכן, בקיצור: מספיק כדי לשפוט התאמה. contents — מפתח ← { cfg, deck } (ברירת מחדל: התכנים של הניסויים) */
function contentSummary(key, contents = CONTENTS) {
  const d = contents[key].deck, cfg = contents[key].cfg;
  return {
    deck_title: d.deck_title, audience: cfg.audience, ...(cfg.goal ? { goal: cfg.goal } : {}), governing_thought: d.governing_thought,
    ...(cfg.brand ? { brand_constraints: "Binding brand palette: forest green #1F3D2B, warm cream #F5F0E6, terracotta #C67D5B, oak #B88B58." } : {}),
    slides: d.slides.map((s) => ({ title: s.title, role: s.visual_brief?.role, focal: s.visual_brief?.focal })),
  };
}
/** הכיוון כפי שהוא נשלח לשיפוט: בלי alternatives (לא חלק מהכיוון שנבחר) ובלי overrides */
function directionForJudge(j) {
  const keep = ["name_he", "concept_he", "rationale_he", "mood", "references", "palette", "type", "motif", "imagery", "signature_move_he", "composition_range"];
  return Object.fromEntries(keep.filter((k) => j[k] !== undefined).map((k) => [k, k === "imagery" && j.imagery && typeof j.imagery === "object" ? { style_he: j.imagery.style_he } : j[k]]));
}

/** כל 40 הכיוונים, עם קוד אטום יציב (לא תלוי בסדר) */
export function allDirections() {
  const seeds = seedPlan();
  const list = [];
  const add = (variant, dir, key, rep) => {
    const file = path.join(dir, `${key}-r${rep}.json`);
    if (!fs.existsSync(file)) return;
    const code = crypto.createHash("sha256").update(`${variant}/${key}-r${rep}`).digest("hex").slice(0, 10);
    list.push({ code, variant, deck: key, rep, seed: variant === "F" ? seeds[`${key}-r${rep}`] : null, file });
  };
  for (const [key, c] of Object.entries(CONTENTS)) for (let r = 1; r <= c.reps; r++) {
    add("base", path.join(OUT1, "base"), key, r);
    for (const v of ["E", "F", "G"]) add(v, path.join(OUT2, v), key, r);
  }
  return list;
}

// ערבוב קבוע (Fisher–Yates עם מחולל קבוע), כדי שהסדר לא יחשוף את החלופה ויהיה ניתן לשחזור
function shuffled(xs, seed) {
  let a = seed;
  const rnd = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [out[i], out[k]] = [out[k], out[i]]; }
  return out;
}

/**
 * הסיווג העיוור לרשימה כלשהי של כיוונים: list — [{ code, file, deck, ...מטא }], ‏dir — תיקיית הפלט, contents — התכנים.
 * כותב dir/key.json (קוד ← מטא) ו-dir/{code}.json לכל כיוון; כיוון שכבר סווג לא נשלח שוב. מחזיר את מספר הכישלונות
 */
export async function judgeAll(list, dir, contents = CONTENTS) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "key.json"), JSON.stringify(Object.fromEntries(list.map(({ code, file, ...m }) => [code, m])), null, 2) + "\n");
  const jobs = shuffled(list, 13122026).filter((x) => !fs.existsSync(path.join(dir, `${x.code}.json`))).map((x) => async () => {
    const direction = directionForJudge(JSON.parse(fs.readFileSync(x.file, "utf8")));
    const { json } = await callJson({
      outDir: dir, meta: { role: "judge", arm: x.code, phase: "judge" }, answerTokens: 1500,
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: JSON.stringify({ content: contentSummary(x.deck, contents), direction }) }],
    });
    fs.writeFileSync(path.join(dir, `${x.code}.json`), JSON.stringify(json, null, 2) + "\n");
  });
  console.log(`directions: ${list.length}, to judge: ${jobs.length}`);
  let next = 0, failed = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      try { await job(); } catch (e) { failed++; console.error("judge failed:", e?.message ?? e); }
    }
  }));
  console.log(`done, failed: ${failed}`);
  return failed;
}

async function main() {
  const failed = await judgeAll(allDirections(), JUDGE);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
