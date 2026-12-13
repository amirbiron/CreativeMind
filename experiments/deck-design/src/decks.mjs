/**
 * המצגות של הניסוי והקלט של ה-Art Director, במקום אחד: הסקריפט של שלב 2 (scripts/full.mjs) והניסוי בכרטיס ה-Art Director
 * (scripts/ad-test.mjs) בונים את הבקשה דרך אותה פונקציה, כדי שהניסוי ישלח למודל בדיוק את מה ששלב 2 שלח.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DeckOutline, assignIds } from "./content.mjs";
import { fontListForModel } from "./fonts.mjs";
import { callJson } from "./llm.mjs";
import { systemFor } from "./prompts.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SRC = path.join(ROOT, "content", "full");

/**
 * שלוש המצגות. קהל ומטרה — מהטבלה בבריף (סעיף 4.1), מילה במילה. המקורות — המסמכים של אמיר ב-Google Docs, שהורדו כטקסט.
 * sample — המקור עצמו מסמן את הנתונים כ"לדוגמה"; ה-Architect מתבקש לשמור את הסימון גלוי (דגש 5 של אמיר).
 * photos — תמונות שהגיעו עם המקור (מסמך המותג של בית הקפה). התיאור שלי, אחרי שהסתכלתי עליהן.
 */
export const DECKS = {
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
export const sourceText = (cfg) => fs.readFileSync(path.join(SRC, "sources", `${cfg.doc}.txt`), "utf8").replace(/^﻿/, "");
export const sourceTitle = (cfg) => sourceText(cfg).split("\n")[0].trim();

/**
 * הבקשה ל-Art Director. cfg — הקהל, המטרה, והאם יש מסמך מותג וצילומים (DECKS, או { audience } בלבד לתוכן של ה-Spike);
 * deck — התוכן שה-Architect החזיר (או content/deck.json של ה-Spike)
 */
export function artDirectorInput(cfg, deck) {
  return {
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
}

/**
 * שני בריפים חדשים לניסוי השלישי בכרטיס ה-Art Director (out/ad-test-3/PLAN.md): מסמכי מקור מדומים שכתבתי, מסומנים ככאלה,
 * בנושאים ובקהלים רחוקים מהמצגות של שלב 2. synthetic — המקור לא מ-Google Docs; sample — המספרים בו לדוגמה
 */
export const NEW_BRIEFS = {
  garden: { doc: "brief-garden", audience: "נציגי העירייה ותושבי השכונה", goal: "שכנוע", sample: true, synthetic: true },
  running: { doc: "brief-running", audience: "רצות מתחילות ושותפים להשקה", goal: "השראה", sample: true, synthetic: true },
};

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const writeJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 2) + "\n"); };

/** הבקשה ל-Architect (הודעת המערכת והודעת המשתמש), כפי שנשלחה בשלב 2 */
export function architectMessages(cfg) {
  const request = {
    count: 8, audience: cfg.audience, goal: cfg.goal,
    source_document: { title: sourceTitle(cfg), content: sourceText(cfg) },
    ...(cfg.sample ? { sample_data_note: "The source marks its numbers, names and team as sample data ('לדוגמה'). Keep that marking visible: every slide that shows them says so, for example in the source line of a stat or data block." } : {}),
  };
  return [{ role: "system", content: systemFor("architect") }, { role: "user", content: JSON.stringify(request) }];
}

/**
 * ה-Architect: מסמך מקור ← תוכן המצגת (8 שקופיות), עם מזהים. נשמר ב-content/full/{key}.json, וקריאה חוזרת קוראת משם בלי מודל.
 * פלט שלא עומד בסכמה מקבל ניסיון אחד נוסף עם השגיאות; שני הניסיונות נרשמים. אם גם השני לא תקין — זורק
 */
export async function architect(key, cfg, out) {
  const file = path.join(SRC, `${key}.json`);
  if (fs.existsSync(file)) return readJson(file);
  const messages = architectMessages(cfg);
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
  const deck = { ...assignIds(parsed.data), deck_title: sourceTitle(cfg), audience: cfg.audience, goal: cfg.goal, source: cfg.synthetic ? { synthetic_source: cfg.doc } : { google_doc: cfg.doc }, sample_data: !!cfg.sample };
  writeJson(file, deck);
  return deck;
}
