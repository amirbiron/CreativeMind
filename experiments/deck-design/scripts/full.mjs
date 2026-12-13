/**
 * שלב 2 (ניסוי מלא), זרוע A בלבד (החלטה של אמיר אחרי ה-Spike). לכל אחת משלוש המצגות:
 *   Architect (פעם אחת, מהמסמך שלה) ← Art Director ← נכסים ← עיצוב v0 ← Critic ← תיקון (עד 2 סבבים, עוצרים כשאין blocker/major)
 *   ← Critic על הגרסה האחרונה ← ייצוא PowerPoint ← רינדור ב-LibreOffice.
 * כל שלב נשמר לדיסק, וריצה חוזרת ממשיכה מאיפה שנעצרה בלי לקרוא שוב למודל.
 * שימוש: node scripts/full.mjs [investor] [cafe] [training] [--until architect]
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "../src/pw.mjs";
import { DeckOutline, assignIds } from "../src/content.mjs";
import { fontListForModel } from "../src/fonts.mjs";
import { callImage, callJson } from "../src/llm.mjs";
import { defectsFromReport } from "../src/measure.mjs";
import { expectedStrings, fileSha, prepareDeck } from "../src/pipeline.mjs";
import { analyzePptx, exportPptx, renderWithLibreOffice } from "../src/pptx.mjs";
import { systemFor, writeGeneratedCards } from "../src/prompts.mjs";
import { renderPath1 } from "../src/render.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "full");
const SRC = path.join(ROOT, "content", "full");
const ARM = "A";
const MAX_FIX_ROUNDS = 2;
const argv = process.argv.slice(2);
const UNTIL = argv.includes("--until") ? argv[argv.indexOf("--until") + 1] : null;

/**
 * שלוש המצגות. קהל ומטרה — מהטבלה בבריף (סעיף 4.1), מילה במילה. המקורות — המסמכים של אמיר ב-Google Docs, שהורדו כטקסט.
 * sample — המקור עצמו מסמן את הנתונים כ"לדוגמה"; ה-Architect מתבקש לשמור את הסימון גלוי (דגש 5 של אמיר).
 * photos — תמונות שהגיעו עם המקור (מסמך המותג של בית הקפה). התיאור שלי, אחרי שהסתכלתי עליהן.
 */
const DECKS = {
  investor: { doc: "1aucpTmvaz6XOpU9CSqzyJOEZ-vOQbvoAWf63RYwLfCE", audience: "משקיעים", goal: "החלטה", sample: true },
  cafe: {
    doc: "18Y6yX1Nas1hEwJYYTYrSiy9-HMMOTEHcErQfiJ5r8g4", audience: "לקוחות ושותפים", goal: "השראה", brand: true,
    photos: {
      cafe_packaging: { file: "assets/cafe/packaging.jpg", subject_he: "שלוש שקיות פולי קפה של Verdant על מדף עץ בהיר, אור בוקר מהצד", width: 1999, height: 1500 },
      cafe_space: { file: "assets/cafe/space.jpg", subject_he: "החלל של בית הקפה: קירות טרקוטה, חלונות קשתיים, בר אספרסו מעץ אלון וצמחייה", width: 1999, height: 1125 },
      cafe_cup: { file: "assets/cafe/cup.jpg", subject_he: "כוס קפוצ'ינו בקרמיקה בעבודת יד ולחמניית הל על משטח טרוורטין, אור בוקר", width: 1999, height: 1500 },
    },
  },
  training: { doc: "1Z1W71Ihbw4mjK_N8lkafi4kRTHM7CNf8rOYlz8euF3Y", audience: "עובדים", goal: "לימוד" },
};
const MAX_GENERATED_IMAGES = 3;

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const writeJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 2) + "\n"); };
const py = (...args) => execFileSync("python3", [path.join(ROOT, "scripts", "images.py"), ...args], { encoding: "utf8" }).trim();
const sourceText = (cfg) => fs.readFileSync(path.join(SRC, "sources", `${cfg.doc}.txt`), "utf8").replace(/^﻿/, "");
const sourceTitle = (cfg) => sourceText(cfg).split("\n")[0].trim();

