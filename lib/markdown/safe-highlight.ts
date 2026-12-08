import hljs from "highlight.js/lib/common";
import { isolateHebrewTokens } from "./rtl-code.ts";

/**
 * הדגשת תחביר לבלוקי קוד, אחרי הרינדור של markdown-it.
 *
 * הועבר מ-CodeBot (`SafeHighlight` ב-webapp/static/js/utils/safe-highlight.js, commit 09b8055), עם התאמה אחת
 * לסטאק: שם יש patch גלובלי ל-`window.hljs.highlightAuto` שמבטל זיהוי אוטומטי של diff (שורות שמתחילות במקף נצבעו
 * באדום). כאן highlight.js מיובא כמודול, והזיהוי האוטומטי רץ רק במקום אחד — הענף של בלוק בלי שפה למטה — ולכן
 * הבדיקה יושבת שם, בלי לשנות את הספרייה. בלוק עם שם שפה עובר דרך `highlightElement`, שאינו מגיע לזיהוי האוטומטי
 * כש-`blockLanguage` מוצא מחלקת `language-*` (highlight.js 11.12.0, lib/core.js: `highlightElement` ו-`blockLanguage`).
 */

/**
 * עברית בתוך הערות ומחרוזות של בלוק שנצבע מקבלת כיוון משלה. `try` משלו: חריגה כאן היא באג, והיא נרשמת בשמה,
 * והבלוק נשאר צבוע — בלי העטיפה, כמו לפניה.
 */
function isolateHebrew(block: HTMLElement) {
  try {
    isolateHebrewTokens(block);
  } catch (err) {
    console.warn("isolateHebrewTokens failed", err);
  }
}

export function highlightBlock(block: HTMLElement) {
  if (block.dataset.highlighted === "yes") return;

  const hasExplicitLang = /\blanguage-/.test(block.className || "");
  if (hasExplicitLang) {
    // קורא את textContent וכותב innerHTML שהספרייה בונה מהטקסט עצמו (lib/core.js, highlightElement)
    hljs.highlightElement(block);
  } else {
    const result = hljs.highlightAuto(block.textContent || "");
    if (result.language && result.language !== "diff") {
      // result.value הוא HTML ש-highlight.js בנה מהטקסט, עם escape לכל תו (escapeHTML ב-lib/core.js)
      block.innerHTML = result.value;
      block.classList.add("language-" + result.language);
    }
    block.classList.add("hljs");
    block.dataset.highlighted = "yes";
  }
  isolateHebrew(block);
}

/** מדגיש את כל בלוקי `pre code` בתוך root. בלוק שנכשל לא מפיל את האחרים. */
export function highlightAllBlocks(root: HTMLElement, skip?: (block: HTMLElement) => boolean) {
  root.querySelectorAll<HTMLElement>("pre code").forEach((block) => {
    if (skip && skip(block)) return;
    try {
      highlightBlock(block);
    } catch (err) {
      console.warn("safe-highlight failed", err);
    }
  });
}
