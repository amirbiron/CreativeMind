import createDOMPurify, { type Config } from "dompurify";
import { JSDOM } from "jsdom";
import postcss from "postcss";
import { FONT_FAMILIES } from "./fonts.ts";

/**
 * ניקוי ה-HTML וה-CSS של ה-Slide Designer (Presentation Studio V2, שלב 2ב) — **בשרת בלבד** (jsdom). הועבר מהניסוי, src/sanitize.mjs
 * בענף claude/presentation-v2-ad-test, עם הבדיקות שלו (tests/studio/design-sanitize.test.ts), בלי שינוי בכללים. שלוש שכבות הגנה, וזו
 * הראשונה: רשימה מותרת של תגים ותכונות (DOMPurify), ובדיקה של ה-CSS (postcss). השנייה — CSP בתוך מסמך השקופית, והשלישית — iframe עם
 * sandbox בלי allow-same-origin (שלב 3). בניסוי נבדקו 9 מקרי תקיפה מול כל השכבות (out/spike/security בענף של PR #27).
 *
 * מה שהמודל כתב ונחסם לא "נעלם בשקט": כל הסרה נרשמת כממצא (violations).
 *
 * jsdom 31.2.0 — הגרסה שנבדקה בניסוי. הטיפוסים מ-@types/jsdom 30, הגרסה האחרונה שפורסמה; השימוש כאן (מסמך ריק בשביל DOMPurify) לא
 * השתנה בין הגרסאות (ה-CHANGELOG של jsdom, ‏30.0.0–31.2.0). Next לא אורז את jsdom לשרת: הוא ברשימה המובנית של חבילות שנשארות חיצוניות
 * (node_modules/next/dist/lib/server-external-packages.json).
 */

export type Violation =
  | { kind: "element"; tag: string }
  | { kind: "attribute"; name: string | undefined; on: string }
  | { kind: "css"; why: string; selector?: string }
  | { kind: "token"; name: string; why: string };

// header, ‏footer ו-aside: מכולות סמנטיות כמו div, ברשימה הבטוחה של DOMPurify עצמו. בלעדיהן Gemini איבד כותרות שלמות בניסוי
const HTML_TAGS = [
  "section", "div", "span", "p", "h1", "h2", "h3", "h4", "h5", "h6", "figure", "figcaption", "img",
  "ul", "ol", "li", "blockquote", "strong", "em", "b", "i", "small", "br", "bdi", "header", "footer", "aside",
];
// SVG: צורות ונתיבים בלבד. בלי text, ‏foreignObject, ‏use, ‏a, ‏image, ‏script, ‏style
const SVG_TAGS = ["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "defs", "linearGradient", "radialGradient", "stop"];

// alt — טקסט חלופי לתמונה; לא מוצג ואינו כתובת
const DIALECT_ATTR = ["alt", "class", "dir", "aria-hidden", "data-el", "data-bind", "data-repeat", "data-fit", "data-asset", "data-focus", "data-chart", "data-spec", "data-slide"];
// xmlns: הצהרת מרחב שמות; ב-svg שבתוך HTML אין לה השפעה. ברשימות הבטוחות של DOMPurify ל-html ול-svg
const SVG_ATTR = [
  "xmlns", "id", "viewBox", "preserveAspectRatio", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy",
  "width", "height", "points", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray",
  "stroke-dashoffset", "stroke-miterlimit", "opacity", "fill-opacity", "stroke-opacity", "fill-rule", "clip-rule",
  "transform", "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "vector-effect",
];
// תכונות שרק הקוד שלנו מוסיף, אחרי ההרכבה: התמונה (data: בלבד) והערות המרצה לייצוא
const OURS_ATTR = ["src", "data-pptx-notes", "hidden", "data-cm"];

const { window } = new JSDOM("");
const purify = createDOMPurify(window as unknown as Parameters<typeof createDOMPurify>[0]);
/** ה-window של jsdom, לקוד שבונה DOM בשרת (ההרכבה, merge.ts) — אותו window שהניקוי עובד בו */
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
  if (data.attrName === "id" && !((node as Element).namespaceURI === "http://www.w3.org/2000/svg")) data.keepAttr = false;
});

