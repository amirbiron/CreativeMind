/**
 * הניסוי השלישי, שלב ב: החלופות שעברו את הכלל (H ו-J) והבקרה, על שני בריפים חדשים שלא השתתפו בניסויים (out/ad-test-3/PLAN.md).
 * לפי PLAN.md רק המובילה (H) רצה כאן; גם J עבר את הכלל בפער קטן, ולכן הוא רץ גם הוא — סטייה מתועדת ב-REPORT.md.
 *   ה-Architect בונה תוכן משני מסמכי מקור מדומים (content/full/sources/brief-*.txt), כמו בשלב 2.
 *   הבקרה: הכרטיס הנוכחי, שלוש חזרות לכל בריף.
 *   H: שלושת ה-Seeds, כל אחד על כל בריף; בכל חזרה לשני הבריפים Seeds שונים.
 *   J: השרשרת ממשיכה מסוף השרשרת של שלב א (שלושת הכיוונים האחרונים שם), וכל מצגת חדשה מקבלת את עד שלושת הקודמים.
 * אחרי הריצות — הסיווג העיוור. שימוש: node scripts/ad-test-3b.mjs [--dry]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NEW_BRIEFS, architect, artDirectorInput } from "../src/decks.mjs";
import { callJson } from "../src/llm.mjs";
import { artDirectorSystem } from "../src/prompts.mjs";
import { SEED_NOTE } from "./ad-test-2.mjs";
import { judgeAll } from "./ad-test-2-judge.mjs";
import { DECKS3, J_NOTE, OUT3, SEEDS3, directionSummary, variant3Card } from "./ad-test-3.mjs";

export const OUT3B = path.join(OUT3, "new-briefs");
export const BRIEFS = Object.keys(NEW_BRIEFS);
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));

/** בחזרה r: הבריף הראשון מקבל את ה-Seed ה-(r − 1), השני את ה-r (מודולו 3) — כל Seed על כל בריף פעם אחת, ושני Seeds שונים בכל חזרה */
export function seedForBrief(brief, rep) {
  return SEEDS3[(BRIEFS.indexOf(brief) + rep - 1) % 3];
}

export async function loadContents() {
  const contents = {};
  for (const [k, cfg] of Object.entries(NEW_BRIEFS)) contents[k] = { cfg, deck: await architect(k, cfg, OUT3B) };
  return contents;
}

async function callOne(variant, key, rep, contents, extra = {}) {
  const file = path.join(OUT3B, variant, `${key}-r${rep}.json`);
  if (fs.existsSync(file)) return readJson(file);
  const input = { ...artDirectorInput(contents[key].cfg, contents[key].deck), ...extra };
  const card = variant === "base" ? undefined : variant3Card(variant);
  const { json } = await callJson({
    outDir: OUT3B, meta: { role: "art-director", arm: key, phase: `${variant}-r${rep}` }, answerTokens: 5000,
    messages: [{ role: "system", content: artDirectorSystem(card) }, { role: "user", content: JSON.stringify(input) }],
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
  return json;
}

/** J: ממשיכים מסוף השרשרת של שלב א (המצגת האחרונה שם ראשונה) */
async function runChain(contents) {
  const prev = [];
  for (let r = 1; r <= 3; r++) for (const k of DECKS3) prev.push(readJson(path.join(OUT3, "J", `${k}-r${r}.json`)));
  const made = [...prev];
  const log = [];
  for (let r = 1; r <= 3; r++) for (const k of BRIEFS) {
    const history = made.slice(-3).reverse();
    log.push({ deck: k, rep: r, history: history.map((h) => h.name_he) });
    made.push(await callOne("J", k, r, contents, { recent_directions: { how_to_use: J_NOTE, directions: history.map(directionSummary) } }));
  }
  fs.writeFileSync(path.join(OUT3B, "J", "chain.json"), JSON.stringify(log, null, 2) + "\n");
}

export function directions3b() {
  const list = [];
  for (const v of ["base", "H", "J"]) for (const k of BRIEFS) for (let r = 1; r <= 3; r++) {
    const file = path.join(OUT3B, v, `${k}-r${r}.json`);
    if (!fs.existsSync(file)) continue;
    list.push({ code: crypto.createHash("sha256").update(`exp3b/${v}/${k}-r${r}`).digest("hex").slice(0, 10), variant: v, deck: k, rep: r, seed: v === "H" ? seedForBrief(k, r) : null, file });
  }
  return list;
}

async function main() {
  const dry = process.argv.includes("--dry");
  if (dry) {
    for (let r = 1; r <= 3; r++) console.log("rep", r, BRIEFS.map((b) => `${b}:${seedForBrief(b, r)}`).join("  "));
    return;
  }
  const contents = await loadContents();
  const jobs = [];
  for (const k of BRIEFS) for (let r = 1; r <= 3; r++) {
    jobs.push(() => callOne("base", k, r, contents));
    jobs.push(() => callOne("H", k, r, contents, { creative_seed: { world: seedForBrief(k, r), how_to_use: SEED_NOTE } }));
  }
  let next = 0, failed = 0;
  const pool = Promise.all(Array.from({ length: 3 }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      try { await job(); } catch (e) { failed++; console.error("job failed:", e?.message ?? e); }
    }
  }));
  const chain = runChain(contents).catch((e) => { failed++; console.error("J chain failed:", e?.message ?? e); });
  await Promise.all([pool, chain]);
  console.log(`runs done, failed: ${failed}`);
  failed += await judgeAll(directions3b(), path.join(OUT3B, "judge"), contents);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
