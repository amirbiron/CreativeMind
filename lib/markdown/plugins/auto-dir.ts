import type { MarkdownIt, StateCore } from "markdown-it";
import { codeDir, fileNameParts, type FileNameParts } from "../file-name.ts";

/**
 * תוסף markdown-it: כל קוד בתוך שורה וכל תא בטבלה מקבלים `dir`, כדי שהכיוון שלהם ייקבע לפי התוכן שלהם ולא לפי
 * העמוד העברי. בלי זה `--flag` מוצג `flag--`, `foo()` מוצג `()foo`, ובטבלה `C++` מוצג `++C`.
 *
 * הועבר מ-CodeBot (webapp/static/js/md-auto-dir-plugin.js, commit 09b8055). ההסבר המלא במדריך ה-RTL, סעיפים 6–7:
 *
 * - תא בטבלה: `dir="auto"`. היישור שלו לפי הכיוון שנקבע לו הוא `text-align: start` ב-CSS של המסמך.
 * - קוד בשורה: `dir` לפי `codeDir` — `rtl` לשם קובץ עם עברית, `auto` לכל קוד אחר. שם ש-`fileNameParts` מפרק
 *   נכתב עם הסיומת ב-`<bdi>`, והיא עוברת לקצה השמאלי.
 *
 * **בלי CSS:** לאלמנט עם `dir` הדפדפן נותן `unicode-bidi: isolate` מגיליון הסגנון שלו. ומאותה סיבה כלל CSS שמצהיר
 * `direction` על אותו אלמנט גובר על התכונה בשקט — ולכן אסור לכתוב `direction` על קוד בשורה או על תאים.
 *
 * כלל ליבה שרץ אחרי כל כללי הליבה, ולכן אחרי `inline`, שבו נוצרים הטוקנים של קוד בשורה. כלל הרינדור של
 * `code_inline` שהתוסף מתקין קורא ל-`renderAttrs`, אחרת `dir` שנכתב על הטוקן היה נמחק בשקט.
 * נבדק מול markdown-it 15.0.3: `default_rules.code_inline` ב-dist/markdown-it.mjs קורא ל-`slf.renderAttrs(token)`.
 */

const CELL_OPEN_TYPES = ["th_open", "td_open"];

function autoDir(state: StateCore) {
  for (const token of state.tokens) {
    if (CELL_OPEN_TYPES.includes(token.type)) {
      token.attrSet("dir", "auto");
    } else if (token.type === "inline" && token.children) {
      for (const child of token.children) {
        if (child.type !== "code_inline") continue;
        const parts = fileNameParts(child.content);
        child.attrSet("dir", codeDir(child.content));
        if (parts) child.meta = { ...(child.meta ?? {}), fileName: parts };
      }
    }
  }
}

export function autoDirPlugin(md: MarkdownIt) {
  md.core.ruler.push("md_auto_dir", autoDir);
  const renderCode = md.renderer.rules.code_inline;
  md.renderer.rules.code_inline = (tokens, idx, options, env, slf) => {
    const token = tokens[idx];
    const parts = token.meta?.fileName as FileNameParts | undefined;
    if (!parts) {
      if (renderCode) return renderCode(tokens, idx, options, env, slf);
      return "<code" + slf.renderAttrs(token) + ">" + md.utils.escapeHtml(token.content) + "</code>";
    }
    return "<code" + slf.renderAttrs(token) + ">" + md.utils.escapeHtml(parts.stem) + ".<bdi>" +
      md.utils.escapeHtml(parts.extension) + "</bdi></code>";
  };
}
