/**
 * ניסוי שני בכרטיס ה-Art Director (אמיר, 13.12.2026). התוכנית והקריטריונים נכתבו לפני ההרצה: out/ad-test-2/PLAN.md.
 *   E — הכרטיס הנוכחי + שורה ברשימת ההימנעויות: נייר חמים, חלודה ועולמות דפוס הם הרגל של התפקיד
 *   F — הכרטיס הנוכחי בלי שינוי, ו-creative_seed בקלט: עולם אחד מתוך שישה, השראה בלבד (ה-Seed של כל ריצה נרשם)
 *   G — כרטיס מצומצם: בלי רשימת ההימנעויות, ובלי ארבע הנחיות של איפוק
 * הבקרה היא הכרטיס הנוכחי מהניסוי הראשון (out/ad-test/base): אותו קלט ואותו מודל.
 * כל תוצאה נשמרת לדיסק, וריצה חוזרת משלימה רק מה שחסר. שימוש: node scripts/ad-test-2.mjs [--dry]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { artDirectorInput } from "../src/decks.mjs";
import { callJson } from "../src/llm.mjs";
import { artDirectorCard, artDirectorSystem, replaceOnce } from "../src/prompts.mjs";
import { CONTENTS } from "./ad-test.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUT2 = path.join(ROOT, "out", "ad-test-2");
const CONCURRENCY = 4;

export const E_LINE = {
  from: "- Decoration that carries no meaning.\n",
  to: "- Decoration that carries no meaning.\n- Warm off-white paper grounds with a rust or terracotta accent, and printed-paper worlds (ledgers, forms, receipts, letterpress), are this role's habit. Use them only when the brand or the content is literally about paper, and say why in overrides.\n",
};
const G_CUTS = [
  { from: "A deck is memorable when it commits to one idea and executes it with restraint.", to: "A deck is memorable when it commits to one idea." },
  { from: " The accent is rare and meaningful.", to: "" },
  {
    from: "## Default avoid list (anti-generic)\nDefaults, not laws. Apply them unless the brief or the concept gives a real reason; when you override one, list it in `overrides` with the reason.\n- Rounded cards with icons as the main structure of slides.\n- Purple-blue or teal-purple gradients, glassmorphism, glowing blobs.\n- Emoji or generic icon sets as decoration.\n- Three equal columns as the automatic answer to \"three things\".\n- Centering everything; the same layout on consecutive slides.\n- Stock-photo clichés: handshakes, people pointing at screens, light bulbs, puzzle pieces.\n- Defaulting to the same safe sans-serif in every deck — choose type for character.\n- Decoration that carries no meaning.\n\n",
    to: "",
  },
  { from: "- Decision-makers / investors → restraint, strong typographic hierarchy, clear data, one accent. Boldness comes from scale and confidence, not decoration.", to: "- Decision-makers / investors → strong typographic hierarchy, clear data." },
  { from: "- Five equally loud colors; the accent everywhere.\n", to: "" },
];
export const SEEDS = ["Swiss Modernism", "Cinematic Contrast", "Expressive Geometry", "Organic Minimalism", "Digital Abstraction", "Editorial Luxury"];
export const SEED_NOTE = "A creative starting point from outside, for inspiration only. It is not a template, a ready palette or a layout. Develop an original concept that fits this brief. Brand constraints and explicit preferences in the brief override the seed.";

export const VARIANTS2 = { E: [E_LINE], F: [], G: G_CUTS };
export function variant2Card(name) {
  let card = artDirectorCard();
  for (const c of VARIANTS2[name]) card = replaceOnce(card, c.from, c.to, `ad-test-2 ${name}`);
  return card;
}

// מחולל אקראי קבוע (mulberry32), כדי שבחירת ה-Seed תהיה אקראית ובלתי תלויה בכל ריצה, ועדיין ניתנת לשחזור
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** ה-Seed לכל ריצה של F: { "investor-r1": "Swiss Modernism", ... }. נקבע פעם אחת ונשמר, וריצה חוזרת משתמשת בקובץ */
export function seedPlan() {
  const file = path.join(OUT2, "F", "seeds.json");
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const rnd = mulberry32(20261213);
  const plan = {};
  for (const [k, c] of Object.entries(CONTENTS)) for (let r = 1; r <= c.reps; r++) plan[`${k}-r${r}`] = SEEDS[Math.floor(rnd() * SEEDS.length)];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");
  return plan;
}

export function inputFor(variant, key, rep, seeds) {
  const c = CONTENTS[key];
  const base = artDirectorInput(c.cfg, c.deck);
  return variant === "F" ? { ...base, creative_seed: { world: seeds[`${key}-r${rep}`], how_to_use: SEED_NOTE } } : base;
}

async function main() {
  const dry = process.argv.includes("--dry");
  fs.mkdirSync(path.join(OUT2, "cards"), { recursive: true });
  for (const v of Object.keys(VARIANTS2)) fs.writeFileSync(path.join(OUT2, "cards", `${v}.txt`), variant2Card(v) + "\n");
  const seeds = seedPlan();
  const jobs = [];
  for (const v of Object.keys(VARIANTS2)) for (const [k, c] of Object.entries(CONTENTS)) for (let r = 1; r <= c.reps; r++) {
    const file = path.join(OUT2, v, `${k}-r${r}.json`);
    if (fs.existsSync(file)) continue;
    jobs.push(async () => {
      const { json } = await callJson({
        outDir: OUT2, meta: { role: "art-director", arm: k, phase: `${v}-r${r}` }, answerTokens: 5000,
        messages: [{ role: "system", content: artDirectorSystem(variant2Card(v)) }, { role: "user", content: JSON.stringify(inputFor(v, k, r, seeds)) }],
      });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
    });
  }
  console.log(`jobs: ${jobs.length}${dry ? " (dry run, nothing sent)" : ""}`);
  if (dry) return;
  // עד CONCURRENCY קריאות במקביל. קריאה שנכשלה (גם אחרי הניסיון החוזר של callJson) נרשמת, והשאר ממשיכות
  let next = 0, failed = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      try { await job(); } catch (e) { failed++; console.error("job failed:", e?.message ?? e); }
    }
  }));
  console.log(`done, failed: ${failed}`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
