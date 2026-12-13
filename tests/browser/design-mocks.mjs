/*
 * תשובות מדומות לבקשות של העיצוב (Presentation Studio V2): הכיוון האמנותי והעיצוב (שלב 2ב), והתצוגה (render, שלב 3א). עורך המצגות
 * שולח אותן מיד אחרי התוכן, ולכן כל בדיקת דפדפן שמדמה יצירה צריכה לענות עליהן — במקום אחד, כדי שכל הבדיקות יענו אותו דבר.
 *
 * העיצוב: לכל שקופית section עם הטקסט שלה (slideTexts) וטביעת האצבע האמיתית של התוכן — כך התצוגה לא מסמנת אותה כ"השתנתה אחרי
 * העיצוב". התצוגה: ההרכבה האמיתית (assembleDeck) על המצגת והעיצוב שהעורך שלח — המסמך, הסקריפט והמדידה בדפדפן הם האמיתיים; רק השרת
 * מדומה (בלי בדיקת המשתמש ובלי תמונות).
 */
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { assembleDeck } from "../../lib/studio/design/assemble.ts";
import { slideTexts } from "../../lib/studio/design/design.ts";

export const MOCK_DIRECTION = {
  name_he: "כיוון לבדיקה", concept_he: "כיוון שהבדיקה מחזירה",
  palette: { background: "#FFFFFF", text: "#111111", text_muted: "#555555", accent: "#A63D1F" },
  type: { display_font: "Heebo", text_font: "Heebo" },
  tokens: { "--c-bg": "#FFFFFF", "--c-text": "#111111", "--f-text": "Heebo" },
};

/** העיצוב המדומה של מצגת (השקופיות עם המזהים שהעורך שלח). css — CSS לשקופית לפי מספר (מ-0), למשל כדי לייצר פגם */
export function mockDesign(deck, css = {}) {
  const slides = Array.isArray(deck?.slides) ? deck.slides : [];
  return {
    v: 1, direction: MOCK_DIRECTION, direction_hash: "0".repeat(64), css: "",
    slides: Object.fromEntries(slides.map((s, i) => [s.id, {
      html: `<section class="slide" data-slide="${s.id}" dir="rtl">${slideTexts(s).map((t, j) => (j === 0 ? `<h1>${t}</h1>` : `<p>${t}</p>`)).join("")}</section>`,
      css: css[i] ?? "", content_hash: slideContentHash(s),
    }])),
  };
}

/** התשובה לבקשה (body) אם היא כיוון, עיצוב או תצוגה; אחרת null — והבדיקה ממשיכה לטפל בבקשה בעצמה */
export function designReply(body) {
  if (body?.action === "direction") return { direction: MOCK_DIRECTION, warnings: [] };
  if (body?.action === "design") return { design: mockDesign(body.deck), warnings: [] };
  if (body?.action === "render") {
    const r = assembleDeck({ deck: body.deck, design: body.design, images: new Map() });
    return { document: r.document, token: r.token, findings: r.findings };
  }
  return null;
}
