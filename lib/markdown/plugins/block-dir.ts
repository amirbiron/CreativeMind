import type { MarkdownIt, StateCore, Token } from "markdown-it";
import { hasHebrew, hasLatin } from "../file-name.ts";

/**
 * תוסף markdown-it: כיוון לכל בלוק טקסט (פסקה, כותרת, פריט ברשימה, רשימה וציטוט) לפי האותיות שבו, ולא לפי
 * האות הראשונה. מותקן רק בפרופיל השיחה (renderer.ts), לא בעורך המסמכים.
 *
 * הבעיה שהוא פותר: עם `dir="auto"` הדפדפן קובע את הכיוון של כל האלמנט לפי האות החזקה הראשונה בו. תשובה עברית
 * שמתחילה במילה באנגלית ("CodeKeeper הוא...") יוצאת כולה משמאל לימין, עם הפיסוק בצד הלא נכון. `dir="auto"` על
 * כל פסקה רק מעביר את אותו באג לרמת הפסקה.
 *
 * הכלל: ברירת המחדל היא מימין לשמאל, בירושה מ-`<html dir="rtl">`. בלוק מקבל `dir="ltr"` רק כשאין בו אף אות
 * עברית ויש בו אותיות לטיניות. בלוק עם עברית בתוך בלוק שכבר עבר ל-ltr מקבל `dir="rtl"` במפורש, אחרת הוא היה יורש
 * את ה-ltr של ההורה. בלוק בלי אותיות בכלל (מספרים, אמוג'י) לא מקבל כלום ויורש. התכונה נכתבת רק כשהכיוון שונה
 * ממה שהבלוק היה יורש, כך שתשובה עברית רגילה נשארת בלי שום `dir`.
 *
 * איזה טקסט נספר לכל בלוק:
 * - פסקה וכותרת: הטקסט שלהן.
 * - פריט ברשימה: רק הטקסט שלו עצמו, בלי רשימות מקוננות. "- Install\n  - התקנה" הוא פריט אנגלי עם תת-רשימה
 *   עברית; אם התת-רשימה הייתה נספרת, השורה "Install" הייתה מוצגת מימין לשמאל.
 * - רשימה וציטוט: כל הטקסט שבתוכם. רשימה שכולה באנגלית עוברת כולה ל-ltr, כולל ההזחה והתבליטים; רשימה מעורבת
 *   נשארת בכיוון של ההורה, וכל פריט בה מקבל כיוון משלו.
 *
 * **למה הכיוון של פריט נכתב על ה-`li` ולא על הפסקה שבתוכו:** ברשימה צפופה markdown-it מסמן את הפסקאות `hidden`
 * ולא מרנדר את התגית שלהן, ו-`dir` שנכתב עליהן היה נמחק בשקט. נבדק מול markdown-it 15.0.3:
 * `markTightParagraphs` ב-dist/markdown-it.mjs, ו-`renderToken` שמחזיר "" לטוקן עם `hidden`.
 *
 * "טקסט" הוא מה שהמשתמש רואה: טקסט רגיל, קוד בשורה, ו-alt של תמונה, כמו `renderInlineAsText` של markdown-it.
 * כתובת של קישור לא נספרת. תאי טבלה לא כאן: הם מקבלים `dir="auto"` מ-auto-dir.ts, וכל תא הוא שורה אחת.
 */

/** הכיוון של בלוק לפי התוכן שלו: עברית קובעת rtl, אחרת לטינית קובעת ltr, ובלי אותיות — אין החלטה. */
export function blockDirection(text: string): "rtl" | "ltr" | null {
  if (hasHebrew(text)) return "rtl";
  if (hasLatin(text)) return "ltr";
  return null;
}

/**
 * הכיוון של טקסט רגיל שמוצג בלי Markdown (הודעת המשתמש בשיחה): `rtl` כשיש בו עברית, ו-`auto` כשאין.
 * בטקסט בלי עברית `auto` בטוח: אין מה שיתהפך.
 */
export function plainTextDir(text: string): "rtl" | "auto" {
  return hasHebrew(text) ? "rtl" : "auto";
}

type Dir = "rtl" | "ltr";

const ROOT_DIR: Dir = "rtl";

function inlineText(children: Token[] | null): string {
  let out = "";
  for (const child of children ?? []) {
    if (child.type === "text" || child.type === "code_inline") out += child.content;
    else if (child.type === "image") out += inlineText(child.children);
    else if (child.type === "softbreak" || child.type === "hardbreak") out += " ";
  }
  return out;
}

/** האינדקס של טוקן הסגירה של בלוק שנפתח ב-open: הטוקן הראשון אחריו באותה רמה עם nesting -1. */
function closeIndex(tokens: Token[], open: number): number {
  const level = tokens[open].level;
  for (let j = open + 1; j < tokens.length; j++) {
    if (tokens[j].nesting === -1 && tokens[j].level === level) return j;
  }
  return tokens.length;
}

function ownText(tokens: Token[], i: number): string {
  const token = tokens[i];
  if (token.type === "paragraph_open" || token.type === "heading_open") {
    const inline = tokens[i + 1];
    return inline?.type === "inline" ? inlineText(inline.children) : "";
  }
  const end = closeIndex(tokens, i);
  // פריט ברשימה: הטוקן inline של פסקה ישירה שלו נמצא שתי רמות מתחת ל-li (li ← p ← inline)
  const onlyDirect = token.type === "list_item_open";
  let text = "";
  for (let j = i + 1; j < end; j++) {
    const t = tokens[j];
    if (t.type !== "inline") continue;
    if (onlyDirect && t.level !== token.level + 2) continue;
    text += inlineText(t.children) + " ";
  }
  return text;
}

const DIRECTED = new Set(["paragraph_open", "heading_open", "list_item_open", "bullet_list_open", "ordered_list_open", "blockquote_open"]);

function blockDir(state: StateCore) {
  const tokens = state.tokens;
  // הכיוון שבלוק פתוח מוריש לבלוקים שבתוכו. "other" — תא בטבלה עם dir="auto": הכיוון נקבע בדפדפן לפי התוכן
  const stack: Array<Dir | "other"> = [ROOT_DIR];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.nesting === -1) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (token.nesting !== 1) continue;
    const inherited = stack[stack.length - 1];
    const existing = token.attrGet("dir");
    if (existing !== null) {
      stack.push(existing === "rtl" || existing === "ltr" ? existing : "other");
      continue;
    }
    if (!DIRECTED.has(token.type)) {
      stack.push(inherited);
      continue;
    }
    const own = blockDirection(ownText(tokens, i));
    if (own && own !== inherited) token.attrSet("dir", own);
    stack.push(own ?? inherited);
  }
}

export function blockDirPlugin(md: MarkdownIt) {
  // אחרי כל כללי הליבה, כולל footnote_tail שמעביר את הערות השוליים לסוף ועוטף אותן בבלוקים משלו
  md.core.ruler.push("md_block_dir", blockDir);
}
