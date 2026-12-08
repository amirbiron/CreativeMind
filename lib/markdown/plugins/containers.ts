import type { MarkdownIt, Token } from "markdown-it";
import markdownItContainer from "markdown-it-container";

/**
 * בלוקים של `:::` — קיפול (`::: details כותרת`) ותיבות הסבר (`::: warning כותרת`).
 *
 * הועבר מ-CodeBot (md_preview.html, ההגדרה של markdown-it-container, commit 09b8055), וזהה לתחביר שבמדריך הרינדור
 * ("תוספות נוספות", סעיף 3). התוויות בעברית הן אותן תוויות כמו ב-`ADMONITION_TITLES` ו-`DETAILS_DEFAULT_TITLE`
 * של CodeBot (webapp/static/js/admonition-icons.js), כדי שמסמך מ-Ck ייראה כאן אותו דבר.
 *
 * **התאמה לסטאק:** CodeBot מתקין גם את markdown-it-admonition וגם את markdown-it-container לאותם סוגים. כאן רק
 * markdown-it-container, מנגנון אחד לכל הבלוקים — הוא זה שמפיק את ה-HTML בפועל גם שם (הוא נרשם אחרון).
 *
 * הכותרת עוברת `escapeHtml`, וה-HTML כולו עובר אחר כך DOMPurify בהשמה.
 */

export const ADMONITION_TITLES: Readonly<Record<string, string>> = Object.freeze({
  note: "הערה",
  tip: "טיפ",
  warning: "אזהרה",
  danger: "סכנה",
  important: "חשוב",
  info: "מידע",
  success: "הצלחה",
  question: "שאלה",
  example: "דוגמה",
  quote: "ציטוט",
  experimental: "ניסוי",
  deprecated: "לא מומלץ",
  todo: "משימות לביצוע",
  abstract: "תקציר",
});

export const DETAILS_DEFAULT_TITLE = "לחץ להצגה";

// כל סוג שייך לאחד מארבעה גוונים של מערכת העיצוב: מידע (כחול), הצלחה (ירוק), אזהרה (אוקר) וסכנה (rose)
const TONE: Readonly<Record<string, "info" | "success" | "warning" | "danger" | "neutral">> = {
  note: "info", info: "info", abstract: "info", todo: "info", question: "info", example: "neutral", quote: "neutral",
  tip: "success", success: "success",
  warning: "warning", important: "warning", experimental: "warning", deprecated: "warning",
  danger: "danger",
};

// אייקוני Lucide (רישיון ISC), כמו ב-admonition-icons.js של CodeBot
const SVG_OPEN = '<svg class="admonition-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const ICONS: Readonly<Record<string, string>> = {
  info: SVG_OPEN + '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
  success: SVG_OPEN + '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>',
  warning: SVG_OPEN + '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
  danger: SVG_OPEN + '<path d="M12 16h.01"/><path d="M12 8v4"/><path d="M15.312 2H8.688L2 8.688v6.624L8.688 22h6.624L22 15.312V8.688z"/></svg>',
  neutral: SVG_OPEN + '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V21z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3z"/></svg>',
};

export function containersPlugin(md: MarkdownIt) {
  // `\b\s*` ולא `\s+`, כמו ב-CodeBot: עם `\s+` הכותרת של `::: details.x` ירדה לברירת המחדל
  md.use(markdownItContainer, "details", {
    validate: (params: string) => /^details\b/i.test((params || "").trim()),
    render: (tokens: Token[], idx: number) => {
      const m = (tokens[idx].info || "").trim().match(/^details\b\s*(.*)$/i);
      const title = (m && m[1] && m[1].trim()) || DETAILS_DEFAULT_TITLE;
      if (tokens[idx].nesting === 1) {
        return '<details class="markdown-details"><summary class="markdown-summary">' + md.utils.escapeHtml(title) +
          '</summary><div class="details-content">';
      }
      return "</div></details>\n";
    },
  });

  for (const type of Object.keys(ADMONITION_TITLES)) {
    const rxOpen = new RegExp("^" + type + "\\b\\s*(.*)$", "i");
    const tone = TONE[type] ?? "neutral";
    md.use(markdownItContainer, type, {
      validate: (params: string) => rxOpen.test((params || "").trim()),
      render: (tokens: Token[], idx: number) => {
        const m = (tokens[idx].info || "").trim().match(rxOpen);
        const title = (m && m[1] && m[1].trim()) || ADMONITION_TITLES[type];
        if (tokens[idx].nesting === 1) {
          return '<div class="admonition admonition-' + type + " admonition-tone-" + tone + '"><div class="admonition-title">' +
            ICONS[tone] + "<span>" + md.utils.escapeHtml(title) + '</span></div><div class="admonition-content">';
        }
        return "</div></div>\n";
      },
    });
  }
}
