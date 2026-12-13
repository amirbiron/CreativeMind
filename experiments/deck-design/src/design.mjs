/**
 * הבקשה ל-Slide Designer, במקום אחד: שלב 2 (scripts/full.mjs) והבדיקה החזותית של הניסוי השלישי בכרטיס ה-Art Director
 * (scripts/ad-test-3c.mjs) שולחים בדיוק את אותה בקשה.
 */
import { systemFor } from "./prompts.mjs";

/** התוכן כפי שהוא נשלח למעצב: בלי המטא של הניסוי (מקור, סימון דוגמה) */
export const deckForModel = (deck) => ({
  deck_title: deck.deck_title, audience: deck.audience, goal: deck.goal, governing_thought: deck.governing_thought, arc: deck.arc, live: deck.live, assumptions: deck.assumptions,
  slides: deck.slides.map((s) => ({ id: s.id, title: s.title, blocks: s.blocks, notes: s.notes, visual_brief: s.visual_brief })),
});

/** פלט המעצב (קלט חיצוני) ← { css, slides } — רק שקופיות שהן אובייקט עם id מחרוזת */
export const normalizeDesign = (json) => ({ css: typeof json?.css === "string" ? json.css : "", slides: (Array.isArray(json?.slides) ? json.slides : []).filter((s) => s && typeof s === "object" && typeof s.id === "string") });

/** הודעת המערכת והודעת המשתמש ל-Slide Designer, כפי שנשלחו בשלב 2 */
export function designMessages(dirJson, deck, assetsForModel, arm = "A") {
  return [
    { role: "system", content: systemFor("slide-designer", arm) },
    { role: "user", content: JSON.stringify({ art_direction: dirJson, deck: deckForModel(deck), assets: assetsForModel, canvas: { width: 1920, height: 1080 } }) },
  ];
}
