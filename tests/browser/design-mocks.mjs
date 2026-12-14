/*
 * תשובות מדומות לבקשות של העיצוב (Presentation Studio V2): הכיוון האמנותי והעיצוב (שלב 2ב), התצוגה (render, שלב 3א) והתיקון (fix, שלב
 * 3ב — העורך שולח אותו בעצמו כשהמדידה מוצאת פגם). עורך המצגות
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

/** העיצוב המדומה של שקופית אחת: section עם הטקסט שלה, וטביעת האצבע האמיתית של התוכן */
export function mockSlide(s, css = "") {
  return {
    html: `<section class="slide" data-slide="${s.id}" dir="rtl">${slideTexts(s).map((t, j) => (j === 0 ? `<h1>${t}</h1>` : `<p>${t}</p>`)).join("")}</section>`,
    css, content_hash: slideContentHash(s),
  };
}

/** העיצוב המדומה של מצגת (השקופיות עם המזהים שהעורך שלח). css — CSS לשקופית לפי מספר (מ-0), למשל כדי לייצר פגם */
export function mockDesign(deck, css = {}) {
  const slides = Array.isArray(deck?.slides) ? deck.slides : [];
  return { v: 1, direction: MOCK_DIRECTION, direction_hash: "0".repeat(64), css: "", slides: Object.fromEntries(slides.map((s, i) => [s.id, mockSlide(s, css[i] ?? "")])) };
}

/**
 * התשובה לתיקון (שלב 3ב), כמו של הנתיב: העיצוב שהעורך שלח, כשכל שקופית שסומנה מוחלפת במה ש-replace(slide, previous) מחזיר — או
 * חוזרת כמו שהייתה (כמו מעצב שלא הצליח; שקופית שלא עוצבה — מקבלת עיצוב); והמסמך והממצאים של ההרכבה האמיתית על המועמד
 */
export function fixReply(body, replace = () => null) {
  const flagged = new Set((body?.issues ?? []).map((i) => i.slide_id));
  const slides = { ...body.design.slides };
  const replaced = [];
  for (const s of body.deck.slides) {
    if (!flagged.has(s.id)) continue;
    slides[s.id] = replace(s, slides[s.id]) ?? slides[s.id] ?? mockSlide(s);
    replaced.push(s.id);
  }
  const design = { ...body.design, slides };
  const r = assembleDeck({ deck: body.deck, design, images: new Map() });
  return { design, replaced, document: r.document, token: r.token, findings: r.findings };
}

/** התשובה לבקשה (body) אם היא כיוון, עיצוב, תצוגה, תיקון (שום דבר לא משתפר) או ייצוא; אחרת null — והבדיקה ממשיכה לטפל בבקשה בעצמה */
export function designReply(body) {
  if (body?.action === "direction") return { direction: MOCK_DIRECTION, warnings: [] };
  if (body?.action === "design") return { design: mockDesign(body.deck), warnings: [] };
  if (body?.action === "render") {
    const r = assembleDeck({ deck: body.deck, design: body.design, images: new Map() });
    return { document: r.document, token: r.token, findings: r.findings };
  }
  if (body?.action === "fix") return fixReply(body);
  // הייצוא (שלב 4א): ההרכבה האמיתית במצב ייצוא. הספרייה וקובצי הגופנים במסמך מצביעים על השרת של האפליקציה (המקור שהעורך שלח), ולכן
  // בבדיקת דפדפן הם מוגשים מהאפליקציה הבנויה עצמה — הנתיב של הגופנים והקובץ ב-public — ולא מהדמה
  if (body?.action === "export") {
    const r = assembleDeck({ deck: body.deck, design: body.design, images: new Map(), exportFor: { origin: body.origin } });
    return { document: r.document, token: r.token };
  }
  return null;
}
