/**
 * הורדת קובץ מהדפדפן, ושם הקובץ. נפרד מ-export.ts כדי שעמוד שרק מוריד Markdown לא יטען את מנוע הרינדור.
 */

/** שם קובץ: בלי התווים שמערכות קבצים אוסרות, ועם הסיומת. */
export function fileNameFor(title: string, extension: "md" | "html"): string {
  const base = (title || "מסמך")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.(md|markdown|html?)$/i, "") || "מסמך";
  return Array.from(base).slice(0, 120).join("") + "." + extension;
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // הדפדפן מתחיל את ההורדה מה-URL באופן אסינכרוני — משחררים אותו רק אחרי שהיא התחילה
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadMarkdown(title: string, content: string) {
  downloadBlob(new Blob([content], { type: "text/markdown;charset=utf-8" }), fileNameFor(title, "md"));
}
