/**
 * פעולות העריכה של סרגל הכלים, כפונקציות טהורות: מקבלות את הטקסט ואת הבחירה, ומחזירות איזה טווח להחליף, במה,
 * ומה לבחור אחר כך. העורך מחיל את התוצאה דרך `insertText`, כך שביטול (Ctrl+Z) מחזיר אותה.
 */

export type Selection = { start: number; end: number };
export type Edit = { start: number; end: number; text: string; selectStart: number; selectEnd: number };

/** עוטף את הבחירה בסימן (`**`, `_`, `` ` ``, `==`, `~~`). בלי בחירה — מכניס דוגמה ובוחר אותה. */
export function wrapSelection(value: string, sel: Selection, marker: string, placeholder: string): Edit {
  const selected = value.slice(sel.start, sel.end);
  // רווחים בקצוות נשארים מחוץ לסימן: `** טקסט **` אינו הדגשה ב-Markdown
  const lead = selected.match(/^\s*/)?.[0] ?? "";
  const trail = selected.slice(lead.length).match(/\s*$/)?.[0] ?? "";
  const core = selected.slice(lead.length, selected.length - trail.length) || placeholder;
  const text = lead + marker + core + marker + trail;
  const selectStart = sel.start + lead.length + marker.length;
  return { start: sel.start, end: sel.end, text, selectStart, selectEnd: selectStart + core.length };
}

function lineBounds(value: string, sel: Selection) {
  const start = value.lastIndexOf("\n", sel.start - 1) + 1;
  const endBreak = value.indexOf("\n", sel.end > sel.start && value[sel.end - 1] === "\n" ? sel.end - 1 : sel.end);
  const end = endBreak < 0 ? value.length : endBreak;
  return { start, end };
}

/**
 * מוסיף תחילית לכל שורה בבחירה (`## `, `- `, `1. `, `- [ ] `, `> `), או מסיר אותה כשכל השורות כבר מתחילות בה.
 * תחילית של כותרת מחליפה כותרת קיימת ברמה אחרת.
 */
export function prefixLines(value: string, sel: Selection, kind: "heading" | "bullet" | "numbered" | "task" | "quote"): Edit {
  const { start, end } = lineBounds(value, sel);
  const lines = value.slice(start, end).split("\n");
  const patterns: Record<typeof kind, RegExp> = {
    heading: /^#{1,6} /,
    bullet: /^[-*+] (?!\[[ xX]\] )/,
    numbered: /^\d+[.)] /,
    task: /^[-*+] \[[ xX]\] /,
    quote: /^> ?/,
  };
  const pattern = patterns[kind];
  const all = lines.every((line) => !line.trim() || pattern.test(line));
  const next = lines.map((line, i) => {
    if (!line.trim()) return line;
    if (all) return line.replace(pattern, "");
    const bare = kind === "heading" ? line.replace(/^#{1,6} /, "") : line;
    switch (kind) {
      case "heading": return "## " + bare;
      case "bullet": return "- " + bare;
      case "numbered": return i + 1 + ". " + bare;
      case "task": return "- [ ] " + bare;
      case "quote": return "> " + bare;
    }
  });
  const text = next.join("\n");
  return { start, end, text, selectStart: start, selectEnd: start + text.length };
}

/** בלוק שמתחיל בשורה משלו, עם שורה ריקה לפניו ואחריו כשצריך. `select` הוא הטווח בתוך הבלוק שייבחר. */
function insertBlock(value: string, sel: Selection, block: string, select: [number, number]): Edit {
  const before = value.slice(0, sel.start);
  const after = value.slice(sel.end);
  const pre = before === "" ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const post = after === "" || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const text = pre + block + post;
  const base = sel.start + pre.length;
  return { start: sel.start, end: sel.end, text, selectStart: base + select[0], selectEnd: base + select[1] };
}

/** בלוק קוד סביב הבחירה. בלי בחירה — בלוק ריק עם הסמן בתוכו. */
export function codeBlock(value: string, sel: Selection): Edit {
  const selected = value.slice(sel.start, sel.end).replace(/\n$/, "");
  const block = "```\n" + selected + "\n```";
  return insertBlock(value, sel, block, [4, 4 + selected.length]);
}

/** טבלה של שתי עמודות. הכותרת הראשונה נבחרת, כדי שאפשר יהיה להקליד מיד. */
export function table(value: string, sel: Selection): Edit {
  const block = "| כותרת | כותרת |\n|---|---|\n| תא | תא |";
  return insertBlock(value, sel, block, [2, 7]);
}

export function horizontalRule(value: string, sel: Selection): Edit {
  return insertBlock(value, sel, "---", [3, 3]);
}

/** קישור: הטקסט המסומן הופך לטקסט של הקישור, והכתובת נבחרת. */
export function link(value: string, sel: Selection): Edit {
  const label = value.slice(sel.start, sel.end) || "טקסט הקישור";
  const url = "https://";
  const text = "[" + label + "](" + url + ")";
  const selectStart = sel.start + label.length + 3;
  return { start: sel.start, end: sel.end, text, selectStart, selectEnd: selectStart + url.length };
}
