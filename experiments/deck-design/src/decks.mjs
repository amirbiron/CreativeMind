/**
 * המצגות של הניסוי והקלט של ה-Art Director, במקום אחד: הסקריפט של שלב 2 (scripts/full.mjs) והניסוי בכרטיס ה-Art Director
 * (scripts/ad-test.mjs) בונים את הבקשה דרך אותה פונקציה, כדי שהניסוי ישלח למודל בדיוק את מה ששלב 2 שלח.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fontListForModel } from "./fonts.mjs";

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
