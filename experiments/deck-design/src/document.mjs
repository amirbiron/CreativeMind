/**
 * בונה את מסמך ה-HTML שמרונדר, לכל זרוע ולכל מסלול (בריף 2.3). התוכן של המסמך זהה בכל המסלולים; משתנים רק ה-CSP
 * והסקריפט שלנו.
 *
 * path1  — Playwright, ‏JavaScript כבוי בהקשר. ה-CSP בדיוק כמו בבריף.
 * path2  — iframe עם srcdoc ו-sandbox="allow-scripts" (בלי allow-same-origin). רק הסקריפט שלנו, עם nonce.
 * export — עמוד הייצוא של dom-to-pptx (קוד שלנו בלבד + HTML אחרי ניקוי). הגופנים מוגשים ב-https://assets.local דרך
 *          ה-route, כי dom-to-pptx מדלגת על data: URL בזיהוי גופנים. ‏'wasm-unsafe-eval' — לממיר ה-woff2 שבתוכה (WASM).
 */
import { CHART_CSS } from "./chart.mjs";
import { FONT_FAMILIES, fontFaceCss } from "./fonts.mjs";

export const CSP = {
  path1: "default-src 'none'; style-src 'unsafe-inline'; font-src data: blob:; img-src data: blob:",
  path2: (nonce) =>
    `default-src 'none'; style-src 'unsafe-inline'; font-src data: blob:; img-src data: blob:; script-src 'nonce-${nonce}'; connect-src 'none'`,
  export: (nonce) =>
    `default-src 'none'; style-src 'unsafe-inline'; font-src https://assets.local; img-src data: blob: https://assets.local; ` +
    `script-src 'nonce-${nonce}' 'wasm-unsafe-eval'; connect-src https://assets.local data: blob:`,
};

const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:#808080}
section.slide{position:relative;display:block;width:1920px;height:1080px;overflow:hidden;margin:0;
  background:var(--c-bg);color:var(--c-text);font-family:var(--f-text)}
[hidden]{display:none!important}
span[data-cm="t"]{all:unset!important}
bdi{unicode-bidi:isolate}
img{display:block;max-width:none}
${CHART_CSS}`;

/** טוקנים ← ‏:root. ערך של גופן מהרשימה עטוף במרכאות, עם גיבוי גנרי */
function tokensCss(tokens) {
  const lines = Object.entries(tokens).map(([k, v]) => {
    const val = /^--f-/.test(k) && FONT_FAMILIES.has(v.replace(/^['"]|['"]$/g, "")) ? `'${v.replace(/^['"]|['"]$/g, "")}', sans-serif` : v;
    return `${k}:${val};`;
  });
  return `:root{${lines.join("")}}`;
}

/** המשפחות שהמצגת משתמשת בהן: מה שמופיע בטוקנים וב-CSS מתוך הרשימה הסגורה */
export function usedFamilies(tokens, cssTexts) {
  const hay = [...Object.values(tokens), ...cssTexts].join("\n");
  return [...FONT_FAMILIES].filter((f) => hay.includes(f));
}

/**
 * deck: { tokens, sharedCss, slides: [{ id, html, css, extraCss }] } — הכול כבר אחרי ניקוי ומיזוג.
 * opts: { mode, nonce, script } — script: קוד JS שלנו (רק path2 ו-export).
 */
export function buildDocument(deck, { mode, nonce = null, script = null, bodyExtra = "", weights = null }) {
  const css = [deck.sharedCss, ...deck.slides.map((s) => s.css ?? ""), ...deck.slides.map((s) => s.extraCss ?? "")];
  const families = usedFamilies(deck.tokens, css);
  const fonts = fontFaceCss(families, mode === "export" ? "http" : "data", weights);
  const csp = mode === "path1" ? CSP.path1 : CSP[mode](nonce);
  const scriptTag = script ? `<script nonce="${nonce}">${script}</script>` : "";
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>${fonts}</style>
<style>${BASE_CSS}
${tokensCss(deck.tokens)}</style>
<style>${deck.sharedCss}</style>
${deck.slides.map((s) => `<style>${s.css ?? ""}\n${s.extraCss ?? ""}</style>`).join("\n")}
</head><body>
${deck.slides.map((s) => s.html).join("\n")}
${bodyExtra}
${scriptTag}
</body></html>`;
}
