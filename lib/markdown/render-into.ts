import { renderMarkdown, type MarkdownProfile } from "./renderer.ts";
import { applyRtlIfHebrew, wrapInnerFences } from "./rtl-code.ts";
import { highlightAllBlocks } from "./safe-highlight.ts";
import { sanitizeHtml } from "./sanitize.ts";
import { renderMermaidBlocks } from "./mermaid.ts";
import { copyText } from "../browser/clipboard.ts";

/**
 * רינדור של מסמך Markdown לתוך אלמנט, עם כל מה ש-markdown-it לא יודע לעשות לבד.
 *
 * הסדר כמו ב-md_preview.html של CodeBot, ואסור לשבור אותו (מדריך ה-RTL, סעיף 2):
 * 1. כיוון לכל בלוק קוד (`applyRtlIfHebrew`) — **לפני** ההדגשה, כי highlight.js מוסיף לבלוק בלי שפה את השפה
 *    שניחש, ואחרי זה בלוק עברי כבר נראה כמו בלוק עם שפה ונשאר משמאל לימין.
 * 2. הדגשת תחביר (`highlightAllBlocks`).
 * 3. קוד פנימי בתוך בלוק עברי (`wrapInnerFences`) — **אחרי** ההדגשה, שכותבת את הבלוק מחדש. `try` נפרד לכל בלוק:
 *    חריגה בבלוק אחד משאירה רק אותו בלי עטיפה, ולא מחליפה את כל המסמך בהודעת שגיאה.
 * 4. המסגרת ופס הכותרת של בלוקי הקוד, ודיאגרמות Mermaid.
 *
 * בלוק `mermaid` מוצא מהצינור לפני ההדגשה ומוחלף בדיאגרמה (Mermaid נטען רק כשיש בלוק כזה).
 */

export type RenderIntoOptions = {
  /** תיבות סימון פעילות. כשאין מי שיטפל בסימון, הן מוצגות מושבתות. */
  interactiveTasks?: boolean;
  /** כפתור העתקה בפס הכותרת של בלוק קוד. בייצוא ל-HTML אין טעם בכפתור שהמאזין שלו לא עובר לקובץ. */
  copyButtons?: boolean;
  /** מחזיר true כשהרינדור הזה כבר לא רלוונטי (נכנס רינדור חדש), כדי שהחלק האסינכרוני לא יכתוב לתוצאה ישנה. */
  isStale?: () => boolean;
  /** הפרופיל של markdown-it: `document` (ברירת המחדל) או `chat` לתשובות העוזר (renderer.ts). */
  profile?: MarkdownProfile;
  /** מזהה המסמך בתוך העמוד, לקידומת של מזהי הערות השוליים (renderer.ts, RenderOptions). */
  docId?: string;
};

// משך הסימון "הועתק" / "נכשל" על הכפתור, כמו ב-md-code-blocks.js של CodeBot
const COPY_FEEDBACK_MS = 1800;

function languageFromClasses(className: string): string | null {
  for (const cls of (className || "").split(/\s+/)) {
    if (cls.startsWith("language-")) return cls.slice("language-".length);
  }
  return null;
}

/**
 * התווית בפס הכותרת: השפה **שהכותב הצהיר עליה**, ונקראת לפני ההדגשה. מקפים וקווים תחתונים הופכים לרווח, וכל
 * מילה באות גדולה, כמו `detectLanguage` ב-CodeBot. בלי שפה: "טקסט" (העמוד הוא RTL — `fallbackLanguage` שם).
 * **סטייה מ-CodeBot:** שם התווית נקראת אחרי ההדגשה, ולכן בלוק בלי שפה שהזיהוי האוטומטי ניחש לו YAML קיבל
 * "Yaml". כאן התווית היא מה שנכתב במסמך.
 */
function labelFor(declared: string | null): string {
  if (!declared) return "טקסט";
  const name = declared.replace(/[-_]+/g, " ").trim();
  if (!name) return "טקסט";
  return name.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function copyIcon(doc: Document, kind: "copy" | "check"): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("class", kind === "copy" ? "icon-copy" : "icon-check");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  if (kind === "copy") {
    const rect = doc.createElementNS(ns, "rect");
    for (const [k, v] of [["x", "9"], ["y", "9"], ["width", "13"], ["height", "13"], ["rx", "2"], ["ry", "2"]]) rect.setAttribute(k, v);
    const path = doc.createElementNS(ns, "path");
    path.setAttribute("d", "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1");
    svg.append(rect, path);
  } else {
    const poly = doc.createElementNS(ns, "polyline");
    poly.setAttribute("points", "20 6 9 17 4 12");
    svg.append(poly);
  }
  return svg;
}

