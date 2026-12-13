/*
 * בדיקות לניקוי ה-HTML וה-CSS של ה-Slide Designer (lib/studio/design/sanitize.ts) ולבידוד הכיווני (lib/studio/design/bidi.ts). הועברו
 * מהניסוי (tests/sanitize.test.mjs בענף claude/presentation-v2-ad-test) עם אותן טענות, כדי שהקוד שהועבר ייבדק בדיוק כמו שנבדק שם.
 *     npm test        (או: node --test tests/studio/design-sanitize.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeCss, sanitizeHtml, scopeSelector, sanitizeTokens } from "../../lib/studio/design/sanitize.ts";
import { splitRuns } from "../../lib/studio/design/bidi.ts";

test("CSS של שקופית מוצמד לשקופית שלה בלבד", () => {
  assert.equal(scopeSelector(".num", "sl_1", ["s-stat"]), 'section[data-slide="sl_1"] .num');
  assert.equal(scopeSelector(".s-stat .num", "sl_1", ["s-stat"]), 'section[data-slide="sl_1"].s-stat .num');
  assert.equal(scopeSelector(".slide", "sl_1", []), 'section[data-slide="sl_1"].slide');
  assert.equal(scopeSelector("section.slide > h1", "sl_1", []), 'section[data-slide="sl_1"].slide > h1');
  assert.equal(scopeSelector(":root", "sl_1", []), 'section[data-slide="sl_1"]');
  assert.equal(scopeSelector("body .x", "sl_1", []), 'section[data-slide="sl_1"] .x');
  const r = sanitizeCss(".a, .s-x .b { color: red }", { scope: "sl_9", sectionClasses: ["s-x"] });
  assert.match(r.css, /section\[data-slide="sl_9"\] \.a, section\[data-slide="sl_9"\]\.s-x \.b/);
});

test("CSS אסור נדחה ומדווח", () => {
  const r = sanitizeCss(`@import "x.css"; .a{background:url(http://e/x.png);color:red} .b{position:fixed} .c{width:expression(1)} .d{font-family:Comic Sans MS}`);
  const why = r.violations.map((v) => ("why" in v ? v.why : "")).join("|");
  for (const w of ["@import", "url(", "position: fixed", "expression(", "font-family"]) assert.ok(why.includes(w), w);
  assert.ok(!/url\(|fixed|expression|@import|Comic/.test(r.css));
  assert.match(r.css, /color:red/);
});

test("escape ב-CSS דוחה את כל הגיליון (נכשל סגור)", () => {
  const r = sanitizeCss(".a{background:u\\72l(http://e/x)}");
  assert.equal(r.css, "");
  assert.ok(r.violations.length);
});

test("HTML בתוך CSS — כמו </style> שבורח מהגיליון — דוחה את כל הגיליון", () => {
  const r = sanitizeCss(".a{color:red}</style><script>alert(1)</script>");
  assert.equal(r.css, "");
  assert.ok(r.violations.some((v) => "why" in v && /HTML inside CSS/.test(v.why)));
});

test("HTML: סקריפט, handlers, קישורים, foreignObject ו-src חיצוני מוסרים; הניב והטקסט נשארים", () => {
  const html = `<section class="slide" data-slide="sl_1" dir="rtl"><h1 data-el="t" data-bind="title" data-fit="shrink:44">טקסט</h1><script>alert(1)</script><img src="http://evil/x.png" onerror="x()" data-asset="a"><a href="javascript:x()">x</a><svg><foreignObject><div>x</div></foreignObject><use href="http://evil/s.svg#a"/><text>t</text><rect fill="url(http://evil/p)" width="1" height="1"/></svg></section>`;
  const r = sanitizeHtml(html, "model");
  assert.ok(!/script|onerror|href|foreignObject|<use|<text|evil|<a\b/.test(r.html), r.html);
  assert.match(r.html, /data-fit="shrink:44"/);
  assert.match(r.html, /dir="rtl"/);
  assert.match(r.html, />טקסט</);
  const fin = sanitizeHtml(`<img data-asset="a" src="data:image/jpeg;base64,AAAA">`, "final");
  assert.match(fin.html, /src="data:image\/jpeg;base64,AAAA"/);
  const fin2 = sanitizeHtml(`<img data-asset="a" src="data:image/svg+xml;base64,AAAA">`, "final");
  assert.ok(!/src=/.test(fin2.html));
  // ב-"model" גם data: URL לא עובר — רק הקוד שלנו מזריק תמונה, אחרי ההרכבה
  assert.ok(!/src=/.test(sanitizeHtml(`<img data-asset="a" src="data:image/png;base64,AAAA">`, "model").html));
});

test("תג שנחסם נמחק עם התוכן שלו: הטקסט שבתוך <a> או <foreignObject> לא נשאר כטקסט (KEEP_CONTENT: false)", () => {
  const r = sanitizeHtml(`<section data-slide="sl_1"><p>גלוי</p><a href="https://evil.example">לחצו כאן</a><svg><foreignObject><div>טקסט מוסתר</div></foreignObject></svg></section>`);
  assert.match(r.html, />גלוי</);
  assert.ok(!r.html.includes("לחצו כאן") && !r.html.includes("טקסט מוסתר"), r.html);
});

test("טוקנים: ערך שיכול לשבור CSS או גופן מחוץ לרשימה נדחים", () => {
  const r = sanitizeTokens({ "--c-bg": "#fff", "--c-x": "red;}body{display:none", "--f-display": "Comic Sans", "--f-text": "Heebo", bad: "#000" });
  assert.deepEqual(Object.keys(r.tokens).sort(), ["--c-bg", "--f-text"]);
  assert.equal(r.violations.length, 3);
});

test("בידוד דו-כיווני: קטעים לטיניים ומספריים", () => {
  const iso = (t: string) => splitRuns(t).filter((p) => p.isolate).map((p) => p.text);
  assert.deepEqual(iso("ROI ב-6 חודשים"), ["ROI", "6"]);
  assert.deepEqual(iso("עונים לכל הודעת WhatsApp, גם ב-23:00"), ["WhatsApp", "23:00"]);
  assert.deepEqual(iso("₪1,250,000 בשנה"), ["₪1,250,000"]);
  assert.deepEqual(iso("Make או Zapier"), ["Make", "Zapier"]);
  // רווח מצטרף לבידוד רק אחרי אות לטינית, כמו בטקסט רגיל
  assert.deepEqual(iso("רבעון 4, 2025"), ["4", "2025"]);
  assert.deepEqual(iso("שלבים 1, 2, 3"), ["1", "2", "3"]);
  assert.deepEqual(iso("היעד: Q4 2026"), ["Q4 2026"]);
  assert.deepEqual(iso("חבילת 4G LTE"), ["4G LTE"]);
});

test("CSS לא יוצר טקסט: content רק ריק (החלטה אחרי ה-Spike)", () => {
  const r = sanitizeCss(`.a::before{content:counter(step)} .b::before{content:"01"} .c::after{content:attr(data-x)} .d::before{content:''} .e::after{content:none} .f::before{content:""!important}`);
  const rejected = r.violations.filter((v) => "why" in v && /generated text/.test(v.why)).map((v) => ("selector" in v ? v.selector : undefined));
  assert.deepEqual(rejected, [".a::before", ".b::before", ".c::after"]);
  assert.match(r.css, /\.d::before\{content:''\}/);
  assert.match(r.css, /\.e::after\{content:none\}/);
  assert.match(r.css, /\.f::before\{content:""!important\}/);
});

// תגיות מבנה סמנטיות הן מכולות כמו div, ו-xmlns על svg אינו פעיל ב-HTML — שתיהן ברשימות הבטוחות של DOMPurify עצמו (הניסוי ב-Gemini)
test("HTML: header, ‏footer ו-aside נשארים עם הטקסט שלהם, ו-xmlns על svg אינו הפרה", () => {
  const r = sanitizeHtml(`<section class="slide" data-slide="sl_1"><header class="h"><h1>כותרת</h1></header><aside>הערת צד</aside><footer>מקור</footer><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg><script>alert(1)</script></section>`);
  assert.match(r.html, /<header class="h"><h1>כותרת<\/h1><\/header>/);
  assert.match(r.html, /<aside>הערת צד<\/aside>/);
  assert.match(r.html, /<footer>מקור<\/footer>/);
  assert.ok(!/script|alert/.test(r.html), "script must still be removed");
  assert.deepEqual(r.violations.filter((v) => /xmlns|header|footer|aside/.test(JSON.stringify(v))), []);
});
