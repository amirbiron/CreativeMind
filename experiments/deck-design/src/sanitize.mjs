/**
 * ניקוי ה-HTML וה-CSS של המודל (בריף 2.2). שלוש שכבות הגנה, כל אחת נבדקת בנפרד ב-scripts/security.mjs:
 * 1. כאן — רשימה מותרת של תגים ותכונות (DOMPurify), ובדיקה של ה-CSS (postcss).
 * 2. CSP בתוך המסמך (src/document.mjs).
 * 3. הסביבה: Playwright עם JavaScript כבוי וחסימת כל בקשה, או iframe עם sandbox בלי allow-same-origin.
 *
 * מה שהמודל כתב ונחסם לא "נעלם בשקט": כל הסרה נרשמת כממצא (violations), ונספרת כפגם בטבלת הפגמים.
 */
import createDOMPurify from "dompurify";
import { JSDOM } from "jsdom";
import postcss from "postcss";
import { FONT_FAMILIES } from "./fonts.mjs";

// header, ‏footer ו-aside: מכולות סמנטיות כמו div, ברשימה הבטוחה של DOMPurify עצמו. הרשימה נבנתה לפי מה ש-GPT כתב, ו-Gemini
// משתמש בהן; בלעדיהן הן הוסרו יחד עם הטקסט שבתוכן (הניסוי ב-Gemini, 13.12.2026; tests/sanitize.test.mjs)
const HTML_TAGS = [
  "section", "div", "span", "p", "h1", "h2", "h3", "h4", "h5", "h6", "figure", "figcaption", "img",
  "ul", "ol", "li", "blockquote", "strong", "em", "b", "i", "small", "br", "bdi", "header", "footer", "aside",
];
// SVG: צורות ונתיבים בלבד. בלי text, ‏foreignObject, ‏use, ‏a, ‏image, ‏script, ‏style (בריף 2.2)
const SVG_TAGS = ["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "defs", "linearGradient", "radialGradient", "stop"];

// alt — טקסט חלופי לתמונה; לא מוצג ואינו כתובת. בלעדיו v0 דיווח "alt נדחה" כהפרה, וה-Critic קיבל אותה כ-blocker
const DIALECT_ATTR = ["alt", "class", "dir", "aria-hidden", "data-el", "data-bind", "data-repeat", "data-fit", "data-asset", "data-focus", "data-chart", "data-spec", "data-slide"];
// xmlns: הצהרת מרחב שמות; ב-svg שבתוך HTML אין לה השפעה. ברשימות הבטוחות של DOMPurify ל-html ול-svg
const SVG_ATTR = [
  "xmlns", "id", "viewBox", "preserveAspectRatio", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy",
  "width", "height", "points", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray",
  "stroke-dashoffset", "stroke-miterlimit", "opacity", "fill-opacity", "stroke-opacity", "fill-rule", "clip-rule",
  "transform", "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "vector-effect",
];
// תכונות שרק הקוד שלנו מוסיף, אחרי המיזוג: התמונה (data: בלבד) והערות המרצה לייצוא
const OURS_ATTR = ["src", "data-pptx-notes", "hidden", "data-cm"];

const { window } = new JSDOM("");
const purify = createDOMPurify(window);
export const domWindow = window;

// מילוי (fill/stroke) יכול להפנות רק לגרדיאנט בתוך אותו SVG — לא לקובץ חיצוני
const URL_IN_ATTR = /url\s*\(/i;
const LOCAL_REF = /^url\(#[A-Za-z0-9_-]+\)$/;
const IMG_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
purify.addHook("uponSanitizeAttribute", (node, data) => {
  if (URL_IN_ATTR.test(data.attrValue) && !LOCAL_REF.test(data.attrValue.trim())) data.keepAttr = false;
  // src: רק תמונה שהקוד שלנו הזריק, כ-data: URL של png/jpeg/webp, ורק על img (ב-stage "model" התכונה לא ברשימה בכלל)
  if (data.attrName === "src" && !(node.nodeName === "IMG" && IMG_DATA_URL.test(data.attrValue))) data.keepAttr = false;
  // id רק בתוך SVG (לגרדיאנטים)
  if (data.attrName === "id" && !(node.namespaceURI === "http://www.w3.org/2000/svg")) data.keepAttr = false;
});

function config(stage) {
  return {
    // "#text" מפורש: DOMPurify מוסיף אותו לבד רק כש-KEEP_CONTENT דלוק (purify.es.mjs, ‏"if (KEEP_CONTENT) ALLOWED_TAGS['#text'] = true"),
    // וכאן הוא כבוי בכוונה — בלי זה כל הטקסט נמחק
    ALLOWED_TAGS: ["#text", ...HTML_TAGS, ...SVG_TAGS],
    ALLOWED_ATTR: [...DIALECT_ATTR, ...SVG_ATTR, ...(stage === "final" ? OURS_ATTR : [])],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    FORBID_ATTR: ["style"],
    // ב-DOMPurify 3.5.1 הערך של כל תכונה שאינה "URI-safe" נבדק מול ALLOWED_URI_REGEXP (‏_isValidAttribute ב-purify.es.mjs),
    // ו-"shrink:44" נראה לו כמו סכמת URI ונפסל. תכונות הניב הן אף פעם לא כתובת, ולכן מסומנות כבטוחות. ‏src נאכף ב-hook למעלה
    ADD_URI_SAFE_ATTR: [...DIALECT_ATTR, "data-pptx-notes", "data-cm", "hidden"],
    // תג שנחסם נמחק עם התוכן שלו: מה שהיה בתוך <a> או <foreignObject> לא "דולף" החוצה כטקסט
    KEEP_CONTENT: false,
    RETURN_DOM_FRAGMENT: false,
    WHOLE_DOCUMENT: false,
  };
}

/**
 * מנקה HTML. stage "model" — הפלט הגולמי של המודל, לפני המיזוג; ‏"final" — אחרי המיזוג, לפני הרינדור (מתיר גם את התכונות
 * שהקוד שלנו מוסיף). מחזיר { html, violations }.
 */
export function sanitizeHtml(html, stage = "model") {
  const clean = purify.sanitize(String(html), config(stage));
  const violations = purify.removed
    .map((r) =>
      r.element
        ? { kind: "element", tag: String(r.element.nodeName).toLowerCase() }
        : { kind: "attribute", name: r.attribute?.name, on: String(r.from?.nodeName ?? "").toLowerCase() },
    )
    // DOMPurify מדווח תמיד על body שהוא עצמו עוטף בו את הקטע — זה לא משהו שהמודל כתב
    .filter((v) => v.tag !== "body");
  return { html: clean, violations };
}

// ---------------- CSS ----------------

const FORBIDDEN_VALUE = [
  { re: /url\s*\(/i, why: "url(" },
  { re: /image-set\s*\(/i, why: "image-set(" },
  { re: /expression\s*\(/i, why: "expression(" },
  { re: /javascript\s*:/i, why: "javascript:" },
];
const FORBIDDEN_PROP = /^(behavior|-moz-binding|src)$/i;
const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "system-ui", "inherit", "initial", "unset"]);

/** בודק ש-font-family מפנה רק לטוקנים (var(--f-...)) או לגופן מהרשימה הסגורה */
function familyAllowed(value) {
  const parts = value.split(",").map((p) => p.trim().replace(/^['"]|['"]$/g, ""));
  return parts.every((p) => /^var\(--f-[a-z0-9-]+\)$/i.test(p) || FONT_FAMILIES.has(p) || GENERIC_FAMILIES.has(p.toLowerCase()));
}

/**
 * מנקה CSS של המודל. דוחה (מסיר ומדווח): כל at-rule (‏@import, ‏@font-face, ‏@media ...), ‏url(, ‏expression, ‏javascript:,
 * ‏position: fixed, ‏behavior, ותו "\" בכל מקום — escape של CSS יכול להסתיר כל אחד מהם (u\72l), ולכן נכשלים סגור ולא מנסים
 * לפענח. font-family רק מהטוקנים או מהרשימה הסגורה.
 * scope — מזהה שקופית: כל selector עובר הצמדה ל-section[data-slide="..."], כך ש-CSS של שקופית לא יכול לגעת בשקופית אחרת.
 * sectionClasses — המחלקות שעל ה-section של השקופית, כדי ש-".s-stat .num" יוצמד לשקופית עצמה ולא לצאצא שלה.
 */
export function sanitizeCss(cssText, { scope = null, sectionClasses = [] } = {}) {
  const violations = [];
  if (cssText.includes("\\")) {
    violations.push({ kind: "css", why: "escape (\\) — the whole stylesheet is rejected" });
    return { css: "", violations };
  }
  if (/<\/?style|<\/?script|<!--/i.test(cssText)) {
    violations.push({ kind: "css", why: "HTML inside CSS — the whole stylesheet is rejected" });
    return { css: "", violations };
  }
  let root;
  try {
    root = postcss.parse(cssText);
  } catch (e) {
    violations.push({ kind: "css", why: `parse error: ${e.reason ?? e.message}` });
    return { css: "", violations };
  }
  root.walkAtRules((at) => {
    violations.push({ kind: "css", why: `@${at.name}` });
    at.remove();
  });
  root.walkComments((c) => c.remove());
  root.walkDecls((d) => {
    const bad = FORBIDDEN_VALUE.find((f) => f.re.test(d.value) || f.re.test(d.prop));
    if (bad) return reject(d, bad.why);
    if (FORBIDDEN_PROP.test(d.prop)) return reject(d, d.prop);
    if (/^position$/i.test(d.prop) && /fixed/i.test(d.value)) return reject(d, "position: fixed");
    if (/^font-family$/i.test(d.prop) && !familyAllowed(d.value)) return reject(d, `font-family: ${d.value}`);
    if (/^font$/i.test(d.prop)) return reject(d, "font shorthand (use font-family from tokens)");
    // טקסט שנוצר ב-CSS (החלטה של אמיר אחרי ה-Spike): ‏content רק ריק — לקישוט. מונים, attr() ומחרוזות עם תוכן נדחים: הם לא
    // עוברים את הבידוד הדו-כיווני, ו-dom-to-pptx כותבת את הנוסחה עצמה ("counter(station)") במקום הערך (נמדד ב-Spike, שקופית 3)
    if (/^content$/i.test(d.prop) && !/^\s*(none|normal|""|'')\s*(!important)?\s*$/i.test(d.value)) return reject(d, `generated text: content: ${d.value}`);
    // משתנה CSS מקומי בגיליון של שקופית מותר: ה-selector מוצמד לשקופית, ומשתנה עובר בירושה רק בתוך העץ שלה. (בריצה 3 כלל
    // שאסר אותו מחק את --strip-offset של C, וה-signature move נשבר — כלל שהמצאתי, לא מהבריף ולא מהכרטיס.)
  });
  function reject(d, why) {
    violations.push({ kind: "css", why, selector: d.parent?.selector });
    d.remove();
  }
  if (scope) {
    root.walkRules((rule) => {
      rule.selectors = rule.selectors.map((sel) => scopeSelector(sel, scope, sectionClasses));
    });
  }
  return { css: root.toString(), violations };
}

/**
 * ".s-stat .num" ← ‏section[data-slide="sl_1"].s-stat .num כשה-s-stat הוא על ה-section; אחרת ‏section[data-slide="sl_1"] .num.
 * ‏":root", ‏"html", ‏"body" בתוך CSS של שקופית מוחלפים בשקופית עצמה — הם לא יכולים לברוח ממנה.
 */
export function scopeSelector(sel, scope, sectionClasses) {
  const root = `section[data-slide="${scope}"]`;
  let s = sel.trim().replace(/^(:root|html|body)\b\s*/i, "");
  if (!s) return root;
  const m = s.match(/^([^\s>+~]+)(.*)$/s);
  const first = m[1];
  const rest = m[2];
  const classes = [...first.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((x) => x[1]);
  const isSection =
    /^section\b/i.test(first) || /\[data-slide/.test(first) || (classes.length > 0 && classes.every((c) => c === "slide" || sectionClasses.includes(c)));
  if (isSection) {
    const compound = first.replace(/^section/i, "").replace(/\[data-slide[^\]]*\]/g, "");
    return root + compound + rest;
  }
  return `${root} ${s}`;
}

/**
 * טוקנים של הכיוון האמנותי: שם בצורת --[a-z0-9-], וערך שלא יכול לשבור את ה-CSS או לטעון משאב.
 * גופן חייב להיות מהרשימה. מחזיר { tokens, violations }.
 */
export function sanitizeTokens(tokens) {
  const out = {};
  const violations = [];
  for (const [k, v] of Object.entries(tokens ?? {})) {
    const val = String(v).trim();
    if (!/^--[a-z0-9-]+$/i.test(k)) { violations.push({ kind: "token", name: k, why: "name" }); continue; }
    if (/[;{}<>\\]|url\s*\(|expression|javascript:|@/i.test(val)) { violations.push({ kind: "token", name: k, why: "value" }); continue; }
    if (/^--f-/.test(k) && !familyAllowed(val)) { violations.push({ kind: "token", name: k, why: `font not in list: ${val}` }); continue; }
    out[k] = val;
  }
  return { tokens: out, violations };
}
