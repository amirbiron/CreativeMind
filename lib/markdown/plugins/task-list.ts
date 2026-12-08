import type { MarkdownIt, StateCore, Token } from "markdown-it";

/**
 * תוסף markdown-it לרשימות משימות (`- [ ]` / `- [x]`) — תיבת סימון שיודעת מאיזו שורה במקור היא באה.
 *
 * **למה לא markdown-it-task-lists, שבמדריך הרינדור.** כאן סימון ✓ בתצוגה מעדכן את המסמך עצמו (`[ ]` ← `[x]`),
 * ולכן כל תיבה צריכה להצביע על השורה שלה במקור. התוסף שבמדריך לא שומר את השורה, והמדריך עצמו מציין שאינדקס
 * סדרתי של תיבות "זז" כשמוסיפים פריט באמצע המסמך. השורה כן יציבה: היא `map[0]` של `list_item_open`. בנוסף,
 * התוסף ההוא שומר את ההגדרות במשתנים ברמת המודול (markdown-it-task-lists 2.1.1, index.js), כך שכל קריאה ל-`use`
 * משנה את כל המופעים.
 *
 * הזיהוי זהה לשלו: טוקן `inline` שלפניו `paragraph_open` ולפני כן `list_item_open`, והתוכן מתחיל ב-`[ ] `,
 * `[x] ` או `[X] `. הפלט כמו שלו עם `label: true` — `<label><input …> טקסט</label>`, כך שלחיצה על הטקסט מסמנת —
 * ועם אותן מחלקות: `task-list-item`, `contains-task-list`, `task-list-item-checkbox`.
 */

const TASK_RE = /^\[([ xX])\] /;

function findParent(tokens: Token[], index: number): number {
  const targetLevel = tokens[index].level - 1;
  for (let i = index - 1; i >= 0; i--) {
    if (tokens[i].level === targetLevel) return i;
  }
  return -1;
}

function addClass(token: Token, name: string) {
  const current = token.attrGet("class");
  token.attrSet("class", current ? String(current) + " " + name : name);
}

function taskLists(state: StateCore) {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline.type !== "inline" || tokens[i - 1].type !== "paragraph_open" || tokens[i - 2].type !== "list_item_open") continue;
    const match = TASK_RE.exec(inline.content);
    const first = inline.children?.[0];
    if (!match || !first || first.type !== "text" || !TASK_RE.test(first.content)) continue;
    const item = tokens[i - 2];
    if (!item.map) continue;

    first.content = first.content.slice(3);
    inline.content = inline.content.slice(3);

    const checkbox = new state.Token("task_checkbox", "input", 0);
    checkbox.meta = { checked: match[1] !== " ", line: item.map[0] };
    const labelOpen = new state.Token("task_label_open", "label", 1);
    const labelClose = new state.Token("task_label_close", "label", -1);
    inline.children = [labelOpen, checkbox, ...(inline.children ?? []), labelClose];

    addClass(item, "task-list-item");
    const parent = findParent(tokens, i - 2);
    if (parent >= 0 && !String(tokens[parent].attrGet("class") ?? "").includes("contains-task-list")) {
      addClass(tokens[parent], "contains-task-list");
    }
  }
}

export function taskListPlugin(md: MarkdownIt) {
  md.core.ruler.after("inline", "task_lists", taskLists);
  md.renderer.rules.task_checkbox = (tokens, idx) => {
    const meta = tokens[idx].meta as { checked: boolean; line: number };
    // בלי רווח אחרי התיבה: הטקסט כבר מתחיל ברווח שאחרי `[ ]` (נשאר אחרי slice(3)), כמו בתוסף המקורי
    return '<input type="checkbox" class="task-list-item-checkbox" data-task-line="' + meta.line + '"' +
      (meta.checked ? " checked" : "") + ">";
  };
  md.renderer.rules.task_label_open = () => "<label>";
  md.renderer.rules.task_label_close = () => "</label>";
}

// שורת פריט משימה: הזחה וסימני ציטוט, סימן רשימה (`-`, `*`, `+` או מספר עם `.`/`)`), רווח, ואז הסוגריים
const TASK_LINE_RE = /^([\s>]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])(\])/;

/**
 * מסמן או מבטל סימון של משימה בשורה `line` (מתחילה ב-0) במקור. מחזיר את המקור החדש, או `null` כשהשורה כבר
 * אינה פריט משימה — למשל כשהטקסט השתנה מאז הרינדור. ירידות שורה (`\n` או `\r\n`) נשמרות כמו שהן.
 */
export function setTaskChecked(source: string, line: number, checked: boolean): string | null {
  const lines = source.split("\n");
  if (!Number.isInteger(line) || line < 0 || line >= lines.length) return null;
  const match = TASK_LINE_RE.exec(lines[line]);
  if (!match) return null;
  lines[line] = match[1] + (checked ? "x" : " ") + match[3] + lines[line].slice(match[0].length);
  return lines.join("\n");
}
