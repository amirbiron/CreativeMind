/**
 * ריצת ה-Spike (בריף 3.2): כיוון אמנותי אחד ← תמונה אחת ← לכל זרוע: עיצוב ← רינדור ← בדיקות ← צילום v0 ← Critic ← תיקון
 * אחד ← צילום v1 ← Critic לאימות ← ייצוא PowerPoint.
 *
 * כל שלב נשמר לדיסק, וריצה חוזרת ממשיכה מהשלב שלא הסתיים — בלי לקרוא שוב למודל על מה שכבר נשמר.
 * שימוש: node scripts/spike.mjs [A] [B] [C]   (ברירת מחדל: שלושתן)
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "../src/pw.mjs";
import { DeckFile } from "../src/content.mjs";
import { fontListForModel } from "../src/fonts.mjs";
import { callImage, callJson } from "../src/llm.mjs";
import { defectsFromReport } from "../src/measure.mjs";
import { expectedStrings, fileSha, prepareDeck } from "../src/pipeline.mjs";
import { analyzePptx, exportPptx, renderWithLibreOffice } from "../src/pptx.mjs";
import { systemFor, writeGeneratedCards } from "../src/prompts.mjs";
import { renderPath1 } from "../src/render.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "spike");
const ARMS = process.argv.slice(2).filter((a) => ["A", "B", "C"].includes(a));
// --no-verify: לא לנסות את ביקורת האימות של v1 (למשל כשאין קרדיט ב-API); כל השאר רץ ונשמר
const NO_VERIFY = process.argv.includes("--no-verify");
const arms = ARMS.length ? ARMS : ["A", "B", "C"];
fs.mkdirSync(OUT, { recursive: true });

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const writeJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 2) + "\n"); };
const py = (...args) => execFileSync("python3", [path.join(ROOT, "scripts", "images.py"), ...args], { encoding: "utf8" }).trim();
const rel = (p) => path.relative(OUT, p);

const content = DeckFile.parse(readJson(path.join(ROOT, "content", "deck.json")));
writeGeneratedCards();

// התוכן כפי שהוא נשלח למודלים: בלי סימון ה"מדומה" (שהוא מטא-דאטה של הניסוי; הסימון שמוצג בשקופיות נמצא בשדות המקור והשם עצמם)
const deckForModel = {
  deck_title: content.deck_title, audience: content.audience, governing_thought: content.governing_thought,
  arc: content.arc, live: content.live, assumptions: content.assumptions,
  slides: content.slides.map((s) => ({ id: s.id, title: s.title, blocks: s.blocks, notes: s.notes, visual_brief: s.visual_brief })),
};

// ---------- 1. כיוון אמנותי (פעם אחת לכל הזרועות) ----------
async function direction() {
  const file = path.join(OUT, "direction.json");
  if (fs.existsSync(file)) return readJson(file);
  const input = {
    project_brief: { deck_title: content.deck_title, audience: content.audience, live: content.live, brand_constraints: "none" },
    governing_thought: content.governing_thought,
    slides: content.slides.map((s, i) => ({ order: i + 1, title: s.title, visual_brief: s.visual_brief })),
    allowed_fonts: fontListForModel(),
    canvas: "1920x1080",
  };
  const { json } = await callJson({
    outDir: OUT, meta: { role: "art-director", arm: "all", phase: "direction" }, answerTokens: 4000,
    messages: [{ role: "system", content: systemFor("art-director") }, { role: "user", content: JSON.stringify(input) }],
  });
  writeJson(file, json);
  return json;
}

// ---------- 2. נכסים: תמונה אחת לשקופית 3 ----------
async function assets(dir) {
  const file = path.join(OUT, "assets", "assets.json");
  const slide = content.slides.find((s) => s.visual_brief.image !== "none");
  const slot = "s3_photo";
  let meta;
  if (fs.existsSync(file)) meta = readJson(file);
  else {
    const img = slide.visual_brief.image;
    const avoid = Array.isArray(dir.imagery?.avoid) ? dir.imagery.avoid.join(", ") : "";
    const prompt = `${dir.imagery?.prompt_prefix_en ?? ""} ${img.subject}. Mood: ${img.mood}.${avoid ? ` Avoid: ${avoid}.` : ""} No text, letters or logos anywhere in the image.`.trim();
    const { png } = await callImage({ outDir: OUT, meta: { role: "image", arm: "all", phase: "asset", slot }, prompt, size: "1536x1024" });
    fs.mkdirSync(path.join(OUT, "assets"), { recursive: true });
    fs.writeFileSync(path.join(OUT, "assets", `${slot}.png`), png);
    py("jpg", path.join(OUT, "assets", `${slot}.png`), path.join(OUT, "assets", `${slot}.jpg`));
    meta = { [slot]: { file: `assets/${slot}.jpg`, original: `assets/${slot}.png`, slide_id: slide.id, width: 1536, height: 1024, prompt, subject_he: img.subject, mood_he: img.mood } };
    writeJson(file, meta);
  }
  const loaded = {};
  for (const [k, v] of Object.entries(meta)) {
    const buf = fs.readFileSync(path.join(OUT, v.file));
    loaded[k] = { dataUrl: `data:image/jpeg;base64,${buf.toString("base64")}`, sha256: fileSha(buf) };
  }
  const forModel = Object.entries(meta).map(([k, v]) => ({ slot: k, slide_id: v.slide_id, width: v.width, height: v.height, subject_he: v.subject_he, mood_he: v.mood_he }));
  return { loaded, forModel };
}

// ---------- 3. עיצוב ----------
function normalizeDesign(arm, json) {
  const slides = Array.isArray(json?.slides) ? json.slides.filter((s) => s && typeof s === "object" && typeof s.id === "string") : [];
  return arm === "B" ? { slides } : { css: typeof json?.css === "string" ? json.css : "", slides };
}

async function designV0(arm, dir, assetsForModel) {
  const file = path.join(OUT, arm, "design.v0.json");
  if (fs.existsSync(file)) return readJson(file);
  const input = { art_direction: dir, deck: deckForModel, assets: assetsForModel, canvas: { width: 1920, height: 1080 } };
  const { json } = await callJson({
    outDir: OUT, meta: { role: "slide-designer", arm, phase: "design" }, answerTokens: 24000,
    messages: [{ role: "system", content: systemFor("slide-designer", arm) }, { role: "user", content: JSON.stringify(input) }],
  });
  const d = normalizeDesign(arm, json);
  writeJson(file, d);
  return d;
}

// ---------- רינדור + בדיקות ----------
async function renderVersion(browser, arm, version, design, dir, assetsLoaded) {
  const vdir = path.join(OUT, arm, version);
  fs.mkdirSync(vdir, { recursive: true });
  const prep = prepareDeck({ arm, design, content, direction: dir, assets: assetsLoaded });
  const r = await renderPath1(browser, prep.deck, { screenshots: { dir: vdir, prefix: "slide-" } });
  const slides = content.slides.map((s, i) => {
    const sr = r.report.slides.find((x) => x.id === s.id);
    const measured = sr ? defectsFromReport(sr) : [{ check: "not-rendered" }];
    const pipeline = prep.findings[s.id] ?? [];
    return { order: i + 1, id: s.id, png: rel(path.join(vdir, `slide-${i + 1}.png`)), measured, pipeline, defects: measured.length + pipeline.length };
  });
  py("sheet", path.join(vdir, "contact-sheet.png"), ...r.files);
  for (const f of r.files) py("jpg", f, f.replace(/\.png$/, ".jpg"));
  const report = { arm, version, hashes: prep.hashes, blockedRequests: r.blockedRequests, slides, measurement: r.report };
  writeJson(path.join(vdir, "report.json"), report);
  return report;
}

// ---------- 4. Critic ----------
const automated = (s) => [...s.measured, ...s.pipeline].map((d) => ({ check: d.check, element: d.el ?? undefined, detail: d.detail ?? d.msg ?? undefined }));

async function critic(arm, version, report, dir) {
  const file = path.join(OUT, arm, `critic.${version}.json`);
  if (fs.existsSync(file)) return readJson(file);
  const vdir = path.join(OUT, arm, version);
  const meta = {
    art_direction: dir,
    slides: content.slides.map((s, i) => ({ order: i + 1, slide_id: s.id, title: s.title, visual_brief: s.visual_brief, automated_checks: automated(report.slides[i]) })),
  };
  const img = (f) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${fs.readFileSync(f).toString("base64")}`, detail: "high" } });
  const parts = [{ type: "text", text: JSON.stringify(meta) }];
  content.slides.forEach((s, i) => {
    parts.push({ type: "text", text: `Slide ${i + 1} — slide_id ${s.id} (1920×1080 screenshot)` });
    parts.push(img(path.join(vdir, `slide-${i + 1}.jpg`)));
  });
  py("jpg", path.join(vdir, "contact-sheet.png"), path.join(vdir, "contact-sheet.jpg"));
  parts.push({ type: "text", text: "Contact sheet of the whole deck, in reading order right to left: slide 1 top-right, slide 2 top-left, slide 3 bottom-right, slide 4 bottom-left." });
  parts.push(img(path.join(vdir, "contact-sheet.jpg")));
  const { json } = await callJson({
    outDir: OUT, meta: { role: "visual-critic", arm, phase: version === "v0" ? "critique" : "verify" }, answerTokens: 6000,
    messages: [{ role: "system", content: systemFor("visual-critic") }, { role: "user", content: parts }],
  });
  writeJson(file, json);
  return json;
}

/** השקופיות שצריכות תיקון: יש להן blocker או major אצל ה-Critic */
function flaggedSlides(crit) {
  const out = new Map();
  for (const s of Array.isArray(crit?.slides) ? crit.slides : []) {
    const issues = (Array.isArray(s.issues) ? s.issues : []).filter((i) => i && (i.severity === "blocker" || i.severity === "major"));
    if (issues.length && content.slides.some((c) => c.id === s.slide_id)) out.set(s.slide_id, issues);
  }
  return out;
}

