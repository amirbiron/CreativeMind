/*
 * בדיקות לפונקציות הטהורות של מנוע ה-Markdown ושל סרגל העריכה — בלי דפדפן. Node מריץ TypeScript ישירות:
 *     npm test        (או: node --test "tests/markdown/*.test.ts")
 * המקרים לקוחים מ"מדריך-תצוגת-Markdown-RTL.md" ב-Ck: כל אחד מהם נמדד שם בכרומיום מול CodeBot.
 * מה שתלוי ב-DOM (עטיפות, הדגשה, כיוון בפועל על המסך) נמדד בדפדפן: tests/browser/documents.browser.mjs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { codeDir, fileNameParts, fileNameDir, hasHebrew } from "../../lib/markdown/file-name.ts";
import {
  fenceOpening, hasExplicitLanguageName, hebrewTokenRanges, innerFences, isHebrewMajority,
} from "../../lib/markdown/rtl-code.ts";
import { slugifyHeadingId } from "../../lib/markdown/slugify.ts";
import { setTaskChecked } from "../../lib/markdown/plugins/task-list.ts";
import { renderMarkdown } from "../../lib/markdown/renderer.ts";

test("שם קובץ: מתי מפרקים לשם ולסיומת (סעיף 6)", () => {
  assert.deepEqual(fileNameParts("מדריך-תצוגת-Markdown-RTL.md"), { stem: "מדריך-תצוגת-Markdown-RTL", extension: "md" });
  assert.deepEqual(fileNameParts("Report-דוח-Q3.md"), { stem: "Report-דוח-Q3", extension: "md" });
  // נגמר בעברית — כבר תקין; בלי עברית; נתיב; נקודה נוספת אחרי העברית
  assert.equal(fileNameParts("ערכות.md"), null);
  assert.equal(fileNameParts("README.md"), null);
  assert.equal(fileNameParts("docs/מדריך-RTL.md"), null);
  assert.equal(fileNameParts("דוח.tar.gz"), null);
});

test("קוד בשורה: rtl רק לשם קובץ עם עברית", () => {
  assert.equal(codeDir("--flag"), "auto");
  assert.equal(codeDir("foo()"), "auto");
  assert.equal(codeDir("הפניות-שלא-חלו.md"), "rtl");
  assert.equal(codeDir("pdf-עברי-ל-markdown-אפיון-גרסה-ראשונה.md"), "rtl");
  // פקודה עם הודעה בעברית היא קוד משמאל לימין; נתיב אינו שם קובץ
  assert.equal(codeDir('git commit -m "הודעה"'), "auto");
  assert.equal(codeDir("src/קובץ.md"), "auto");
  assert.equal(fileNameDir("_draft.md"), "auto");
  assert.equal(fileNameDir("טיוטה.md"), "rtl");
  assert.equal(hasHebrew("abc"), false);
});

test("בלוק עברי: הסף הוא 'גדול מ-30%', לא רוב (סעיף 4)", () => {
  assert.equal(isHebrewMajority("שלב 1: מתקינים את החבילה"), true);
  assert.equal(isHebrewMajority("const x = 1;"), false);
  // 31% עברית מול 69% לטינית — מתהפך
  assert.equal(isHebrewMajority("א".repeat(31) + "a".repeat(69)), true);
  assert.equal(isHebrewMajority("א".repeat(30) + "a".repeat(70)), false);
  // ספרות ופיסוק לא נספרים
  assert.equal(isHebrewMajority("12345 !!! ---"), false);
});

test("שם שפה: רגיש לרישיות, תחילית, וגבול שמכיר כל כתב", () => {
  assert.equal(hasExplicitLanguageName("python"), true);
  assert.equal(hasExplicitLanguageName("text"), false);
  assert.equal(hasExplicitLanguageName("md"), false);
  assert.equal(hasExplicitLanguageName("Text"), true);
  assert.equal(hasExplicitLanguageName("text,"), false);
  assert.equal(hasExplicitLanguageName("texture"), true);
  // אות עברית אחרי השם אינה גבול: mdעברית הוא שם אחר
  assert.equal(hasExplicitLanguageName("mdעברית"), true);
});

test("גדר: כלל CommonMark כמו ב-markdown-it", () => {
  assert.deepEqual(fenceOpening("```python"), { marker: "`", length: 3, lang: "python" });
  assert.deepEqual(fenceOpening("    ~~~~ js extra"), { marker: "~", length: 4, lang: "js" });
  assert.equal(fenceOpening("``"), null);
  // בגדר של גרשיים השארית אינה מכילה גרש (דוגמה 145)
  assert.equal(fenceOpening("``` aa ```"), null);
});

test("קוד פנימי בבלוק עברי: דוגמת python עוברת ל-ltr, ההסבר נשאר (סעיף 5)", () => {
  const text = "הסבר בעברית לפני הדוגמה:\n```python\ndef foo():\n    return 1\n```\nסוף ההסבר";
  assert.deepEqual(innerFences(text), [
    { ltr: false, from: 0, to: 1 },
    { ltr: true, from: 1, to: 5 },
    { ltr: false, from: 5, to: 6 },
  ]);
  // גדר בלי שם שפה שהתוכן שלה עברי היא טקסט, ונשארת עם כיוון הבלוק
  assert.deepEqual(innerFences("לפני\n```\nשורה בעברית\n```\nאחרי"), [{ ltr: false, from: 0, to: 5 }]);
});

test("קוד פנימי: ליניארי גם בשורה עם אלפי רווחים", () => {
  const started = performance.now();
  innerFences("```" + " ".repeat(20000) + "x\n" + "א".repeat(1000));
  assert.ok(performance.now() - started < 200);
});

test("עברית בהערה: הגוף בלבד, ומילה בודדת לא נעטפת", () => {
  const comment = "// הצורה המינימלית של צומת hast שהתוסף צריך";
  const [range] = hebrewTokenRanges(comment, false);
  assert.equal(comment.slice(range.start, range.end), "הצורה המינימלית של צומת hast שהתוסף צריך");
  assert.deepEqual(hebrewTokenRanges("ערך", true), []);
  const str = 'f"✅ הקובץ {name} נשמר"';
  const [s] = hebrewTokenRanges(str, true);
  assert.equal(str.slice(s.start, s.end), "✅ הקובץ {name} נשמר");
});

test("עוגן עברי: ניקוד יורד (סעיף 9)", () => {
  assert.equal(slugifyHeadingId("כותרת עם ניקוד: שָׁלוֹם"), "כותרת-עם-ניקוד-שלום");
  assert.equal(slugifyHeadingId("!!!"), "section");
});

test("סימון משימה מעדכן את השורה במקור", () => {
  const src = "# משימות\r\n- [ ] ראשונה\r\n  2. [x] שנייה\r\n> - [ ] בציטוט";
  assert.equal(setTaskChecked(src, 1, true), "# משימות\r\n- [x] ראשונה\r\n  2. [x] שנייה\r\n> - [ ] בציטוט");
  assert.equal(setTaskChecked(src, 2, false), "# משימות\r\n- [ ] ראשונה\r\n  2. [ ] שנייה\r\n> - [ ] בציטוט");
  assert.equal(setTaskChecked(src, 3, true), "# משימות\r\n- [ ] ראשונה\r\n  2. [x] שנייה\r\n> - [x] בציטוט");
  // השורה כבר אינה משימה, או מחוץ לטווח
  assert.equal(setTaskChecked(src, 0, true), null);
  assert.equal(setTaskChecked(src, 9, true), null);
});

test("הרינדור: dir על קוד בשורה ועל תאים, שורת מקור על משימות, עוגנים ובלוקים", () => {
  const html = renderMarkdown([
    "# כותרת עם ניקוד: שָׁלוֹם",
    "",
    "פסקה עם `--flag` ושם `מדריך-תצוגת-Markdown-RTL.md`.",
    "",
    "- [ ] משימה פתוחה",
    "- [x] משימה סגורה",
    "",
    "| שם | ערך |",
    "|---|---:|",
    "| שפה | C++ |",
    "",
    "::: warning",
    "זהירות",
    ":::",
    "",
    "::: details לחצו כאן",
    "מוסתר",
    ":::",
    "",
    "==מרקר== ו-~~מחוק~~, קובץ readme.md וקישור https://example.com",
  ].join("\n"));
  assert.match(html, /<h1 id="כותרת-עם-ניקוד-שלום" tabindex="-1">/);
  assert.match(html, /<a class="header-anchor" href="#כותרת-עם-ניקוד-שלום" aria-hidden="true">¶<\/a>/);
  assert.match(html, /<code dir="auto">--flag<\/code>/);
  assert.match(html, /<code dir="rtl">מדריך-תצוגת-Markdown-RTL\.<bdi>md<\/bdi><\/code>/);
  assert.match(html, /<ul class="contains-task-list">/);
  assert.match(html, /<li class="task-list-item"><label><input type="checkbox" class="task-list-item-checkbox" data-task-line="4"> משימה פתוחה<\/label>/);
  assert.match(html, /data-task-line="5" checked>/);
  assert.match(html, /<th dir="auto">שם<\/th>/);
  assert.match(html, /<td style="text-align:right" dir="auto">C\+\+<\/td>/);
  assert.match(html, /<div class="admonition admonition-warning admonition-tone-warning"><div class="admonition-title"><svg[^>]*>.*<\/svg><span>אזהרה<\/span>/s);
  assert.match(html, /<details class="markdown-details"><summary class="markdown-summary">לחצו כאן<\/summary>/);
  assert.match(html, /<mark>מרקר<\/mark>/);
  assert.match(html, /<s>מחוק<\/s>/);
  // ב-markdown-it 15 אין קישורים עמומים: שם קובץ לא הופך לקישור, וכתובת עם פרוטוקול כן — בלשונית חדשה
  assert.doesNotMatch(html, /href="http:\/\/readme\.md"/);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">/);
});

test("הרינדור: HTML גולמי לא עובר, וקישור javascript: לא נוצר", () => {
  const html = renderMarkdown('<script>alert(1)</script>\n\n[x](javascript:alert(1)) <img src=x onerror=alert(1)>');
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /href="javascript:/);
});

test("עוגנים כפולים מקבלים -1 בכל רינדור מחדש, ותוכן העניינים מפנה אליהם", () => {
  const src = "[[toc]]\n\n## סעיף\n\n## סעיף";
  for (let i = 0; i < 2; i++) {
    const html = renderMarkdown(src);
    assert.match(html, /<h2 id="סעיף" tabindex="-1">/);
    assert.match(html, /<h2 id="סעיף-1" tabindex="-1">/);
    assert.match(html, /href="#סעיף-1"/);
  }
});

test("סרגל העריכה: עטיפה, תחיליות ובלוקים", async () => {
  const { wrapSelection, prefixLines, codeBlock, link } = await import("../../lib/documents/format.ts");
  // רווחים בקצוות הבחירה נשארים מחוץ לסימן — `** טקסט **` אינו הדגשה
  const w = wrapSelection("שלום עולם ", { start: 5, end: 10 }, "**", "x");
  assert.equal(w.text, "**עולם** ");
  assert.equal("שלום עולם ".slice(0, w.start) + w.text, "שלום **עולם** ");
  // בלי בחירה: דוגמה, והיא נבחרת
  const e = wrapSelection("", { start: 0, end: 0 }, "_", "טקסט נטוי");
  assert.equal(e.text.slice(e.selectStart, e.selectEnd), "טקסט נטוי");
  // תחילית לכל השורות, והסרה כשכולן כבר מתחילות בה
  const lines = "א\nב";
  const on = prefixLines(lines, { start: 0, end: 3 }, "task");
  assert.equal(on.text, "- [ ] א\n- [ ] ב");
  const off = prefixLines(on.text, { start: 0, end: on.text.length }, "task");
  assert.equal(off.text, "א\nב");
  // כפתור הכותרת הוא מתג: על שורה שכבר כותרת (בכל רמה) הוא מסיר אותה
  assert.equal(prefixLines("### כותרת", { start: 0, end: 0 }, "heading").text, "כותרת");
  // ובבחירה מעורבת, כותרת ברמה אחרת מוחלפת ולא נערמת (`## ### א`)
  assert.equal(prefixLines("### א\nב", { start: 0, end: 7 }, "heading").text, "## א\n## ב");
  // בלוק קוד מתחיל בשורה משלו, עם שורה ריקה לפניו
  const cb = codeBlock("טקסט", { start: 4, end: 4 });
  assert.equal(cb.text, "\n\n```\n\n```");
  const l = link("ראו כאן", { start: 4, end: 7 });
  assert.equal(l.text, "[כאן](https://)");
});
