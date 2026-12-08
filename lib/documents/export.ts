import { downloadBlob, fileNameFor } from "./download";

export { downloadMarkdown } from "./download";

/**
 * ייצוא מסמך: Markdown כמו שהוא, HTML עצמאי, ו-PDF דרך חלון ההדפסה של הדפדפן ("שמירה כ-PDF").
 *
 * **למה PDF דרך הדפסה ולא בשרת:** ה-PDF יוצא מאותו רינדור בדיוק שרואים בתצוגה — כולל כיווניות, גופנים עבריים
 * ודיאגרמות — בלי דפדפן נוסף בשרת. HTML ו-PDF משתמשים באותו `renderInto` כמו התצוגה המקדימה, ובאותם כללי CSS
 * (app/markdown.css), שנקראים מגיליון הסגנון של העמוד ולא מעותק משלהם.
 */

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** כללי ה-CSS של המסמך מגיליונות הסגנון של העמוד: כל כלל שמזכיר את .md-content, כולל בתוך @media ו-@layer. */
function collectMarkdownCss(): string {
  const out: string[] = [];
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        if (rule.selectorText.includes(".md-content")) out.push(rule.cssText);
      } else if (rule instanceof CSSMediaRule) {
        const inner: string[] = [];
        for (const r of Array.from(rule.cssRules)) {
          if (r instanceof CSSStyleRule && r.selectorText.includes(".md-content")) inner.push(r.cssText);
        }
        if (inner.length) out.push(`@media ${rule.conditionText} {\n${inner.join("\n")}\n}`);
      } else if ("cssRules" in rule && (rule as CSSGroupingRule).cssRules) {
        walk((rule as CSSGroupingRule).cssRules);
      }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules);
    } catch {
      // גיליון ממקור אחר (CORS) — לא ניתן לקרוא את הכללים שלו, ואין בו כללים של המסמך
    }
  }
  return out.join("\n");
}

/** ערכי המשתנים שהכללים משתמשים בהם (--color-mk-* וכו'), כפי שהם מחושבים בעמוד */
function variablesFor(css: string): string {
  const names = new Set(Array.from(css.matchAll(/var\(\s*(--[\w-]+)/g), (m) => m[1]));
  const style = getComputedStyle(document.documentElement);
  const decls = Array.from(names)
    .map((name) => [name, style.getPropertyValue(name).trim()] as const)
    .filter(([, value]) => value)
    .map(([name, value]) => `  ${name}: ${value};`);
  return `:root {\n${decls.join("\n")}\n}`;
}

/** מרנדר את המסמך לאלמנט מנותק, כולל דיאגרמות, ומחזיר את ה-HTML שלו. בלי כפתורי העתקה. */
async function renderedHtml(content: string): Promise<string> {
  const { renderInto } = await import("@/lib/markdown/render-into");
  const article = document.createElement("article");
  await renderInto(article, content, { copyButtons: false });
  return article.innerHTML;
}

export async function downloadHtml(title: string, content: string) {
  const body = await renderedHtml(content);
  const css = collectMarkdownCss();
  const font = getComputedStyle(document.body).fontFamily;
  const html = `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${variablesFor(css)}
* { box-sizing: border-box; }
body { margin: 0; background: #f4f1ea; font-family: ${font}; -webkit-font-smoothing: antialiased; }
main { max-width: 860px; margin: 40px auto; padding: 40px 48px; background: #fffefb; border: 1px solid #e9e1d0; border-radius: 16px; }
@media (max-width: 640px) { main { margin: 0; padding: 24px 18px; border: 0; border-radius: 0; } }
@media print { body { background: #fff; } main { margin: 0; padding: 0; border: 0; } }
${css}
</style>
</head>
<body>
<main><article class="md-content">${body}</article></main>
</body>
</html>
`;
  downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), fileNameFor(title, "html"));
}

/**
 * הדפסה: המסמך המרונדר נכנס לאלמנט ייעודי בסוף העמוד, ובזמן ההדפסה רק הוא מוצג (הכללים של .md-print-root
 * ב-app/markdown.css). שם המסמך נכנס לכותרת העמוד, כי ממנה הדפדפן מציע את שם קובץ ה-PDF.
 */
export async function printDocument(title: string, content: string) {
  document.querySelectorAll(".md-print-root").forEach((el) => el.remove());
  const root = document.createElement("div");
  root.className = "md-print-root";
  const article = document.createElement("article");
  article.className = "md-content";
  root.appendChild(article);
  document.body.appendChild(root);
  const { renderInto } = await import("@/lib/markdown/render-into");
  await renderInto(article, content, { copyButtons: false });

  const previousTitle = document.title;
  const cleanup = () => {
    document.documentElement.classList.remove("md-printing");
    document.title = previousTitle;
    root.remove();
  };
  document.documentElement.classList.add("md-printing");
  document.title = title;
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
}