// ---------- 1. Architect ----------
async function architect(key, cfg, out) {
  const file = path.join(SRC, `${key}.json`);
  if (fs.existsSync(file)) return readJson(file);
  const request = {
    count: 8, audience: cfg.audience, goal: cfg.goal,
    source_document: { title: sourceTitle(cfg), content: sourceText(cfg) },
    ...(cfg.sample ? { sample_data_note: "The source marks its numbers, names and team as sample data ('לדוגמה'). Keep that marking visible: every slide that shows them says so, for example in the source line of a stat or data block." } : {}),
  };
  const messages = [{ role: "system", content: systemFor("architect") }, { role: "user", content: JSON.stringify(request) }];
  let { json } = await callJson({ outDir: out, meta: { role: "architect", arm: key, phase: "content" }, answerTokens: 9000, messages });
  let parsed = DeckOutline.safeParse(json);
  if (!parsed.success) {
    // ניסיון אחד נוסף, עם שגיאות הסכמה. שני הניסיונות נרשמים
    const errors = parsed.error.issues.slice(0, 12).map((i) => `${i.path.join(".")}: ${i.message}`);
    ({ json } = await callJson({
      outDir: out, meta: { role: "architect", arm: key, phase: "content-retry" }, answerTokens: 9000,
      messages: [...messages, { role: "assistant", content: JSON.stringify(json) }, { role: "user", content: JSON.stringify({ schema_errors: errors, instruction: "Return the whole deck again as valid JSON in the schema, fixing only these errors." }) }],
    }));
    parsed = DeckOutline.safeParse(json);
    if (!parsed.success) throw new Error(`${key}: architect output invalid twice: ${parsed.error.issues.slice(0, 3).map((i) => i.path.join(".") + " " + i.message).join("; ")}`);
  }
  const deck = { ...assignIds(parsed.data), deck_title: sourceTitle(cfg), audience: cfg.audience, goal: cfg.goal, source: { google_doc: cfg.doc }, sample_data: !!cfg.sample };
  writeJson(file, deck);
  return deck;
}

/** בדיקת ה-Architect (בריף 4.1): לא מתקנים את הכרטיס, רק רושמים */
function architectCheck(key, cfg, deck) {
  const visible = (s) => expectedStrings(s).join(" \n ");
  const types = [...new Set(deck.slides.flatMap((s) => s.blocks.map((b) => b.type)))];
  const energies = deck.slides.map((s) => s.visual_brief.energy);
  const norm = (n) => n.replace(/[,\s]/g, "");
  const srcNums = new Set((sourceText(cfg).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(norm));
  const missing = [];
  for (const [i, s] of deck.slides.entries()) {
    const text = visible(s).replace(/\[[^\]]*\]/g, ""); // placeholder ([נתון: ...]) לא נבדק
    for (const n of text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []) if (!srcNums.has(norm(n))) missing.push(`ש' ${i + 1}: ${n}`);
  }
  const quotes = deck.slides.flatMap((s, i) => s.blocks.filter((b) => b.type === "quote").map((b) => ({ slide: i + 1, inSource: sourceText(cfg).includes(b.text.replace(/^["״]|["״]$/g, "").slice(0, 25)), text: b.text.slice(0, 50) })));
  return {
    deck: key, slides: deck.slides.length, blockTypes: types, energies, peaks: energies.filter((e) => e === "peak").length,
    titles: deck.slides.map((s) => ({ title: s.title, words: s.title.split(/\s+/).length })),
    numbersNotInSource: missing, quotes, placeholders: (JSON.stringify(deck.slides).match(/\[(נתון|ציטוט|שם):[^\]]*\]/g) ?? []).length,
    // "לדוגמה", "נתוני דוגמה", "בנתוני הדוגמה" — כולם סימון. סופרים שקופיות עם מספר שאין בהן סימון
    sampleUnmarked: cfg.sample ? deck.slides.map((s, i) => ({ i: i + 1, t: visible(s) })).filter(({ t }) => /\d/.test(t) && !/דוגמה/.test(t)).map(({ i }) => i) : null,
  };
}

// ---------- 2. Art Director ----------
async function direction(key, cfg, deck, out, dir) {
  const file = path.join(dir, "direction.json");
  if (fs.existsSync(file)) return readJson(file);
  const input = {
    project_brief: {
      deck_title: deck.deck_title, audience: cfg.audience, goal: cfg.goal, live: deck.live,
      brand_constraints: cfg.brand ? "The brand document below binds: its palette, materials and tone." : "none",
      ...(cfg.brand ? { brand_document: sourceText(cfg) } : {}),
      ...(cfg.photos ? { brand_photos: Object.entries(cfg.photos).map(([slot, p]) => ({ slot, subject_he: p.subject_he })) } : {}),
    },
    governing_thought: deck.governing_thought,
    slides: deck.slides.map((s, i) => ({ order: i + 1, title: s.title, visual_brief: s.visual_brief })),
    allowed_fonts: fontListForModel(), canvas: "1920x1080",
  };
  const { json } = await callJson({
    outDir: out, meta: { role: "art-director", arm: key, phase: "direction" }, answerTokens: 5000,
    messages: [{ role: "system", content: systemFor("art-director") }, { role: "user", content: JSON.stringify(input) }],
  });
  writeJson(file, json);
  return json;
}