// ---------- 5. תיקון אחד ----------
async function fix(arm, v0, report0, crit0, dir, assetsForModel) {
  const file = path.join(OUT, arm, "design.v1.json");
  const logFile = path.join(OUT, arm, "fix-log.json");
  if (fs.existsSync(file)) return readJson(file);
  const flagged = flaggedSlides(crit0);
  if (!flagged.size) {
    writeJson(file, v0);
    writeJson(logFile, { flagged: [], note: "no blocker/major issues — v1 = v0, no fix call" });
    return v0;
  }
  const prev = v0.slides.filter((s) => flagged.has(s.id));
  const input = {
    mode: "fix", art_direction: dir, deck: deckForModel, assets: assetsForModel,
    previous: arm === "B" ? { slides: prev } : { css_locked: v0.css, slides: prev },
    issues: [...flagged].map(([id, issues]) => ({ slide_id: id, critic: issues, automated_checks: automated(report0.slides.find((s) => s.id === id)) })),
  };
  const { json } = await callJson({
    outDir: OUT, meta: { role: "slide-designer", arm, phase: "fix" }, answerTokens: 16000,
    messages: [{ role: "system", content: systemFor("slide-designer", arm) }, { role: "user", content: JSON.stringify(input) }],
  });
  const ret = normalizeDesign(arm, json);
  const log = { flagged: [...flagged.keys()], replaced: [], ignored: [] };
  const v1 = structuredClone(v0);
  for (const s of ret.slides) {
    if (!flagged.has(s.id)) { log.ignored.push({ slide: s.id, why: "not flagged by the critic" }); continue; }
    const i = v1.slides.findIndex((x) => x.id === s.id);
    if (i >= 0) v1.slides[i] = s; else v1.slides.push(s);
    log.replaced.push(s.id);
  }
  for (const id of flagged.keys()) if (!log.replaced.includes(id)) log.ignored.push({ slide: id, why: "flagged but not returned" });
  if (arm !== "B" && typeof json?.css === "string" && json.css.trim() && json.css !== v0.css) log.ignored.push({ shared_css: "changed in fix mode — ignored (locked)" });
  writeJson(logFile, log);
  writeJson(file, v1);
  return v1;
}

