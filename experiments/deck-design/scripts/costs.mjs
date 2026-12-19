/**
 * עלות וזמן לפי סוג קריאה (בריף 3.5), מתוך calls.jsonl. כל קריאה נספרת — גם של ריצות שנפסלו וגם כאלה שנכשלו (429).
 * "נכנסה לתוצאה" = כיוון אמנותי, תמונה, עיצוב v0, והביקורת והתיקון האחרונים של כל זרוע (ריצה 3). ביקורות ותיקונים קודמים
 * שייכים לריצות 1–2 שנפסלו (out/spike/_discarded/*\/NOTE.md).
 * בסיס להשוואה: יצירת מצגת היום (רק תוכן, בלי עיצוב) — מתוך evals/runs/2026-12-09-stage7-presentation/results.json.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "spike");
const calls = fs.readFileSync(path.join(OUT, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

// הביקורת/התיקון האחרונים לכל (זרוע, שלב) שהצליחו — הם שנכנסו לתוצאה
const lastOk = new Map();
calls.forEach((c, i) => { if (c.ok && ["critique", "fix"].includes(c.phase)) lastOk.set(`${c.arm}:${c.phase}`, i); });
const status = calls.map((c, i) => {
  if (!c.ok) return "failed";
  if (["direction", "asset", "design"].includes(c.phase)) return "kept";
  if (["critique", "fix"].includes(c.phase)) return lastOk.get(`${c.arm}:${c.phase}`) === i ? "kept" : "discarded";
  return "kept"; // verify
});

const sum = (xs, k) => xs.reduce((s, x) => s + (x[k] ?? 0), 0);
const group = (pred) => calls.filter((c, i) => pred(c, status[i]));
const row = (label, xs) => `| ${label} | ${xs.length} | ${sum(xs, "prompt_tokens").toLocaleString("en")} | ${sum(xs, "completion_tokens").toLocaleString("en")} | $${sum(xs, "cost_usd").toFixed(3)} | ${(sum(xs, "ms") / 1000).toFixed(0)} |`;

const lines = [
  "| סוג קריאה | קריאות | טוקני קלט | טוקני פלט | עלות | זמן (שניות) |",
  "|---|---|---|---|---|---|",
  row("כיוון אמנותי (פעם אחת לכל הזרועות)", group((c, s) => c.phase === "direction" && s === "kept")),
  row("תמונה (פעם אחת לכל הזרועות)", group((c, s) => c.phase === "asset" && s === "kept")),
];
for (const arm of ["A", "B", "C"]) {
  lines.push(row(`${arm} · עיצוב`, group((c, s) => c.arm === arm && c.phase === "design" && s === "kept")));
  lines.push(row(`${arm} · ביקורת`, group((c, s) => c.arm === arm && c.phase === "critique" && s === "kept")));
  lines.push(row(`${arm} · תיקון`, group((c, s) => c.arm === arm && c.phase === "fix" && s === "kept")));
}
lines.push(row("ריצות שנפסלו (ביקורות ותיקונים של ריצות 1–2)", group((c, s) => s === "discarded")));
lines.push(row("נכשלו (429, אין קרדיט) — ביקורת אימות של v1", group((c, s) => s === "failed")));
lines.push(row("**סך הכול**", calls));

const perArm = Object.fromEntries(["A", "B", "C"].map((arm) => {
  const shared = sum(group((c, s) => ["direction", "asset"].includes(c.phase) && s === "kept"), "cost_usd");
  const own = sum(group((c, s) => c.arm === arm && s === "kept" && ["design", "critique", "fix"].includes(c.phase)), "cost_usd");
  const ms = sum(group((c, s) => c.arm === arm && s === "kept" && ["design", "critique", "fix"].includes(c.phase)), "ms");
  return [arm, { shared, own, total: shared + own, ms }];
}));

// בסיס: יצירת מצגת היום
let baseline = null;
const evalFile = path.resolve(ROOT, "..", "..", "evals", "runs", "2026-12-09-stage7-presentation", "results.json");
if (fs.existsSync(evalFile)) {
  const r = JSON.parse(fs.readFileSync(evalFile, "utf8"));
  const P = { input: 2, cached: 0.1, cw: 2.5, output: 10 };
  const costs = r.cases.map((c) => c.response?.usage).filter(Boolean).map((u) => {
    const cached = u.cached_tokens ?? 0, cw = u.cache_write_tokens ?? 0;
    return ((u.prompt_tokens - cached - cw) * P.input + cached * P.cached + cw * P.cw + u.completion_tokens * P.output) / 1e6;
  });
  baseline = { n: costs.length, min: Math.min(...costs), max: Math.max(...costs), avg: costs.reduce((a, b) => a + b, 0) / costs.length };
}

const out = { table: lines.join("\n"), perArm, baseline, statusCounts: status.reduce((m, s) => ((m[s] = (m[s] ?? 0) + 1), m), {}) };
fs.writeFileSync(path.join(OUT, "costs.json"), JSON.stringify(out, null, 2) + "\n");
console.log(out.table);
console.log(JSON.stringify({ perArm, baseline, statusCounts: out.statusCounts }, null, 2));