// ---------- 3. נכסים ----------
async function assets(key, cfg, deck, dirJson, out, dir) {
  const file = path.join(dir, "assets", "assets.json");
  let meta;
  if (fs.existsSync(file)) meta = readJson(file);
  else {
    meta = {};
    if (cfg.photos) {
      for (const [slot, p] of Object.entries(cfg.photos)) meta[slot] = { file: path.relative(dir, path.join(SRC, p.file)), source: "brand document", width: p.width, height: p.height, subject_he: p.subject_he };
    } else {
      const wanted = deck.slides.map((s, i) => ({ s, i })).filter(({ s }) => s.visual_brief.image !== "none").slice(0, MAX_GENERATED_IMAGES);
      fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
      for (const { s, i } of wanted) {
        const img = s.visual_brief.image;
        const slot = `s${i + 1}_photo`;
        const avoid = Array.isArray(dirJson.imagery?.avoid) ? dirJson.imagery.avoid.join(", ") : "";
        const prompt = `${dirJson.imagery?.prompt_prefix_en ?? ""} ${img.subject}. Mood: ${img.mood}.${avoid ? ` Avoid: ${avoid}.` : ""} No text, letters or logos anywhere in the image.`.trim();
        const { png } = await callImage({ outDir: out, meta: { role: "image", arm: key, phase: "asset", slot }, prompt, size: "1536x1024" });
        fs.writeFileSync(path.join(dir, "assets", `${slot}.png`), png);
        py("jpg", path.join(dir, "assets", `${slot}.png`), path.join(dir, "assets", `${slot}.jpg`));
        meta[slot] = { file: `assets/${slot}.jpg`, source: "generated", slide_id: s.id, width: 1536, height: 1024, subject_he: img.subject, mood_he: img.mood, prompt };
      }
    }
    writeJson(file, meta);
  }
  const loaded = {};
  for (const [k, v] of Object.entries(meta)) {
    const buf = fs.readFileSync(path.join(dir, v.file));
    loaded[k] = { dataUrl: `data:image/jpeg;base64,${buf.toString("base64")}`, sha256: fileSha(buf) };
  }
  const forModel = Object.entries(meta).map(([slot, v]) => ({ slot, ...(v.slide_id ? { slide_id: v.slide_id } : { use: "any slide whose visual brief asks for an image" }), width: v.width, height: v.height, subject_he: v.subject_he, ...(v.mood_he ? { mood_he: v.mood_he } : {}) }));
  return { loaded, forModel };
}

// ---------- 4. עיצוב, רינדור, ביקורת, תיקון ----------
const deckForModel = (deck) => ({
  deck_title: deck.deck_title, audience: deck.audience, goal: deck.goal, governing_thought: deck.governing_thought, arc: deck.arc, live: deck.live, assumptions: deck.assumptions,
  slides: deck.slides.map((s) => ({ id: s.id, title: s.title, blocks: s.blocks, notes: s.notes, visual_brief: s.visual_brief })),
});
const normalizeDesign = (json) => ({ css: typeof json?.css === "string" ? json.css : "", slides: (Array.isArray(json?.slides) ? json.slides : []).filter((s) => s && typeof s === "object" && typeof s.id === "string") });

async function designV0(key, deck, dirJson, assetsForModel, out, dir) {
  const file = path.join(dir, "design.v0.json");
  if (fs.existsSync(file)) return readJson(file);
  const { json } = await callJson({
    outDir: out, meta: { role: "slide-designer", arm: key, phase: "design" }, answerTokens: 28000,
    messages: [{ role: "system", content: systemFor("slide-designer", ARM) }, { role: "user", content: JSON.stringify({ art_direction: dirJson, deck: deckForModel(deck), assets: assetsForModel, canvas: { width: 1920, height: 1080 } }) }],
  });
  const d = normalizeDesign(json);
  writeJson(file, d);
  return d;
}

