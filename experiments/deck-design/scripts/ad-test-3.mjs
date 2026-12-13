/**
 * ניסוי שלישי בכרטיס ה-Art Director (אמיר, 13.12.2026). התוכנית והכלל להכרעה נכתבו לפני ההרצה: out/ad-test-3/PLAN.md.
 *   H — ‏E + F: שורת ההימנעות בכרטיס, ו-creative_seed בקלט עם ההסבר של F ("השראה בלבד")
 *   I — ‏Creative Seed V2: סעיף "Creative Direction Seed" בכרטיס, בנוסח של אמיר מילה במילה, ושם העולם בקלט
 *   J — היסטוריית כיוונים: recent_directions בקלט, תקציר של עד שלושת הכיוונים הקודמים (שרשרת אחת של 9 מצגות ברצף)
 * ב-H וב-I: שלושה Seeds קבועים בריבוע לטיני (כל Seed על כל תוכן פעם אחת, ובכל חזרה שלושה Seeds שונים); בית הקפה עם כל Seed.
 * ב-J: בית הקפה פעם אחת, עם שלושת הכיוונים האחרונים בשרשרת. כל תוצאה נשמרת, וריצה חוזרת משלימה רק מה שחסר.
 * אחרי הריצות — הסיווג העיוור (judgeAll מהניסוי השני, אותו נוסח), לבקרה ולשלוש החלופות.
 * שימוש: node scripts/ad-test-3.mjs [--dry]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { artDirectorInput } from "../src/decks.mjs";
import { callJson } from "../src/llm.mjs";
import { artDirectorCard, artDirectorSystem, replaceOnce } from "../src/prompts.mjs";
import { CONTENTS } from "./ad-test.mjs";
import { E_LINE, SEED_NOTE } from "./ad-test-2.mjs";
import { judgeAll } from "./ad-test-2-judge.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUT3 = path.join(ROOT, "out", "ad-test-3");
const CONCURRENCY = 4;
export const DECKS3 = ["investor", "training", "spike"];
export const SEEDS3 = ["Cinematic Contrast", "Organic Minimalism", "Expressive Geometry"];

// הסעיף של I — הנוסח של אמיר, מילה במילה. נכנס לפני כללי ההחלטה
const I_SECTION = {
  from: "## Decision rules (tendencies, not templates)",
  to: `## Creative Direction Seed

When a creative seed is provided, use it as a governing creative principle, not as optional inspiration.

Translate its defining visual qualities into an original art direction tailored to the specific content, audience and purpose.

The seed must have a recognizable influence on the resulting visual identity, including its tonal character, composition, typography or graphic vocabulary.

Do not merely rename a familiar aesthetic to match the seed.

You retain full creative freedom over colors, fonts, motifs and compositions. The seed is not a template.

Explicit user preferences and existing brand constraints take precedence. If the seed genuinely conflicts with them, explain the conflict briefly and adapt accordingly.

## Decision rules (tendencies, not templates)`,
};
export const J_NOTE = "Summaries of the art directions of this user's most recent decks, newest first. Do not repeat their palette family, visual world, typography or motif: this deck should look clearly different from them. Intentional continuity (when the brief asks for a series or a consistent look) and brand identity take precedence over avoiding repetition.";

export const VARIANTS3 = { H: [E_LINE], I: [I_SECTION], J: [] };
export function variant3Card(name) {
  let card = artDirectorCard();
  for (const c of VARIANTS3[name]) card = replaceOnce(card, c.from, c.to, `ad-test-3 ${name}`);
  return card;
}

/** ריבוע לטיני: בחזרה r, התוכן ה-d מקבל את ה-Seed ה-(d + r − 1) מודולו 3. בית הקפה בחזרה r — ה-Seed ה-r */
export function seedFor(deck, rep) {
  if (deck === "cafe") return SEEDS3[rep - 1];
  return SEEDS3[(DECKS3.indexOf(deck) + rep - 1) % 3];
}

/** תקציר של כיוון ל-J: הפלטה, העולם (שם הקונספט וההפניות), הטיפוגרפיה והמוטיב — לא המצגת עצמה */
export function directionSummary(j) {
  const p = j?.palette && typeof j.palette === "object" ? j.palette : {};
  return {
    name_he: j?.name_he, visual_world: Array.isArray(j?.references) ? j.references : [],
    palette: { background: p.background, text: p.text, text_muted: p.text_muted, accent: p.accent, ...(p.secondary ? { secondary: p.secondary } : {}) },
    typography: { display_font: j?.type?.display_font, text_font: j?.type?.text_font },
    motif: j?.motif?.description_he,
  };
}

function input3(variant, key, rep, history) {
  const c = CONTENTS[key];
  const base = artDirectorInput(c.cfg, c.deck);
  if (variant === "H") return { ...base, creative_seed: { world: seedFor(key, rep), how_to_use: SEED_NOTE } };
  if (variant === "I") return { ...base, creative_seed: seedFor(key, rep) };
  return history.length ? { ...base, recent_directions: { how_to_use: J_NOTE, directions: history.map(directionSummary) } } : base;
}

