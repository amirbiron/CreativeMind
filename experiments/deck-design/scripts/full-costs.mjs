/**
 * עלות וזמן של שלב 2, לפי מצגת וסוג קריאה (בריף 4.5), מתוך out/full/calls.jsonl. כל קריאה נספרת.
 * "נכנסה לתוצאה" = Architect (כולל ניסיון חוזר), כיוון אמנותי, תמונות, עיצוב v0, והביקורת/התיקון האחרונים לכל מצגת ושלב.
 * ביקורות ותיקונים קודמים שייכים לריצה שנפסלה (out/full/_discarded/*\/NOTE.md).
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "full");
const calls = fs.readFileSync(path.join(OUT, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const repeatable = (p) => /^(critique-v\d|fix-\d)$/.test(p);
// תחילת הריצה התקפה, לכל מצגת בנפרד: הביקורת האחרונה של v0 שלה. ביקורת/תיקון של אותה מצגת לפני הזמן הזה שייכים לריצה
// שנפסלה — גם אם לא חזרו בריצה התקפה (למשל תיקון שני שלא היה בה צורך). לכל מצגת זמן משלה, כי ריצה 2 נפסלה רק במצגת המשקיעים
const lastV0 = {};
for (const c of calls) if (c.ok && c.phase === "critique-v0") lastV0[c.arm] = c.ts;
const status = calls.map((c) => (!c.ok ? "failed" : repeatable(c.phase) && c.ts < (lastV0[c.arm] ?? "") ? "discarded" : "kept"));
const kind = (c) => (c.role === "architect" ? "Architect" : c.role === "art-director" ? "Art Director" : c.role === "image" ? "תמונות" : c.phase === "design" ? "עיצוב" : c.role === "visual-critic" ? "ביקורת" : "תיקון");
const sum = (xs, k) => xs.reduce((s, x) => s + (x[k] ?? 0), 0);

const decks = ["investor", "cafe", "training"];
const kinds = ["Architect", "Art Director", "תמונות", "עיצוב", "ביקורת", "תיקון"];
const table = {};
for (const d of decks) {
  table[d] = {};
  for (const k of kinds) {
    const xs = calls.filter((c, i) => c.arm === d && status[i] === "kept" && kind(c) === k);
    table[d][k] = { n: xs.length, usd: sum(xs, "cost_usd"), ms: sum(xs, "ms") };
  }
  table[d].total = { usd: kinds.reduce((s, k) => s + table[d][k].usd, 0), ms: kinds.reduce((s, k) => s + table[d][k].ms, 0) };
}
const discarded = calls.filter((c, i) => status[i] === "discarded");
const failed = calls.filter((c, i) => status[i] === "failed");
const out = { table, discarded: { n: discarded.length, usd: sum(discarded, "cost_usd") }, failed: { n: failed.length }, all: { n: calls.length, usd: sum(calls, "cost_usd") } };
fs.writeFileSync(path.join(OUT, "costs.json"), JSON.stringify(out, null, 2) + "\n");

const usd = (v) => `$${v.toFixed(3)}`;
const lines = [`| סוג קריאה | ${decks.join(" | ")} |`, `|---|${decks.map(() => "---").join("|")}|`];
for (const k of kinds) lines.push(`| ${k} | ${decks.map((d) => (table[d][k].n ? `${usd(table[d][k].usd)} (${table[d][k].n})` : "—")).join(" | ")} |`);
lines.push(`| **סך הכול** | ${decks.map((d) => `**${usd(table[d].total.usd)}** · ${(table[d].total.ms / 1000).toFixed(0)} שנ'`).join(" | ")} |`);
fs.writeFileSync(path.join(OUT, "costs.md"), lines.join("\n") + `\n\nריצה שנפסלה: ${discarded.length} קריאות, ${usd(out.discarded.usd)}. כל השלב: ${calls.length} קריאות, ${usd(out.all.usd)}.\n`);
console.log(fs.readFileSync(path.join(OUT, "costs.md"), "utf8"));