async function renderVersion(browser, deck, design, dirJson, assetsLoaded, dir, version) {
  const vdir = path.join(dir, version);
  fs.mkdirSync(vdir, { recursive: true });
  const prep = prepareDeck({ arm: ARM, design, content: deck, direction: dirJson, assets: assetsLoaded });
  const r = await renderPath1(browser, prep.deck, { screenshots: { dir: vdir, prefix: "slide-" } });
  const slides = deck.slides.map((s, i) => {
    const sr = r.report.slides.find((x) => x.id === s.id);
    const measured = sr ? defectsFromReport(sr) : [{ check: "not-rendered" }];
    const pipeline = prep.findings[s.id] ?? [];
    return { order: i + 1, id: s.id, measured, pipeline, defects: measured.length + pipeline.length };
  });
  py("sheet", path.join(vdir, "contact-sheet.png"), ...r.files);
  for (const f of r.files) py("jpg", f, f.replace(/\.png$/, ".jpg"));
  py("jpg", path.join(vdir, "contact-sheet.png"), path.join(vdir, "contact-sheet.jpg"));
  const report = { version, hashes: prep.hashes, blockedRequests: r.blockedRequests, slides, measurement: r.report };
  writeJson(path.join(vdir, "report.json"), report);
  return report;
}

const automated = (s) => [...s.measured, ...s.pipeline].map((d) => ({ check: d.check, element: d.el ?? undefined, detail: d.detail ?? d.msg ?? undefined }));

