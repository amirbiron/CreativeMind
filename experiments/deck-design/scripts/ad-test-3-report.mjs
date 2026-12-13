/**
 * הניתוח של הניסוי השלישי בכרטיס ה-Art Director (out/ad-test-3/PLAN.md). בלי קריאות למודל.
 * אותם מדדים של הניסוי השני (variantMetrics, ‏cafeSummary ב-src/directions.mjs), ועוד: השפעת ה-Seed ב-H וב-I, והכלל להכרעה
 * שנקבע מראש — גיוון (נייר חמים ≤ 3/9 וגם ≥ 4 עולמות), מותג (כל ריצות בית הקפה ΔE ≤ 5), ניגודיות (כל הכיוונים ≥ 4.5).
 * הפלט: out/ad-test-3/summary.json, וטבלה בהדפסה.
 */
import fs from "node:fs";
import path from "node:path";
import { cafeSummary, describeDirection, variantMetrics } from "../src/directions.mjs";
import { MOTIFS, WORLDS } from "./ad-test-2-judge.mjs";
import { DECKS3, OUT3, directions3 } from "./ad-test-3.mjs";

const VARIANTS = ["base", "H", "I", "J"];
const VARIANT_HE = { base: "בקרה", H: "H: ‏E + F", I: "I: ‏Seed V2", J: "J: היסטוריה" };
// ההתאמה בין Seed לעולם, כפי שנקבעה ב-PLAN.md לפני ההרצה
const SEED_WORLDS = { "Cinematic Contrast": ["cinematic-light"], "Organic Minimalism": ["nature-organic"], "Expressive Geometry": ["geometric-abstract", "modernist-graphic"] };
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

const all = directions3().map((x) => {
  const jf = path.join(OUT3, "judge", `${x.code}.json`);
  const jr = fs.existsSync(jf) ? readJson(jf) : null;
  const judge = jr ? { world: WORLDS.includes(jr.world) ? jr.world : "invalid", label: typeof jr.world_label_en === "string" ? jr.world_label_en : "", motif: MOTIFS.includes(jr.motif) ? jr.motif : "invalid", fit: num(jr.fit), quality: num(jr.quality) } : null;
  return { ...x, ...describeDirection(readJson(x.file)), judge };
});

const summary = {};
for (const v of VARIANTS) {
  const xs = all.filter((x) => x.variant === v && DECKS3.includes(x.deck));
  const cafes = all.filter((x) => x.variant === v && x.deck === "cafe").map(cafeSummary);
  const seedHits = v === "H" || v === "I" ? xs.filter((x) => x.judge && SEED_WORLDS[x.seed]?.includes(x.judge.world)).length : null;
  const m = variantMetrics(xs, v === "H" || v === "I" ? xs.map((x) => `${x.deck}-r${x.rep}: ${x.seed} → ${x.judge?.world ?? "?"}`) : undefined);
  const lowContrastAll = all.filter((x) => x.variant === v && x.contrast != null && x.contrast < 4.5).length;
  const diverse = m.warmPaper <= 3 && m.worlds >= 4;
  const brand = cafes.length > 0 && cafes.every((c) => c.bgFromBrand <= 5 && c.textFromBrand <= 5 && c.accentFromBrand <= 5);
  summary[v] = { ...m, seedHits, cafes, lowContrastAll, rule: { diverse, brand, contrast: lowContrastAll === 0, passes: v !== "base" && diverse && brand && lowContrastAll === 0 } };
}
// החלופה המובילה: מבין העוברות — הכי הרבה עולמות; בשוויון — המרחק הגדול יותר בין הרקעים
const passing = ["H", "I", "J"].filter((v) => summary[v].rule.passes).sort((a, b) => summary[b].worlds - summary[a].worlds || summary[b].bgDistance - summary[a].bgDistance);
const leading = passing[0] ?? null;
// J: המצגת הראשונה בשרשרת (בלי היסטוריה) — המגבלה האמיתית של J
const jFirst = all.find((x) => x.variant === "J" && x.deck === DECKS3[0] && x.rep === 1);

fs.writeFileSync(path.join(OUT3, "summary.json"), JSON.stringify({ summary, leading, passing, jFirst: jFirst ? { warmPaper: jFirst.warmPaper, world: jFirst.judge?.world, bg: jFirst.pal.bg, accent: jFirst.pal.accent } : null, directions: all.map(({ L, file, ...x }) => x) }, null, 2) + "\n");

