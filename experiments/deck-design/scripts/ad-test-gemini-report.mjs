/**
 * הניתוח של הניסוי ב-Gemini (out/ad-test-gemini/PLAN.md). בלי קריאות למודל. אותם מדדים של הניסויים הקודמים
 * (variantMetrics, ‏cafeSummary), אותו כלל גיוון, ותקינות הפלט של Gemini (JSON, ובשקופיות — פגמים אוטומטיים).
 * הפלט: out/ad-test-gemini/summary.json, טבלה בהדפסה, ודף לצפייה בגיליונות (visual/index.html).
 */
import fs from "node:fs";
import path from "node:path";
import { cafeSummary, describeDirection, variantMetrics } from "../src/directions.mjs";
import { MOTIFS, WORLDS } from "./ad-test-2-judge.mjs";
import { DECKS3 } from "./ad-test-3.mjs";
import { MODELS, OUTG, directionsG } from "./ad-test-gemini.mjs";

const VARIANTS = ["gpt", ...MODELS];
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

const all = directionsG().map((x) => {
  const jf = path.join(OUTG, "judge", `${x.code}.json`);
  const jr = fs.existsSync(jf) ? readJson(jf) : null;
  return { ...x, ...describeDirection(readJson(x.file)), judge: jr ? { world: WORLDS.includes(jr.world) ? jr.world : "invalid", motif: MOTIFS.includes(jr.motif) ? jr.motif : "invalid", fit: num(jr.fit), quality: num(jr.quality) } : null };
});
const calls = fs.existsSync(path.join(OUTG, "calls.jsonl")) ? fs.readFileSync(path.join(OUTG, "calls.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const visCalls = fs.existsSync(path.join(OUTG, "visual", "calls.jsonl")) ? fs.readFileSync(path.join(OUTG, "visual", "calls.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];

const summary = {};
for (const v of VARIANTS) {
  const xs = all.filter((x) => x.variant === v && DECKS3.includes(x.deck));
  const cafes = all.filter((x) => x.variant === v && x.deck === "cafe").map(cafeSummary);
  const m = variantMetrics(xs);
  const mc = calls.filter((c) => c.request_model === v);
  const vc = visCalls.filter((c) => c.request_model === v);
  // השקופיות של הבדיקה החזותית: כמה רונדרו, וכמה פגמים אוטומטיים
  const visual = DECKS3.map((k) => { const f = path.join(OUTG, "visual", v, k, "report.json"); return fs.existsSync(f) ? readJson(f) : null; }).filter(Boolean);
  const visDefects = visual.flatMap((r) => r.slides.flatMap((s) => [...s.measured, ...s.pipeline].map((d) => `${r.arm}/s${s.order}: ${d.check}${d.el ? `(${d.el})` : ""}`)));
  summary[v] = {
    ...m, cafes,
    rule: { diverse: m.warmPaper <= 3 && m.worlds >= 4, brand: cafes.length > 0 && cafes.every((c) => c.bgFromBrand <= 5 && c.textFromBrand <= 5 && c.accentFromBrand <= 5) },
    calls: v === "gpt" ? null : { n: mc.length, ok: mc.filter((c) => c.ok).length, usd: mc.reduce((s, c) => s + (c.cost_usd || 0), 0), avgThinking: mc.length ? mc.reduce((s, c) => s + (c.reasoning_tokens || 0), 0) / mc.length : null, avgMs: mc.length ? mc.reduce((s, c) => s + c.ms, 0) / mc.length : null },
    visual: { decks: visual.length, slides: visual.reduce((n, r) => n + r.slides.length, 0), defects: visDefects, calls: vc.length, ok: vc.filter((c) => c.ok).length, usd: vc.reduce((s, c) => s + (c.cost_usd || 0), 0) },
  };
}
fs.writeFileSync(path.join(OUTG, "summary.json"), JSON.stringify({ summary, directions: all.map(({ L, file, ...x }) => x) }, null, 2) + "\n");

const f1 = (x) => (x == null ? "—" : x.toFixed(1));
console.log("| מודל | נייר חמים | חלודה | כהה | ΔE רקעים | גווני הדגשה | גופני תצוגה | צמדים | עולמות | עולם נייר | מוטיבים | בית קפה (מרחק מקסימלי) | גיוון | JSON תקין | עלות ‏AD | חשיבה ממוצעת | זמן ממוצע |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const v of VARIANTS) {
  const s = summary[v], c = s.calls;
  const cafeMax = s.cafes.length ? Math.max(...s.cafes.flatMap((x) => [x.bgFromBrand, x.textFromBrand, x.accentFromBrand])) : null;
  console.log(`| ${v} | ${s.warmPaper}/${s.n} | ${s.rust}/${s.n} | ${s.dark}/${s.n} | ${f1(s.bgDistance)} | ${s.accentHues} | ${s.displayFonts} | ${s.fontPairs} | ${s.worlds} | ${s.paperWorld}/${s.judged} | ${s.motifs} | ${f1(cafeMax)} | ${s.rule.diverse ? "כן" : "לא"} | ${c ? `${c.ok}/${c.n}` : "—"} | ${c ? `$${c.usd.toFixed(3)}` : "—"} | ${c ? Math.round(c.avgThinking) : "—"} | ${c ? `${(c.avgMs / 1000).toFixed(0)} שנ'` : "—"} |`);
}
for (const v of MODELS) console.log(`visual ${v}: decks ${summary[v].visual.decks}, slides ${summary[v].visual.slides}, defects ${summary[v].visual.defects.length} [${summary[v].visual.defects.join(", ")}], calls ${summary[v].visual.ok}/${summary[v].visual.calls}, $${summary[v].visual.usd.toFixed(3)}`);
for (const v of VARIANTS) console.log(`${v}:`, all.filter((x) => x.variant === v).map((x) => `${x.deck}-r${x.rep} ${x.pal.bg}/${x.pal.accent} ${x.fonts.display}/${x.fonts.text} ${x.judge?.world ?? "?"} «${x.name}»`).join("\n    "));