async function critic(key, deck, dirJson, report, out, dir, version) {
  const file = path.join(dir, `critic.${version}.json`);
  if (fs.existsSync(file)) return readJson(file);
  const vdir = path.join(dir, version);
  const img = (f) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${fs.readFileSync(f).toString("base64")}`, detail: "high" } });
  const parts = [{ type: "text", text: JSON.stringify({ art_direction: dirJson, slides: deck.slides.map((s, i) => ({ order: i + 1, slide_id: s.id, title: s.title, visual_brief: s.visual_brief, automated_checks: automated(report.slides[i]) })) }) }];
  deck.slides.forEach((s, i) => { parts.push({ type: "text", text: `Slide ${i + 1} — slide_id ${s.id} (1920×1080 screenshot)` }); parts.push(img(path.join(vdir, `slide-${i + 1}.jpg`))); });
  parts.push({ type: "text", text: "Contact sheet of the whole deck, in reading order right to left: two slides per row, slide 1 top-right, slide 2 top-left, and so on down." });
  parts.push(img(path.join(vdir, "contact-sheet.jpg")));
  const { json } = await callJson({ outDir: out, meta: { role: "visual-critic", arm: key, phase: `critique-${version}` }, answerTokens: 9000, messages: [{ role: "system", content: systemFor("visual-critic") }, { role: "user", content: parts }] });
  writeJson(file, json);
  return json;
}

function flagged(deck, crit) {
  const out = new Map();
  for (const s of Array.isArray(crit?.slides) ? crit.slides : []) {
    const issues = (Array.isArray(s.issues) ? s.issues : []).filter((i) => i && (i.severity === "blocker" || i.severity === "major"));
    if (issues.length && deck.slides.some((c) => c.id === s.slide_id)) out.set(s.slide_id, issues);
  }
  return out;
}

async function fix(key, deck, dirJson, assetsForModel, prev, report, crit, out, dir, round) {
  const file = path.join(dir, `design.v${round}.json`);
  const logFile = path.join(dir, `fix-log.v${round}.json`);
  if (fs.existsSync(file)) return { design: readJson(file), log: readJson(logFile) };
  const fl = flagged(deck, crit);
  const prevSlides = prev.slides.filter((s) => fl.has(s.id));
  const input = {
    mode: "fix", art_direction: dirJson, deck: deckForModel(deck), assets: assetsForModel,
    previous: { css_locked: prev.css, slides: prevSlides },
    issues: [...fl].map(([id, issues]) => ({ slide_id: id, critic: issues, automated_checks: automated(report.slides.find((s) => s.id === id)) })),
  };
  const { json } = await callJson({ outDir: out, meta: { role: "slide-designer", arm: key, phase: `fix-${round}` }, answerTokens: 20000, messages: [{ role: "system", content: systemFor("slide-designer", ARM) }, { role: "user", content: JSON.stringify(input) }] });
  const ret = normalizeDesign(json);
  const log = { round, flagged: [...fl.keys()], replaced: [], ignored: [] };
  const next = structuredClone(prev);
  for (const s of ret.slides) {
    if (!fl.has(s.id)) { log.ignored.push({ slide: s.id, why: "not flagged" }); continue; }
    const i = next.slides.findIndex((x) => x.id === s.id);
    if (i >= 0) next.slides[i] = s; else next.slides.push(s);
    log.replaced.push(s.id);
  }
  for (const id of fl.keys()) if (!log.replaced.includes(id)) log.ignored.push({ slide: id, why: "flagged but not returned" });
  if (typeof json?.css === "string" && json.css.trim() && json.css !== prev.css) log.ignored.push({ shared_css: "changed in fix mode — ignored (locked)" });
  writeJson(file, next);
  writeJson(logFile, log);
  return { design: next, log };
}

function isolation(deck, dir, from, to, log) {
  return deck.slides.map((s, i) => {
    const fixed = log.replaced.includes(s.id);
    const px = py("same", path.join(dir, from, `slide-${i + 1}.png`), path.join(dir, to, `slide-${i + 1}.png`));
    return { slide: i + 1, fixed, pixels: px, ok: fixed || px === "same" };
  });
}

async function exportDeck(browser, deck, design, dirJson, assetsLoaded, report, dir, version) {
  const prep = prepareDeck({ arm: ARM, design, content: deck, direction: dirJson, assets: assetsLoaded, notes: true });
  const weights = {};
  for (const s of report.measurement.slides) for (const t of s.texts) (weights[t.font.family] ??= new Set()).add(parseInt(t.fontWeight, 10));
  const w = Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, [...v]]));
  const r = await exportPptx(browser, prep.deck, { rtlFix: true, weights: w });
  fs.writeFileSync(path.join(dir, "deck.pptx"), r.buffer);
  const analysis = await analyzePptx(r.buffer, deck, expectedStrings);
  const lo = renderWithLibreOffice(path.join(dir, "deck.pptx"), path.join(dir, "pptx-render"));
  fs.mkdirSync(path.join(dir, "side-by-side"), { recursive: true });
  lo.forEach((f, i) => py("side", path.join(dir, "side-by-side", `slide-${i + 1}.png`), path.join(dir, version, `slide-${i + 1}.png`), f, `slide ${i + 1}`));
  writeJson(path.join(dir, "pptx-analysis.json"), { version, analysis, weights: w, blocked: r.blocked, log: r.log.filter((l) => /embed|FAILED|error|pageerror|collapse/i.test(l)) });
}

// ---------- main ----------
writeGeneratedCards();
const keys = argv.filter((a) => Object.hasOwn(DECKS, a));
const run = keys.length ? keys : Object.keys(DECKS);
fs.mkdirSync(OUT, { recursive: true });

// ה-Architect לכל המצגות במקביל, ואז הבדיקה שלו
const decks = Object.fromEntries(await Promise.all(run.map(async (k) => [k, await architect(k, DECKS[k], OUT)])));
// ריצה על חלק מהמצגות מחליפה רק את הרשומות שלהן, ומשאירה את בדיקת ה-Architect של השאר
const checkFile = path.join(OUT, "architect-check.json");
const prevChecks = fs.existsSync(checkFile) ? readJson(checkFile).filter((c) => !run.includes(c.deck)) : [];
writeJson(checkFile, [...prevChecks, ...run.map((k) => architectCheck(k, DECKS[k], decks[k]))].sort((a, b) => Object.keys(DECKS).indexOf(a.deck) - Object.keys(DECKS).indexOf(b.deck)));
if (UNTIL === "architect") process.exit(0);

const browser = await chromium.launch();
try {
  await Promise.all(run.map(async (key) => {
    const cfg = DECKS[key], deck = decks[key], dir = path.join(OUT, key, ARM);
    fs.mkdirSync(dir, { recursive: true });
    const dirJson = await direction(key, cfg, deck, OUT, dir);
    const { loaded, forModel } = await assets(key, cfg, deck, dirJson, OUT, dir);
    let design = await designV0(key, deck, dirJson, forModel, OUT, dir);
    let version = "v0";
    let report = await renderVersion(browser, deck, design, dirJson, loaded, dir, version);
    const rounds = [];
    for (let round = 1; ; round++) {
      const crit = await critic(key, deck, dirJson, report, OUT, dir, version);
      const fl = flagged(deck, crit);
      if (!fl.size || round > MAX_FIX_ROUNDS) { rounds.push({ version, critic: crit.deck?.score ?? null, flagged: fl.size, stop: !fl.size ? "no blocker/major" : "max rounds" }); break; }
      const res = await fix(key, deck, dirJson, forModel, design, report, crit, OUT, dir, round);
      const nextVersion = `v${round}`;
      const nextReport = await renderVersion(browser, deck, res.design, dirJson, loaded, dir, nextVersion);
      rounds.push({ version, critic: crit.deck?.score ?? null, flagged: fl.size, replaced: res.log.replaced.length, isolation: isolation(deck, dir, version, nextVersion, res.log) });
      design = res.design; version = nextVersion; report = nextReport;
    }
    writeJson(path.join(dir, "rounds.json"), { final: version, rounds });
    await exportDeck(browser, deck, design, dirJson, loaded, report, dir, version);
    console.log(`[${key}] done: final ${version}`);
  }));
} finally {
  await browser.close();
}
