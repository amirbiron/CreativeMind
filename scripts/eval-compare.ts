/*
 * השוואה זוגית עיוורת בין ריצות של ערכת הבדיקות (lib/evals/compare.ts). שני שלבים, בתיקייה של השוואה אחת
 * (evals/comparisons/<שם>/), שיש בה config.json עם הסבבים — לכל סבב ריצה A (הבסיס), ריצה B (הנבדקת) והערכות:
 *
 *   npm run eval:compare -- build <תיקייה>
 *     בונה את הזוגות בסדר אקראי וכותב:
 *       page.html   — הדף שאמיר מצביע בו (מתפרסם כ-artifact פרטי). בלי שום סימן לאיזו ריצה כל תשובה שייכת.
 *       key.json    — המפתח: לכל זוג, מאיזו ריצה תשובה א'. **לא לפתוח לפני ההצבעה.**
 *       pairs.json  — מה נכנס לכל סבב ומה לא, ולמה (בלי התשובות ובלי המפתח).
 *     מסרב אם key.json כבר קיים: ערבוב חדש היה פוסל הצבעות שכבר נאספו.
 *
 *   npm run eval:compare -- tally <תיקייה>
 *     קורא את key.json ואת votes.json (ההצבעות, כפי ש-Claude ייצא אותן מה-db של הדף: { "<pairId>": { choice, reason } })
 *     וכותב results.json ו-results.md: לכל סבב, כמה פעמים ניצחה ריצה B, כמה A, כמה תיקו, ו-win rate של B (ניצחונות
 *     ועוד חצי תיקו, חלקי הזוגות שהוצבעו — 11.5 בספריית הפרומפטים; היעד שם: 60% ומעלה, בלי כשל חוסם).
 *
 * קוד יציאה: 0 הצליח, 2 שגיאת שימוש (תיקייה, קובץ חסר, מפתח קיים, הצבעה שלא במפתח).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { SUITES } from "../lib/evals/fixtures.ts";
import { buildRound, tally, type CompareConfig, type KeyEntry, type RoundTally, type Vote } from "../lib/evals/compare.ts";
import { renderComparePage } from "../lib/evals/compare-page.ts";
import type { RunResult } from "../lib/evals/report.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const resolve = (p: string) => (isAbsolute(p) ? p : join(ROOT, p));

function usageError(message: string): never {
  console.error(`לא רץ: ${message}`);
  process.exit(2);
}

function readJson<T>(path: string, what: string): T {
  if (!existsSync(path)) usageError(`חסר ${what}: ${relative(ROOT, path)}`);
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (err) {
    usageError(`${relative(ROOT, path)} אינו JSON תקין: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function readConfig(dir: string): CompareConfig {
  const config = readJson<CompareConfig>(join(dir, "config.json"), "config.json");
  if (typeof config.title !== "string" || !config.title.trim() || !Array.isArray(config.rounds) || !config.rounds.length) {
    usageError("config.json: צריך title ורשימת rounds לא ריקה");
  }
  const ids = new Set<string>();
  for (const r of config.rounds) {
    if (typeof r.id !== "string" || !/^[a-z0-9-]{1,20}$/.test(r.id) || ids.has(r.id)) usageError(`config.json: מזהה סבב לא תקין או כפול: ${String(r.id)}`);
    ids.add(r.id);
    if (typeof r.label !== "string" || typeof r.a !== "string" || typeof r.b !== "string") usageError(`config.json: לסבב ${r.id} חסרים label, a או b`);
    if (!Array.isArray(r.suites) || !r.suites.length || !r.suites.every((s) => (SUITES as readonly string[]).includes(s))) usageError(`config.json: suites לא תקינות בסבב ${r.id}`);
  }
  return config;
}

function build(dir: string) {
  if (existsSync(join(dir, "key.json"))) usageError(`${relative(ROOT, join(dir, "key.json"))} כבר קיים — בנייה חדשה הייתה מערבבת מחדש ופוסלת הצבעות שנאספו`);
  const config = readConfig(dir);
  const require = createRequire(import.meta.url);
  const domPurify = readFileSync(require.resolve("dompurify/dist/purify.min.js"), "utf8");
  const key: Record<string, KeyEntry> = {};
  const summary = [];
  const rounds = [];
  for (const round of config.rounds) {
    const runA = readJson<RunResult>(join(resolve(round.a), "results.json"), `התוצאות של ${round.a}`);
    const runB = readJson<RunResult>(join(resolve(round.b), "results.json"), `התוצאות של ${round.b}`);
    const built = buildRound(round, runA, runB);
    Object.assign(key, built.key);
    rounds.push({ id: round.id, label: round.label, pairs: built.pairs });
    summary.push({ id: round.id, label: round.label, a: round.a, b: round.b, pairs: built.pairs.map((p) => p.caseId), skipped: built.skipped });
    console.log(`${round.id}: ${built.pairs.length} זוגות; לא נכנסו ${built.skipped.length}`);
  }
  writeFileSync(join(dir, "page.html"), renderComparePage({ title: config.title, rounds, domPurify }));
  writeFileSync(join(dir, "key.json"), JSON.stringify(key, null, 2) + "\n");
  writeFileSync(join(dir, "pairs.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log(`נכתבו page.html, key.json ו-pairs.json ב-${relative(ROOT, dir)}`);
}

const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

function renderResults(config: CompareConfig, tallies: RoundTally[]): string {
  const out = [`# תוצאות ההשוואה העיוורת: ${config.title}`, ""];
  out.push("לכל סבב: ריצה A מול ריצה B. ‏win rate של B = (ניצחונות של B ועוד חצי מהתיקו) חלקי הזוגות שהוצבעו (11.5 בספריית הפרומפטים). היעד שם: 60% ומעלה, בלי כשל חוסם — ועם מדגם של עשרות זוגות גם 60% יכול להיות מקרי, ולכן מחליטים לפי מגמה ולא לפי סבב אחד.", "");
  for (const t of tallies) {
    const r = config.rounds.find((x) => x.id === t.round)!;
    out.push(`## ${r.label}`, "", `- **A:** \`${r.a}\``, `- **B:** \`${r.b}\``, "");
    out.push("| | זוגות | הוצבעו | B ניצחה | A ניצחה | תיקו | win rate של B |", "|---|---|---|---|---|---|---|");
    out.push(`| הכול | ${t.pairs} | ${t.voted} | ${t.b} | ${t.a} | ${t.ties} | ${pct(t.winRateB)} |`);
    for (const [suite, s] of Object.entries(t.bySuite)) {
      out.push(`| ${suite} | | ${s.voted} | ${s.b} | ${s.a} | ${s.ties} | ${pct(s.voted ? (s.b + s.ties / 2) / s.voted : null)} |`);
    }
    if (t.reasons.length) {
      out.push("", "**הנימוקים:**", "");
      for (const x of t.reasons) out.push(`- ${x.caseId} (${x.winner === "tie" ? "תיקו" : `ניצחה ${x.winner.toUpperCase()}`}): ${x.reason.replace(/\n+/g, " ")}`);
    }
    out.push("");
  }
  return out.join("\n");
}

function runTally(dir: string) {
  const config = readConfig(dir);
  const key = readJson<Record<string, KeyEntry>>(join(dir, "key.json"), "key.json");
  const votes = readJson<Record<string, Vote>>(join(dir, "votes.json"), "votes.json");
  let tallies: RoundTally[];
  try {
    tallies = tally(key, votes);
  } catch (err) {
    usageError(err instanceof Error ? err.message : String(err));
  }
  writeFileSync(join(dir, "results.json"), JSON.stringify(tallies, null, 2) + "\n");
  writeFileSync(join(dir, "results.md"), renderResults(config, tallies));
  for (const t of tallies) console.log(`${t.round}: הוצבעו ${t.voted}/${t.pairs}; B ${t.b}, A ${t.a}, תיקו ${t.ties}; win rate של B: ${pct(t.winRateB)}`);
}

const [command, dirArg] = process.argv.slice(2);
if ((command !== "build" && command !== "tally") || !dirArg) usageError("שימוש: npm run eval:compare -- build|tally <תיקיית השוואה>");
const dir = resolve(dirArg);
if (command === "build") build(dir);
else runTally(dir);