/** דגש 2: שקופית שלא תוקנה חייבת לצאת זהה בפיקסלים ב-v0 וב-v1 */
function isolationCheck(arm) {
  const log = readJson(path.join(OUT, arm, "fix-log.json"));
  const res = content.slides.map((s, i) => {
    const touched = (log.replaced ?? []).includes(s.id);
    const cmp = py("same", path.join(OUT, arm, "v0", `slide-${i + 1}.png`), path.join(OUT, arm, "v1", `slide-${i + 1}.png`));
    return { slide: i + 1, id: s.id, fixed: touched, pixels: cmp, ok: touched || cmp === "same" };
  });
  writeJson(path.join(OUT, arm, "isolation.json"), res);
  return res;
}

// ---------- 6. ייצוא ----------
async function exportArm(browser, arm, design, dir, assetsLoaded, report1) {
  const prep = prepareDeck({ arm, design, content, direction: dir, assets: assetsLoaded, notes: true });
  const weights = {};
  for (const s of report1.measurement.slides) for (const t of s.texts) (weights[t.font.family] ??= new Set()).add(parseInt(t.fontWeight, 10));
  const w = Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, [...v]]));
  const res = {};
  for (const [name, rtlFix] of [["deck.raw.pptx", false], ["deck.pptx", true]]) {
    const r = await exportPptx(browser, prep.deck, { rtlFix, weights: w });
    const f = path.join(OUT, arm, name);
    fs.writeFileSync(f, r.buffer);
    res[name] = { analysis: await analyzePptx(r.buffer, content, expectedStrings), blocked: r.blocked, log: r.log.filter((l) => /embed|FAILED|error|pageerror|collapse/i.test(l)) };
  }
  const lo = renderWithLibreOffice(path.join(OUT, arm, "deck.pptx"), path.join(OUT, arm, "pptx-render"));
  fs.mkdirSync(path.join(OUT, arm, "side-by-side"), { recursive: true });
  lo.forEach((f, i) => py("side", path.join(OUT, arm, "side-by-side", `slide-${i + 1}.png`), path.join(OUT, arm, "v1", `slide-${i + 1}.png`), f, `${arm} slide ${i + 1}`));
  res.weights = w;
  writeJson(path.join(OUT, arm, "pptx-analysis.json"), res);
  return res;
}

