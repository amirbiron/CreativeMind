/*
 * תשובות מדומות לבקשה השנייה והשלישית של היצירה (Presentation Studio V2, שלב 2ב): הכיוון האמנותי והעיצוב. עורך המצגות שולח אותן מיד
 * אחרי התוכן, ולכן כל בדיקת דפדפן שמדמה יצירה צריכה לענות עליהן — במקום אחד, כדי שכל הבדיקות יענו אותו דבר. העיצוב: שקופית ריקה לכל
 * שקופית שנשלחה (העורך לא מציג אותו עד שלב 3, רק מחזיק ושולח בשמירה).
 */
export const MOCK_DIRECTION = {
  name_he: "כיוון לבדיקה", concept_he: "כיוון שהבדיקה מחזירה",
  palette: { background: "#FFFFFF", text: "#111111", text_muted: "#555555", accent: "#A63D1F" },
  type: { display_font: "Heebo", text_font: "Heebo" },
  tokens: { "--c-bg": "#FFFFFF", "--f-text": "Heebo" },
};

/** התשובה לבקשה (body) אם היא כיוון או עיצוב; אחרת null — והבדיקה ממשיכה לטפל בבקשה בעצמה */
export function designReply(body) {
  if (body?.action === "direction") return { direction: MOCK_DIRECTION, warnings: [] };
  if (body?.action === "design") {
    const slides = Array.isArray(body.deck?.slides) ? body.deck.slides : [];
    return { design: { v: 1, direction: MOCK_DIRECTION, direction_hash: "0".repeat(64), css: "",
      slides: Object.fromEntries(slides.map((s) => [s.id, { html: `<section data-slide="${s.id}"></section>`, css: "", content_hash: "0".repeat(64) }])) }, warnings: [] };
  }
  return null;
}