export type SanitizeStage = "model" | "final";

function config(stage: SanitizeStage): Config {
  return {
    // "#text" מפורש: DOMPurify מוסיף אותו לבד רק כש-KEEP_CONTENT דלוק, וכאן הוא כבוי בכוונה — בלי זה כל הטקסט נמחק
    ALLOWED_TAGS: ["#text", ...HTML_TAGS, ...SVG_TAGS],
    ALLOWED_ATTR: [...DIALECT_ATTR, ...SVG_ATTR, ...(stage === "final" ? OURS_ATTR : [])],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    FORBID_ATTR: ["style"],
    // ב-DOMPurify 3.5.1 הערך של כל תכונה שאינה "URI-safe" נבדק מול ALLOWED_URI_REGEXP, ו-"shrink:44" נראה לו כמו סכמת URI ונפסל.
    // תכונות הניב הן אף פעם לא כתובת, ולכן מסומנות כבטוחות. ‏src נאכף ב-hook למעלה
    ADD_URI_SAFE_ATTR: [...DIALECT_ATTR, "data-pptx-notes", "data-cm", "hidden"],
    // תג שנחסם נמחק עם התוכן שלו: מה שהיה בתוך <a> או <foreignObject> לא "דולף" החוצה כטקסט
    KEEP_CONTENT: false,
    RETURN_DOM_FRAGMENT: false,
    WHOLE_DOCUMENT: false,
  };
}

/**
 * מנקה HTML. stage "model" — הפלט של המודל, לפני ההרכבה; ‏"final" — אחרי ההרכבה, לפני ההצגה (מתיר גם את התכונות שהקוד שלנו מוסיף).
 */
