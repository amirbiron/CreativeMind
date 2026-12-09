/*
 * בדיקות לכיוון של בלוקים בתשובות העוזר (lib/markdown/plugins/block-dir.ts) ולפרופיל `chat` של מנוע הרינדור.
 *     npm test        (או: node --test "tests/markdown/*.test.ts")
 * כאן נבדק ה-HTML שיוצא. הכיוון בפועל על המסך (איפה השורה מתחילה, התבליט, מובייל) נמדד בדפדפן:
 * tests/browser/chat-markdown.browser.mjs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown } from "../../lib/markdown/renderer.ts";
import { blockDirection, plainTextDir } from "../../lib/markdown/plugins/block-dir.ts";
import { hasLatin } from "../../lib/markdown/file-name.ts";

const chat = (src: string) => renderMarkdown(src, { profile: "chat" });

test("blockDirection: עברית קובעת rtl, בלעדיה לטינית קובעת ltr, ובלי אותיות אין החלטה", () => {
  assert.equal(blockDirection("CodeKeeper הוא כלי"), "rtl");
  assert.equal(blockDirection("Entirely English."), "ltr");
  assert.equal(blockDirection("12345 🙂 !!!"), null);
  assert.equal(blockDirection(""), null);
  // אות לטינית עם סימן (é) היא לטינית; ניקוד בלי אות עברית אינו עברית
  assert.equal(blockDirection("café"), "ltr");
  assert.equal(hasLatin("שלום"), false);
});

test("plainTextDir: הודעת משתמש — rtl כשיש עברית, auto כשאין", () => {
  assert.equal(plainTextDir("React הוא ספרייה"), "rtl");
  assert.equal(plainTextDir("hello world"), "auto");
  assert.equal(plainTextDir("12345"), "auto");
});

test("פסקאות וכותרות: שורה עברית שמתחילה באנגלית נשארת בלי dir, ובלוק שכולו באנגלית מקבל ltr", () => {
  const html = chat("CodeKeeper הוא כלי לשמירת קוד.\n\nThis paragraph is entirely in English.\n\n## Getting started\n\n## כותרת עם API\n\n12345 🙂");
  assert.match(html, /<p>CodeKeeper הוא כלי לשמירת קוד\.<\/p>/);
  assert.match(html, /<p dir="ltr">This paragraph is entirely in English\.<\/p>/);
  assert.match(html, /<h2 dir="ltr">Getting started<\/h2>/);
  assert.match(html, /<h2>כותרת עם API<\/h2>/);
  assert.match(html, /<p>12345 🙂<\/p>/);
});

test("רשימה צפופה: הכיוון על ה-li (הפסקה שבתוכו לא מרונדרת), ורשימה מעורבת נשארת בכיוון של ההורה", () => {
  const html = chat("- Install the app\n- התקנה של **CLI** מהטרמינל\n- React הוא ספרייה");
  assert.match(html, /<ul>\n<li dir="ltr">Install the app<\/li>\n<li>התקנה של <strong>CLI<\/strong> מהטרמינל<\/li>\n<li>React הוא ספרייה<\/li>/);
});

test("רשימה שכולה באנגלית: הכיוון על הרשימה, והפריטים יורשים", () => {
  assert.match(chat("1. One\n2. Two"), /<ol dir="ltr">\n<li>One<\/li>\n<li>Two<\/li>\n<\/ol>/);
});

test("פריט אנגלי עם תת-רשימה עברית: הפריט לפי הטקסט שלו בלבד, והתת-רשימה מקבלת rtl במפורש", () => {
  const html = chat("- English parent\n  - תת פריט בעברית\n- פריט עברי");
  assert.match(html, /<li dir="ltr">English parent\n<ul dir="rtl">\n<li>תת פריט בעברית<\/li>/);
  assert.match(html, /<li>פריט עברי<\/li>/);
});

test("רשימה רווחת: פסקה באנגלית בתוך פריט עברי מקבלת כיוון משלה", () => {
  const html = chat("- פסקה ראשונה בפריט\n\n  Second paragraph in English.\n\n- עוד פריט");
  assert.match(html, /<li>\n<p>פסקה ראשונה בפריט<\/p>\n<p dir="ltr">Second paragraph in English\.<\/p>/);
});

test("ציטוט: כולו באנגלית — ltr; מעורב — לפי ההורה, והפסקה האנגלית לבד", () => {
  assert.match(chat("> Quote in English"), /<blockquote dir="ltr">\n<p>Quote in English<\/p>/);
  assert.match(chat("> ציטוט\n>\n> English line"), /<blockquote>\n<p>ציטוט<\/p>\n<p dir="ltr">English line<\/p>/);
});

test("מה נספר כטקסט: כתובת של קישור לא, alt של תמונה כן, וקוד בשורה כן", () => {
  // הטקסט שמוצג באנגלית; הכתובת בעברית לא הופכת את הפסקה ל-rtl
  assert.match(chat("[read more](https://דוגמה.co.il)"), /<p dir="ltr"><a /);
  assert.match(chat("![תמונה של חתול](cat.png)"), /<p><img /);
  assert.match(chat("`npm install`"), /<p dir="ltr"><code dir="auto">npm install<\/code><\/p>/);
});

test("פרופיל chat: בלי עוגנים ותוכן עניינים, והערות שוליים עם קידומת לפי המסמך", () => {
  const html = renderMarkdown("## כותרת\n\n[[toc]]\n\nטקסט[^1]\n\n[^1]: הערה", { profile: "chat", docId: "msg-7" });
  assert.match(html, /<h2>כותרת<\/h2>/);
  assert.doesNotMatch(html, /header-anchor|table-of-contents/);
  assert.match(html, /href="#fn-msg-7-1" id="fnref-msg-7-1"/);
  assert.match(html, /<li id="fn-msg-7-1" class="footnote-item">/);
});

test("פרופיל document לא השתנה: אין dir על בלוקים, והעוגנים במקומם", () => {
  const html = renderMarkdown("This paragraph is entirely in English.\n\n## Getting started");
  assert.match(html, /<p>This paragraph is entirely in English\.<\/p>/);
  assert.match(html, /<h2 id="getting-started" tabindex="-1">Getting started <a class="header-anchor"/);
});

test("פרופיל chat: HTML גולמי לא עובר, וקישור javascript: לא נוצר", () => {
  const html = chat('<script>alert(1)</script>\n\n[x](javascript:alert(1)) <img src=x onerror=alert(1)>');
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /href="javascript:/);
});
