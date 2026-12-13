/**
 * הניסוי ב-Gemini (out/ad-test-gemini/PLAN.md, נכתב לפני ההרצה): הכרטיס הנוכחי של ה-Art Director, אותו קלט בדיוק, עם
 * gemini-4-hydrogen ו-gemini-4-neon במקום GPT. אחרי ה-Art Director — הסיווג העיוור (אותו שופט GPT), ובדיקה חזותית שבה גם
 * המעצב הוא אותו מודל של Gemini. הבקרה: GPT עם הכרטיס הנוכחי (out/ad-test/base). שימוש: node scripts/ad-test-gemini.mjs [--dry]
 */
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { artDirectorInput } from "../src/decks.mjs";
import { callGeminiJson } from "../src/gemini.mjs";
import { artDirectorSystem } from "../src/prompts.mjs";
import { chromium } from "../src/pw.mjs";
import { CONTENTS } from "./ad-test.mjs";
import { judgeAll } from "./ad-test-2-judge.mjs";
import { DECKS3 } from "./ad-test-3.mjs";
import { designAndRender } from "./ad-test-3c.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUTG = path.join(ROOT, "out", "ad-test-gemini");
export const MODELS = ["gemini-4-hydrogen", "gemini-4-neon"];
const CONCURRENCY = 4;
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const py = (...args) => execFileSync("python3", [path.join(ROOT, "scripts", "images.py"), ...args], { encoding: "utf8" }).trim();
const codeOf = (key) => crypto.createHash("sha256").update(key).digest("hex").slice(0, 10);

/** כל הכיוונים לסיווג: הבקרה (GPT, אותו קוד של הניסוי השני — הסיווג שלה כבר קיים) ושני המודלים של Gemini */
export function directionsG() {
  const list = [];
  for (const k of [...DECKS3, "cafe"]) for (let r = 1; r <= 3; r++) {
    const base = path.join(ROOT, "out", "ad-test", "base", `${k}-r${r}.json`);
    if (fs.existsSync(base)) list.push({ code: codeOf(`base/${k}-r${r}`), variant: "gpt", deck: k, rep: r, seed: null, file: base });
    for (const m of MODELS) {
      const f = path.join(OUTG, m, `${k}-r${r}.json`);
      if (fs.existsSync(f)) list.push({ code: codeOf(`gemini/${m}/${k}-r${r}`), variant: m, deck: k, rep: r, seed: null, file: f });
    }
  }
  return list;
}

async function main() {
  const dry = process.argv.includes("--dry");
  const jobs = [];
  for (const m of MODELS) for (const k of [...DECKS3, "cafe"]) for (let r = 1; r <= (k === "cafe" ? 1 : 3); r++) {
    const file = path.join(OUTG, m, `${k}-r${r}.json`);
    if (fs.existsSync(file)) continue;
    jobs.push(async () => {
      const { json } = await callGeminiJson({
        outDir: OUTG, model: m, meta: { role: "art-director", arm: k, phase: `${m}-r${r}` }, answerTokens: 5000,
        messages: [{ role: "system", content: artDirectorSystem() }, { role: "user", content: JSON.stringify(artDirectorInput(CONTENTS[k].cfg, CONTENTS[k].deck)) }],
      });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
    });
  }
  console.log(`art director jobs: ${jobs.length}${dry ? " (dry run, nothing sent)" : ""}`);
  if (dry) return;
  let next = 0, failed = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      try { await job(); } catch (e) { failed++; console.error("job failed:", e?.message ?? e); }
    }
  }));
  console.log(`art director done, failed: ${failed}`);

  // הסיווג העיוור: הסיווג של הבקרה מועתק מהניסוי השני (אותו קוד ואותו נוסח), כדי שלא יישלח שוב
  const judgeDir = path.join(OUTG, "judge");
  fs.mkdirSync(judgeDir, { recursive: true });
  for (const x of directionsG().filter((d) => d.variant === "gpt")) {
    const src = path.join(ROOT, "out", "ad-test-2", "judge", `${x.code}.json`);
    if (fs.existsSync(src) && !fs.existsSync(path.join(judgeDir, `${x.code}.json`))) fs.copyFileSync(src, path.join(judgeDir, `${x.code}.json`));
  }
  failed += await judgeAll(directionsG(), judgeDir);

  // הבדיקה החזותית: הכיוון מחזרה 1, ושתי שקופיות; המעצב הוא אותו מודל של Gemini
  const browser = await chromium.launch();
  try {
    for (const m of MODELS) {
      const vis = path.join(OUTG, "visual");
      const files = [];
      const perDeck = await Promise.all(DECKS3.map(async (k) => {
        const dirFile = path.join(OUTG, m, `${k}-r1.json`);
        if (!fs.existsSync(dirFile)) return [];
        try {
          return await designAndRender({
            browser, dir: path.join(vis, m, k), outDir: vis, dirJson: readJson(dirFile), content: CONTENTS[k].deck,
            call: (args) => callGeminiJson({ ...args, model: m }), meta: { role: "slide-designer", arm: k, phase: `visual-${m}` },
          });
        } catch (e) { failed++; console.error(`visual ${m} ${k} failed:`, e?.message ?? e); return []; }
      }));
      for (const f of perDeck) files.push(...f);
      if (files.length) {
        py("sheet", path.join(vis, `${m}.png`), ...files);
        py("jpg", path.join(vis, `${m}.png`), path.join(vis, `${m}.jpg`));
      }
      console.log(`visual ${m}: ${files.length} slides`);
    }
  } finally {
    await browser.close();
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