const f1 = (x) => (x == null ? "—" : x.toFixed(1));
console.log("| חלופה | נייר חמים | חלודה | כהה | ΔE רקעים | ΔE הדגשות | גווני הדגשה | גופני תצוגה | צמדים | עולמות | עולם נייר | מוטיבים | Seed השפיע | בית קפה (מרחק מקסימלי מהמותג) | ניגודיות נמוכה | גיוון | מותג | עובר |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const v of VARIANTS) {
  const s = summary[v];
  const cafeMax = s.cafes.length ? Math.max(...s.cafes.flatMap((c) => [c.bgFromBrand, c.textFromBrand, c.accentFromBrand])) : null;
  console.log(`| ${VARIANT_HE[v]} | ${s.warmPaper}/${s.n} | ${s.rust}/${s.n} | ${s.dark}/${s.n} | ${f1(s.bgDistance)} | ${f1(s.accentDistance)} | ${s.accentHues} | ${s.displayFonts} | ${s.fontPairs} | ${s.worlds} | ${s.paperWorld}/${s.judged} | ${s.motifs} | ${s.seedHits == null ? "—" : `${s.seedHits}/${s.n}`} | ${f1(cafeMax)} (${s.cafes.length}) | ${s.lowContrastAll} | ${s.rule.diverse ? "כן" : "לא"} | ${s.rule.brand ? "כן" : "לא"} | ${s.rule.passes ? "כן" : "לא"} |`);
}
console.log("\nleading:", leading, "| passing:", passing.join(", ") || "none");
for (const v of ["H", "I"]) console.log(`${v} seeds:`, summary[v].seeds.join(" · "));
console.log("worlds:", VARIANTS.map((v) => `${v}: ${summary[v].worldList.join(",")}`).join("\n        "));
console.log("J first deck (no history):", JSON.stringify(jFirst ? { warmPaper: jFirst.warmPaper, world: jFirst.judge?.world, bg: jFirst.pal.bg } : null));

// ---------- שלב ב: שני הבריפים החדשים (scripts/ad-test-3b.mjs) ----------
const { OUT3B, BRIEFS, directions3b } = await import("./ad-test-3b.mjs");
if (fs.existsSync(path.join(OUT3B, "judge"))) {
  const nb = directions3b().map((x) => {
    const jf = path.join(OUT3B, "judge", `${x.code}.json`);
    const jr = fs.existsSync(jf) ? readJson(jf) : null;
    return { ...x, ...describeDirection(readJson(x.file)), judge: jr ? { world: WORLDS.includes(jr.world) ? jr.world : "invalid", motif: MOTIFS.includes(jr.motif) ? jr.motif : "invalid", fit: num(jr.fit), quality: num(jr.quality) } : null };
  });
  const nbSummary = {};
  for (const v of ["base", "H", "J"]) {
    const xs = nb.filter((x) => x.variant === v && BRIEFS.includes(x.deck));
    nbSummary[v] = { ...variantMetrics(xs, v === "H" ? xs.map((x) => `${x.deck}-r${x.rep}: ${x.seed} → ${x.judge?.world ?? "?"}`) : undefined), seedHits: v === "H" ? xs.filter((x) => x.judge && SEED_WORLDS[x.seed]?.includes(x.judge.world)).length : null };
  }
  const s3 = readJson(path.join(OUT3, "summary.json"));
  fs.writeFileSync(path.join(OUT3, "summary.json"), JSON.stringify({ ...s3, newBriefs: { summary: nbSummary, directions: nb.map(({ L, file, ...x }) => x) } }, null, 2) + "\n");
  console.log("\nNEW BRIEFS (6 per variant: 2 briefs × 3 reps)");
  console.log("| חלופה | נייר חמים | חלודה | כהה | ΔE רקעים (בין שני הבריפים באותה חזרה) | גווני הדגשה | גופני תצוגה | צמדים | עולמות | עולם נייר | מוטיבים | Seed השפיע | ניגודיות נמוכה |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const v of ["base", "H", "J"]) {
    const s = nbSummary[v];
    console.log(`| ${VARIANT_HE[v]} | ${s.warmPaper}/${s.n} | ${s.rust}/${s.n} | ${s.dark}/${s.n} | ${f1(s.bgDistance)} | ${s.accentHues} | ${s.displayFonts} | ${s.fontPairs} | ${s.worlds} | ${s.paperWorld}/${s.judged} | ${s.motifs} | ${s.seedHits == null ? "—" : `${s.seedHits}/${s.n}`} | ${s.lowContrast} |`);
  }
  for (const v of ["base", "H", "J"]) console.log(`${v}:`, nb.filter((x) => x.variant === v).map((x) => `${x.deck}-r${x.rep}${x.seed ? `[${x.seed.split(" ")[0]}]` : ""} ${x.pal.bg}/${x.pal.accent} ${x.fonts.display} ${x.judge?.world ?? "?"} «${x.name}»`).join("\n    "));
}