async function callOne(variant, key, rep, history = []) {
  const file = path.join(OUT3, variant, `${key}-r${rep}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const { json } = await callJson({
    outDir: OUT3, meta: { role: "art-director", arm: key, phase: `${variant}-r${rep}` }, answerTokens: 5000,
    messages: [{ role: "system", content: artDirectorSystem(variant3Card(variant)) }, { role: "user", content: JSON.stringify(input3(variant, key, rep, history)) }],
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
  return json;
}

/** J: שרשרת אחת של 9 מצגות ברצף; כל מצגת מקבלת את עד שלושת הכיוונים שלפניה (החדש ראשון). בסוף — בית הקפה עם שלושת האחרונים */
async function runChain() {
  const chain = [];
  for (let round = 1; round <= 3; round++) for (const key of DECKS3) chain.push({ key, rep: round });
  const made = [];
  const log = [];
  for (const step of chain) {
    const history = made.slice(-3).reverse();
    log.push({ deck: step.key, rep: step.rep, history: made.slice(-3).reverse().map((_, i) => `${chain[made.length - 1 - i].key}-r${chain[made.length - 1 - i].rep}`) });
    made.push(await callOne("J", step.key, step.rep, history));
  }
  log.push({ deck: "cafe", rep: 1, history: chain.slice(-3).reverse().map((s) => `${s.key}-r${s.rep}`) });
  await callOne("J", "cafe", 1, made.slice(-3).reverse());
  fs.writeFileSync(path.join(OUT3, "J", "chain.json"), JSON.stringify(log, null, 2) + "\n");
}

/** כל הכיוונים לסיווג: הבקרה (out/ad-test/base) ו-H, ‏I, ‏J. הקוד של הבקרה זהה לקוד שלה בניסוי השני, כדי שהסיווג שלה ייקרא משם */
export function directions3() {
  const list = [];
  const add = (variant, dir, key, rep, codeKey) => {
    const file = path.join(dir, `${key}-r${rep}.json`);
    if (!fs.existsSync(file)) return;
    const code = crypto.createHash("sha256").update(codeKey).digest("hex").slice(0, 10);
    list.push({ code, variant, deck: key, rep, seed: variant === "H" || variant === "I" ? seedFor(key, rep) : null, file });
  };
  for (const key of [...DECKS3, "cafe"]) for (let r = 1; r <= 3; r++) {
    add("base", path.join(ROOT, "out", "ad-test", "base"), key, r, `base/${key}-r${r}`);
    for (const v of ["H", "I", "J"]) add(v, path.join(OUT3, v), key, r, `exp3/${v}/${key}-r${r}`);
  }
  return list;
}

async function main() {
  const dry = process.argv.includes("--dry");
  fs.mkdirSync(path.join(OUT3, "cards"), { recursive: true });
  for (const v of Object.keys(VARIANTS3)) fs.writeFileSync(path.join(OUT3, "cards", `${v}.txt`), variant3Card(v) + "\n");
  const jobs = [];
  for (const v of ["H", "I"]) for (const key of [...DECKS3, "cafe"]) for (let r = 1; r <= 3; r++) {
    if (!fs.existsSync(path.join(OUT3, v, `${key}-r${r}.json`))) jobs.push(() => callOne(v, key, r));
  }
  console.log(`H+I jobs: ${jobs.length}; J chain: 10 steps${dry ? " (dry run, nothing sent)" : ""}`);
  if (dry) return;
  let next = 0, failed = 0;
  const pool = Promise.all(Array.from({ length: CONCURRENCY - 1 }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      try { await job(); } catch (e) { failed++; console.error("job failed:", e?.message ?? e); }
    }
  }));
  // השרשרת של J רצה במקביל ל-H ול-I, אבל בתוכה כל צעד מחכה לקודם
  const chain = runChain().catch((e) => { failed++; console.error("J chain failed:", e?.message ?? e); });
  await Promise.all([pool, chain]);
  console.log(`runs done, failed: ${failed}`);
  // הסיווג של הבקרה כבר קיים בניסוי השני (אותו קוד ואותו נוסח) — מעתיקים אותו, וכך הוא לא נשלח שוב
  const judgeDir = path.join(OUT3, "judge");
  fs.mkdirSync(judgeDir, { recursive: true });
  for (const x of directions3().filter((d) => d.variant === "base")) {
    const src = path.join(ROOT, "out", "ad-test-2", "judge", `${x.code}.json`);
    if (fs.existsSync(src) && !fs.existsSync(path.join(judgeDir, `${x.code}.json`))) fs.copyFileSync(src, path.join(judgeDir, `${x.code}.json`));
  }
  failed += await judgeAll(directions3(), judgeDir);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