export function sanitizeHtml(html: string, stage: SanitizeStage = "model"): { html: string; violations: Violation[] } {
  const clean = purify.sanitize(String(html), config(stage));
  const violations: Violation[] = purify.removed
    .map((r): Violation => ("element" in r && r.element
      ? { kind: "element", tag: String(r.element.nodeName).toLowerCase() }
      : { kind: "attribute", name: ("attribute" in r ? r.attribute?.name : undefined), on: String(("from" in r ? r.from?.nodeName : "") ?? "").toLowerCase() }))
    // DOMPurify מדווח תמיד על body שהוא עצמו עוטף בו את הקטע — זה לא משהו שהמודל כתב
    .filter((v) => !(v.kind === "element" && v.tag === "body"));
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

/** font-family מפנה רק לטוקנים (var(--f-...)) או לגופן מהרשימה הסגורה */
export function familyAllowed(value: string): boolean {
  const parts = value.split(",").map((p) => p.trim().replace(/^['"]|['"]$/g, ""));
  return parts.every((p) => /^var\(--f-[a-z0-9-]+\)$/i.test(p) || FONT_FAMILIES.has(p) || GENERIC_FAMILIES.has(p.toLowerCase()));
}

/**
 * מנקה CSS של המודל. דוחה (מסיר ומדווח): כל at-rule (‏@import, ‏@font-face, ‏@media ...), ‏url(, ‏expression, ‏javascript:,
 * ‏position: fixed, ‏behavior, ותו "\" בכל מקום — escape של CSS יכול להסתיר כל אחד מהם (u\72l), ולכן נכשלים סגור ולא מנסים לפענח.
 * font-family רק מהטוקנים או מהרשימה הסגורה. scope — מזהה שקופית: כל selector עובר הצמדה ל-section[data-slide="..."], כך ש-CSS של
 * שקופית לא יכול לגעת בשקופית אחרת. sectionClasses — המחלקות שעל ה-section של השקופית, כדי ש-".s-stat .num" יוצמד לשקופית עצמה.
 */
export function sanitizeCss(cssText: string, { scope = null, sectionClasses = [] }: { scope?: string | null; sectionClasses?: readonly string[] } = {}): { css: string; violations: Violation[] } {
  const violations: Violation[] = [];
  if (cssText.includes("\\")) {
    violations.push({ kind: "css", why: "escape (\\) — the whole stylesheet is rejected" });
    return { css: "", violations };
  }
  if (/<\/?style|<\/?script|<!--/i.test(cssText)) {
    violations.push({ kind: "css", why: "HTML inside CSS — the whole stylesheet is rejected" });
    return { css: "", violations };
  }
  let root: postcss.Root;
  try {
    root = postcss.parse(cssText);
  } catch (e) {
    const why = e instanceof postcss.CssSyntaxError ? e.reason : e instanceof Error ? e.message : String(e);
    violations.push({ kind: "css", why: `parse error: ${why}` });
    return { css: "", violations };
  }
  root.walkAtRules((at) => {
    violations.push({ kind: "css", why: `@${at.name}` });
    at.remove();
  });
  root.walkComments((c) => { c.remove(); });
  const reject = (d: postcss.Declaration, why: string) => {
    const parent = d.parent as postcss.Rule | undefined;
    violations.push({ kind: "css", why, ...(parent?.selector ? { selector: parent.selector } : {}) });
    d.remove();
  };
  root.walkDecls((d) => {
    const bad = FORBIDDEN_VALUE.find((f) => f.re.test(d.value) || f.re.test(d.prop));
    if (bad) return reject(d, bad.why);
    if (FORBIDDEN_PROP.test(d.prop)) return reject(d, d.prop);
    if (/^position$/i.test(d.prop) && /fixed/i.test(d.value)) return reject(d, "position: fixed");
    if (/^font-family$/i.test(d.prop) && !familyAllowed(d.value)) return reject(d, `font-family: ${d.value}`);
    if (/^font$/i.test(d.prop)) return reject(d, "font shorthand (use font-family from tokens)");
    // טקסט שנוצר ב-CSS (החלטה של אמיר אחרי ה-Spike): ‏content רק ריק — לקישוט. מונים, attr() ומחרוזות עם תוכן נדחים: הם לא עוברים
    // את הבידוד הדו-כיווני, ו-dom-to-pptx כותבת את הנוסחה עצמה ("counter(station)") במקום הערך
    if (/^content$/i.test(d.prop) && !/^\s*(none|normal|""|'')\s*(!important)?\s*$/i.test(d.value)) return reject(d, `generated text: content: ${d.value}`);
  });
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
export function scopeSelector(sel: string, scope: string, sectionClasses: readonly string[]): string {
  const root = `section[data-slide="${scope}"]`;
  const s = sel.trim().replace(/^(:root|html|body)\b\s*/i, "");
  if (!s) return root;
  const m = s.match(/^([^\s>+~]+)(.*)$/s);
  if (!m) return `${root} ${s}`;
  const first = m[1];
  const rest = m[2];
  const classes = [...first.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((x) => x[1]);
  const isSection = /^section\b/i.test(first) || /\[data-slide/.test(first) || (classes.length > 0 && classes.every((c) => c === "slide" || sectionClasses.includes(c)));
  if (isSection) {
    const compound = first.replace(/^section/i, "").replace(/\[data-slide[^\]]*\]/g, "");
    return root + compound + rest;
  }
  return `${root} ${s}`;
}

/**
 * טוקנים של הכיוון האמנותי: שם בצורת --[a-z0-9-], וערך שלא יכול לשבור את ה-CSS או לטעון משאב. גופן חייב להיות מהרשימה.
 */
export function sanitizeTokens(tokens: unknown): { tokens: Record<string, string>; violations: Violation[] } {
  const out: Record<string, string> = {};
  const violations: Violation[] = [];
  const entries = typeof tokens === "object" && tokens !== null && !Array.isArray(tokens) ? Object.entries(tokens) : [];
  for (const [k, v] of entries) {
    const val = String(v).trim();
    if (!/^--[a-z0-9-]+$/i.test(k)) { violations.push({ kind: "token", name: k, why: "name" }); continue; }
    if (/[;{}<>\\]|url\s*\(|expression|javascript:|@/i.test(val)) { violations.push({ kind: "token", name: k, why: "value" }); continue; }
    if (/^--f-/.test(k) && !familyAllowed(val)) { violations.push({ kind: "token", name: k, why: `font not in list: ${val}` }); continue; }
    out[k] = val;
  }
  return { tokens: out, violations };
}