// ---------- main ----------
const dir = await direction();
const { loaded: assetsLoaded, forModel: assetsForModel } = await assets(dir);
const browser = await chromium.launch();
try {
  const v0 = Object.fromEntries(await Promise.all(arms.map(async (a) => [a, await designV0(a, dir, assetsForModel)])));
  const rep0 = {};
  for (const a of arms) rep0[a] = await renderVersion(browser, a, "v0", v0[a], dir, assetsLoaded);
  const crit0 = Object.fromEntries(await Promise.all(arms.map(async (a) => [a, await critic(a, "v0", rep0[a], dir)])));
  const v1 = Object.fromEntries(await Promise.all(arms.map(async (a) => [a, await fix(a, v0[a], rep0[a], crit0[a], dir, assetsForModel)])));
  const rep1 = {};
  for (const a of arms) { rep1[a] = await renderVersion(browser, a, "v1", v1[a], dir, assetsLoaded); isolationCheck(a); }
  // ביקורת האימות של v1 היא מדידה (דגש 7), לא שלב בשרשרת: כשל בה נרשם, והייצוא ממשיך. ריצה חוזרת תשלים אותה
  await Promise.all(arms.map(async (a) => {
    if (NO_VERIFY && !fs.existsSync(path.join(OUT, a, "critic.v1.json"))) return;
    try {
      await critic(a, "v1", rep1[a], dir);
      fs.rmSync(path.join(OUT, a, "critic.v1.missing.json"), { force: true });
    } catch (e) {
      writeJson(path.join(OUT, a, "critic.v1.missing.json"), { reason: String(e.message ?? e), at: new Date().toISOString() });
      console.error(`[${a}] verify critique not done: ${e.message}`);
    }
  }));
  for (const a of arms) await exportArm(browser, a, v1[a], dir, assetsLoaded, rep1[a]);
  console.log("done:", arms.join(", "));
} finally {
  await browser.close();
}