function buildCopyButton(doc: Document, pre: HTMLElement): HTMLButtonElement {
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.className = "md-copy-btn";
  btn.setAttribute("aria-label", "העתקת הקוד");
  btn.title = "העתקת הקוד";
  btn.append(copyIcon(doc, "copy"), copyIcon(doc, "check"));
  btn.addEventListener("click", async () => {
    // textContent ולא innerText: innerText נגזר מהפריסה ומוסיף ירידת שורה בגבול של כל אלמנט בלוק, ובבלוק עברי
    // עם קוד פנימי העטיפה היא אלמנט בלוק (נמדד ב-CodeBot)
    const code = pre.querySelector("code");
    const ok = await copyText((code && code.textContent) || pre.textContent || "");
    btn.classList.remove(ok ? "copy-error" : "copied");
    btn.classList.add(ok ? "copied" : "copy-error");
    btn.setAttribute("aria-label", ok ? "הקוד הועתק" : "ההעתקה נכשלה");
    window.setTimeout(() => {
      btn.classList.remove("copied", "copy-error");
      btn.setAttribute("aria-label", "העתקת הקוד");
    }, COPY_FEEDBACK_MS);
  });
  return btn;
}

/** עוטף כל `pre` ב-`div.code-block` עם פס כותרת: שם השפה וכפתור העתקה. */
function frameCodeBlocks(container: HTMLElement, copyButtons: boolean) {
  const doc = container.ownerDocument;
  container.querySelectorAll<HTMLElement>("pre").forEach((pre) => {
    if (pre.parentElement?.classList.contains("code-block")) return;
    const wrapper = doc.createElement("div");
    wrapper.className = "code-block";
    pre.replaceWith(wrapper);
    const header = doc.createElement("div");
    header.className = "md-code-header";
    const lang = doc.createElement("span");
    lang.className = "md-code-lang";
    lang.textContent = labelFor(pre.dataset.lang || null);
    header.append(lang);
    if (copyButtons) header.append(buildCopyButton(doc, pre));
    wrapper.append(header, pre);
  });
}

/**
 * מרנדר את המסמך לתוך container. החלק הסינכרוני (עד המסגרת של בלוקי הקוד) מסתיים לפני שהפונקציה חוזרת, והחלק
 * האסינכרוני — Mermaid — מסתיים כשה-Promise נפתר.
 */
export function renderInto(container: HTMLElement, source: string, options: RenderIntoOptions = {}): Promise<void> {
  const { interactiveTasks = false, copyButtons = true, isStale, profile, docId } = options;

  // השמה אחת: ה-HTML של markdown-it עובר DOMPurify באותה שורה (K4)
  container.innerHTML = sanitizeHtml(renderMarkdown(source, { profile, docId }));

  if (!interactiveTasks) {
    container.querySelectorAll<HTMLInputElement>("input.task-list-item-checkbox").forEach((box) => { box.disabled = true; });
  }

  const isMermaid = (code: HTMLElement) => /(^|\s)language-mermaid(\s|$)/.test(code.className);
  const codeBlocks = Array.from(container.querySelectorAll<HTMLElement>("pre code"));

  // השפה שהכותב הצהיר עליה, לפס הכותרת — לפני שההדגשה מוסיפה את השפה שניחשה
  for (const code of codeBlocks) {
    const pre = code.closest("pre");
    if (pre) pre.dataset.lang = languageFromClasses(code.className) ?? "";
  }

  // 1. כיוון — לפני ההדגשה
  for (const code of codeBlocks) {
    if (isMermaid(code)) continue;
    try {
      applyRtlIfHebrew(code);
    } catch (err) {
      console.warn("applyRtlIfHebrew failed", err);
    }
  }

  // 2. הדגשה
  highlightAllBlocks(container, isMermaid);

  // 3. קוד פנימי בבלוק עברי — אחרי ההדגשה
  container.querySelectorAll<HTMLElement>("pre.rtl-code code").forEach((code) => {
    try {
      wrapInnerFences(code);
    } catch (err) {
      console.warn("wrapInnerFences failed", err);
    }
  });

  // 4. דיאגרמות, ואחריהן המסגרת של שאר בלוקי הקוד
  const mermaidBlocks = codeBlocks.filter(isMermaid);
  const diagrams = mermaidBlocks.map((code) => {
    const placeholder = container.ownerDocument.createElement("div");
    placeholder.className = "md-mermaid";
    placeholder.setAttribute("role", "img");
    placeholder.setAttribute("aria-label", "דיאגרמה");
    placeholder.dataset.state = "loading";
    placeholder.textContent = "טוען דיאגרמה…";
    const source = code.textContent ?? "";
    code.closest("pre")?.replaceWith(placeholder);
    return { placeholder, source };
  });
  frameCodeBlocks(container, copyButtons);

  if (!diagrams.length) return Promise.resolve();
  return renderMermaidBlocks(diagrams, isStale);
}
