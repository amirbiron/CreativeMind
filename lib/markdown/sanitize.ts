import DOMPurify from "dompurify";

/**
 * ניקוי HTML לפני השמה ב-DOM. markdown-it רץ עם `html: false`, כך ש-HTML גולמי מהמסמך ממילא לא עובר; הניקוי
 * כאן הוא מחסום שני, בהשמה עצמה, כמו שדפוס K4 (XSS דרך innerHTML) דורש.
 *
 * **בלי DOM, DOMPurify מחזיר את הקלט כמו שהוא** (dompurify 3.5.1, dist/purify.es.mjs: `if (!DOMPurify.isSupported)
 * return dirty`). לכן הפונקציה זורקת כשאין DOM, במקום להחזיר HTML לא מנוקה — רינדור קורה רק בדפדפן.
 *
 * ההגדרה: ברירות המחדל של DOMPurify כבר מתירות את כל מה ש-markdown-it והתוספים מפיקים (`input`, `details`,
 * `summary`, `nav`, `mark`, `bdi`, `svg`, ומאפייני `dir`, `checked`, `data-*`, `aria-*`). נוסף רק `target`, שאינו
 * ברשימת ברירת המחדל ונחוץ לקישורים שנפתחים בלשונית חדשה. `style` כמאפיין נשאר מותר כי markdown-it כותב בו את
 * היישור של עמודה בטבלה (`---:`), ומדריך ה-RTL (סעיף 7) נשען על זה; תגית `style` וטפסים חסומים.
 */
const HTML_CONFIG = {
  ADD_ATTR: ["target"],
  FORBID_TAGS: ["style", "form", "button", "textarea", "select", "option", "iframe", "object", "embed"],
};

// SVG של Mermaid: פרופיל ה-SVG בלבד. התוויות מצוירות כטקסט SVG (htmlLabels: false ב-mermaid.ts), ולכן אין צורך
// ב-HTML בתוך foreignObject — ש-DOMPurify חוסם כברירת מחדל, ובצדק
const SVG_CONFIG = {
  USE_PROFILES: { svg: true, svgFilters: true },
};

function assertSupported() {
  if (!DOMPurify.isSupported) {
    throw new Error("sanitize: אין DOM — רינדור Markdown רץ רק בדפדפן");
  }
}

export function sanitizeHtml(html: string): string {
  assertSupported();
  return DOMPurify.sanitize(html, HTML_CONFIG);
}

export function sanitizeSvg(svg: string): string {
  assertSupported();
  return DOMPurify.sanitize(svg, SVG_CONFIG);
}
