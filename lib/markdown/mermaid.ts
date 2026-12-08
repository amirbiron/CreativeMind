import type { Mermaid } from "mermaid";
import { sanitizeSvg } from "./sanitize.ts";

/**
 * דיאגרמות Mermaid, שנטענות רק כשבמסמך יש בלוק ```mermaid (הספרייה שוקלת כמה מגה-בייטים).
 *
 * ה-API לפי mermaid 12.4.1 (dist/mermaid.d.ts): `initialize(config)`, ו-`render(id, text)` שמחזיר `{ svg }`.
 * `securityLevel: 'strict'` היא ברירת המחדל הבטוחה (dist/config.type.d.ts), וה-SVG עובר בנוסף DOMPurify בהשמה.
 *
 * **`htmlLabels: false` — תוויות כטקסט SVG ולא כ-HTML.** כברירת מחדל Mermaid מצייר תוויות של תרשים זרימה כ-HTML
 * בתוך `foreignObject`, ו-DOMPurify מוחק HTML בתוך `foreignObject` בכוונה (`DEFAULT_HTML_INTEGRATION_POINTS` הוא רק
 * `annotation-xml` ב-dompurify 3.5.1, dist/purify.es.mjs) — נמדד בכרומיום: הצורות צוירו, והתוויות יצאו ריקות. במקום
 * לפתוח את `foreignObject` ב-DOMPurify (פרצה מוכרת של mXSS), התוויות מצוירות כטקסט SVG, וה-SVG נשאר SVG בלבד.
 * ההגדרה ברמה העליונה גוברת על ההגדרות של כל סוג תרשים (dist/config.type.d.ts, `htmlLabels`).
 * הצבעים מערכת העיצוב (Mark_Design.md): משטח card, קו מתאר חם, דיו נייבי, וכחול לקווים.
 */

let loading: Promise<Mermaid> | null = null;
let counter = 0;

function loadMermaid(): Promise<Mermaid> {
  if (!loading) {
    loading = import("mermaid")
      .then(({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          htmlLabels: false,
          theme: "base",
          fontFamily: getComputedStyle(document.body).fontFamily,
          themeVariables: {
            background: "#fffefb",
            primaryColor: "#fffefb",
            primaryTextColor: "#000141",
            primaryBorderColor: "#e9e1d0",
            secondaryColor: "#faf7f0",
            tertiaryColor: "#f1ece0",
            lineColor: "#4066d6",
            textColor: "#1b2452",
            noteBkgColor: "#faf7f0",
          },
        });
        return mermaid;
      })
      .catch((err) => {
        // טעינה שנכשלה (רשת, למשל) לא נשמרת: הקריאה הבאה תנסה שוב
        loading = null;
        throw err;
      });
  }
  return loading;
}

function showError(placeholder: HTMLElement, message: string) {
  placeholder.dataset.state = "error";
  placeholder.removeAttribute("role");
  placeholder.removeAttribute("aria-label");
  placeholder.textContent = message;
}

export async function renderMermaidBlocks(
  diagrams: { placeholder: HTMLElement; source: string }[],
  isStale?: () => boolean,
): Promise<void> {
  let mermaid: Mermaid;
  try {
    mermaid = await loadMermaid();
  } catch (err) {
    console.warn("mermaid load failed", err);
    if (!isStale?.()) diagrams.forEach(({ placeholder }) => showError(placeholder, "טעינת הדיאגרמות נכשלה. נסו לרענן את העמוד."));
    return;
  }
  for (const { placeholder, source } of diagrams) {
    if (isStale?.()) return;
    const id = "md-mermaid-" + ++counter;
    try {
      const { svg } = await mermaid.render(id, source);
      if (isStale?.()) return;
      placeholder.dataset.state = "ready";
      // השמה אחת: ה-SVG עובר DOMPurify באותה שורה (K4)
      placeholder.innerHTML = sanitizeSvg(svg);
    } catch (err) {
      // תחביר שגוי בדיאגרמה הוא מצב רגיל בזמן כתיבה, ולכן הודעה בתוך המסמך ולא חריגה
      showError(placeholder, "לא הצלחנו לצייר את הדיאגרמה: " + (err instanceof Error ? err.message : String(err)));
      // Mermaid משאיר אלמנט זמני בגוף העמוד כשהציור נכשל
      document.getElementById("d" + id)?.remove();
      document.getElementById(id)?.remove();
    }
  }
}
