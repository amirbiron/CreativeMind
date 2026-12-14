/*
 * בדיקות לכיוון האמנותי (lib/studio/design/direction.ts) ולעיצוב שנשמר (lib/studio/design/design.ts): מה עובר ומה נדחה, הניקוי של
 * פלט המעצב, וניקוי חוזר של מה שהדפדפן שולח בשמירה. שלב 3ב: הבעיות שהדפדפן שולח לתיקון (parseFixIssues), והמועמד שנבנה מהתשובה
 * של המעצב במצב תיקון (buildFixCandidate).
 *     npm test        (או: node --test tests/studio/design.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withOutlineIds, type DeckOutlineInput } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { contrastRatio, directionHash, validateDirection, type Direction } from "../../lib/studio/design/direction.ts";
import { DESIGN_LIMITS, buildDesign, buildFixCandidate, imageSlots, missingTexts, parseFixIssues, slideTexts, validateStoredDesign } from "../../lib/studio/design/design.ts";
import { FIX_LIMITS } from "../../lib/studio/design/types.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const deck = withOutlineIds(JSON.parse(readFileSync(root + "tests/fixtures/deck-outline.json", "utf8")) as DeckOutlineInput);
// כיוון אמנותי בצורה של הכרטיס (art-director@1), עם השדות שהקוד נשען עליהם
const DIRECTION = {
  name_he: "פנקס הקלייה", concept_he: "פנקס עבודה של קולה, עם רישומי טמפרטורה", rationale_he: "הקהל שכונתי",
  alternatives: [{ name_he: "א", concept_he: "א" }, { name_he: "ב", concept_he: "ב" }],
  palette: { background: "#F7F2E9", text: "#2B2118", text_muted: "#6B5B4B", accent: "#A63D1F" },
  type: { display_font: "Frank Ruhl Libre", text_font: "Heebo", scale: { display: 120, title: 64, body: 34, caption: 24 } },
  tokens: { "--c-bg": "#F7F2E9", "--c-text": "#2B2118", "--c-accent": "#A63D1F", "--f-display": "Frank Ruhl Libre", "--f-text": "Heebo" },
};
const changed = (edit: (d: Record<string, any>) => void) => { const d = structuredClone(DIRECTION) as Record<string, any>; edit(d); return d; }; // eslint-disable-line @typescript-eslint/no-explicit-any

test("validateDirection: כיוון תקין עובר, והשדות התיאוריים נשמרים כמו שהם", () => {
  const r = validateDirection(DIRECTION);
  assert.equal(r.ok, true);
  assert.ok(r.ok && r.direction.rationale_he === "הקהל שכונתי" && Array.isArray(r.direction.alternatives));
});

test("validateDirection: טוקן שלא עובר את הניקוי מוסר, עם הערה; הכיוון עדיין תקין", () => {
  const r = validateDirection(changed((d) => { d.tokens["--c-x"] = "red;}body{display:none"; d.tokens["--f-display"] = "Comic Sans"; }));
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(r.ok && !("--c-x" in r.direction.tokens) && !("--f-display" in r.direction.tokens) && r.direction.tokens["--f-text"] === "Heebo");
  assert.ok(r.ok && r.warnings.length === 1 && r.warnings[0].includes("2"));
});

test("validateDirection: גופן מחוץ לרשימה, צבע שאינו hex, שדה חסר או ענק — נדחים, וטיפוס אחר לא זורק", () => {
  const bad = (d: unknown, what: RegExp) => { const r = validateDirection(d); assert.ok(!r.ok && r.problems.some((p) => what.test(p)), JSON.stringify(r)); };
  bad(changed((d) => { d.type.display_font = "Comic Sans MS"; }), /type\.display_font/);
  bad(changed((d) => { d.type.text_font = ["Heebo"]; }), /type\.text_font/);
  bad(changed((d) => { d.palette.accent = "red"; }), /palette\.accent/);
  bad(changed((d) => { d.palette.surface = "url(x)"; }), /palette\.surface/);
  bad(changed((d) => { delete d.name_he; }), /name_he/);
  bad(changed((d) => { d.tokens = { bad: "#000" }; }), /tokens/);
  bad(changed((d) => { d.motif = "א".repeat(40_000); }), /characters, at most/);
  bad(null, /expected an object/);
  bad([], /expected an object/);
});

test("directionHash: אותו כיוון — אותו hash, בלי תלות בסדר המפתחות; שינוי — hash אחר", () => {
  const a = (validateDirection(DIRECTION) as { direction: Direction }).direction;
  const reordered = Object.fromEntries(Object.entries(a).reverse()) as Direction;
  assert.equal(directionHash(reordered), directionHash(a));
  assert.notEqual(directionHash({ ...a, name_he: "אחר" }), directionHash(a));
});

const direction = (validateDirection(DIRECTION) as { direction: Direction }).direction;
const [s1, s2, s3] = deck.slides;
const designerOutput = () => ({
  css: ".slide{background:var(--c-bg)} .t{font-family:var(--f-display)}",
  slides: [
    { id: s1.id, html: `<section class="slide s-open" data-slide="${s1.id}" dir="rtl"><h1 class="t">${s1.title}</h1><script>alert(1)</script></section>`, css: ".s-open .t{color:red} .t{background:url(http://evil/x)}", intent_he: "כותרת לבד" },
    { id: s2.id, html: `<section class="slide" data-slide="${s2.id}" dir="rtl"><p>נתון</p></section>`, css: "" },
    { id: "לא-במצגת", html: "<section>x</section>", css: "" },
  ],
});

test("buildDesign: HTML ו-CSS עוברים ניקוי, CSS של שקופית מוצמד לשקופית, ושקופית שלא במצגת לא נשמרת", () => {
  const { design, warnings } = buildDesign(designerOutput(), deck, direction);
  const one = design.slides[s1.id];
  assert.ok(!one.html.includes("script") && one.html.includes(s1.title), one.html);
  assert.match(one.css, new RegExp(`section\\[data-slide="${s1.id}"\\]\\.s-open \\.t\\{color:red\\}`), "s-open הוא ה-section עצמו");
  assert.doesNotMatch(one.css, /url\(/);
  assert.equal(one.intent_he, "כותרת לבד");
  assert.deepEqual(Object.keys(design.slides).sort(), [s1.id, s2.id].sort());
  assert.equal(design.slides[s1.id].content_hash, slideContentHash(s1));
  assert.equal(design.direction_hash, directionHash(direction));
  assert.ok(warnings.some((w) => w === "שקופית 3 לא עוצבה."), JSON.stringify(warnings));
  assert.ok(warnings.some((w) => /הוסרו/.test(w)), "מה שהוסר בניקוי מדווח");
  void s3;
});

test("buildDesign: שקופית שחורגת מהתקרה לא נשמרת ומדווחת; פלט שאינו { css, slides } זורק", () => {
  const out = designerOutput();
  out.slides[1].html = `<section data-slide="${s2.id}">${"א".repeat(DESIGN_LIMITS.slideHtmlChars)}</section>`;
  const { design, warnings } = buildDesign(out, deck, direction);
  assert.ok(!(s2.id in design.slides) && warnings.some((w) => /שקופיות 2, 3 לא עוצבו/.test(w)), JSON.stringify(warnings));
  assert.throws(() => buildDesign({ slides: [] }, deck, direction), /invalid design/);
  assert.throws(() => buildDesign("טקסט", deck, direction), /invalid design/);
});

test("validateStoredDesign: עיצוב שנבנה בשרת חוזר בדיוק כמו שהוא (ניקוי חוזר לא משנה פלט נקי)", () => {
  const { design } = buildDesign(designerOutput(), deck, direction);
  assert.deepEqual(validateStoredDesign(structuredClone(design), deck.slides.map((s) => s.id)), design);
});

test("validateStoredDesign: מה שהדפדפן שינה — סקריפט, שקופית זרה, hash של כיוון — לא עובר כמו שהוא", () => {
  const { design } = buildDesign(designerOutput(), deck, direction);
  const tampered = structuredClone(design) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  tampered.slides[s1.id].html += "<img src=x onerror=alert(1)><script>alert(2)</script>";
  tampered.slides[s1.id].css += " .x{background:url(http://evil)}";
  tampered.slides["99999999-9999-4999-8999-999999999999"] = { html: "<p>זר</p>", css: "", content_hash: "a".repeat(64) };
  tampered.direction_hash = "b".repeat(64);
  const out = validateStoredDesign(tampered, deck.slides.map((s) => s.id));
  assert.ok(out, "הצורה תקינה — העיצוב נשמר אחרי ניקוי");
  assert.ok(out && !/onerror|script|evil/.test(out.slides[s1.id].html + out.slides[s1.id].css), JSON.stringify(out?.slides[s1.id]));
  assert.ok(out && !("99999999-9999-4999-8999-999999999999" in out.slides), "שקופית שלא במצגת לא נשמרת");
  assert.equal(out?.direction_hash, directionHash(direction), "ה-hash של הכיוון מחושב בשרת, לא נלקח מהדפדפן");
});

test("validateStoredDesign: צורה לא תקינה — null (השמירה נדחית)", () => {
  const { design } = buildDesign(designerOutput(), deck, direction);
  const ids = deck.slides.map((s) => s.id);
  const bad = (edit: (d: Record<string, any>) => void) => { const d = structuredClone(design) as unknown as Record<string, any>; edit(d); return validateStoredDesign(d, ids); }; // eslint-disable-line @typescript-eslint/no-explicit-any
  assert.equal(bad((d) => { d.v = 2; }), null, "גרסה לא מוכרת");
  assert.equal(bad((d) => { d.slides[s1.id].content_hash = "x"; }), null, "content_hash לא תקין");
  assert.equal(bad((d) => { d.direction.type.display_font = "Comic Sans MS"; }), null, "כיוון לא תקין");
  assert.equal(bad((d) => { d.slides[s1.id].html = "א".repeat(DESIGN_LIMITS.slideHtmlChars + 1); }), null, "HTML ארוך מהתקרה");
  assert.equal(validateStoredDesign(null, ids), null);
});

test("contrastRatio: ערכים ידועים של WCAG — שחור על לבן 21, ‎#767676 על לבן 4.54 (האפור הבהיר ביותר שעובר 4.5), ‎#777 על לבן 4.48; סימטרי; ערך שאינו hex — null", () => {
  const r = (a: unknown, b: unknown) => { const x = contrastRatio(a, b); return x === null ? null : Math.round(x * 100) / 100; };
  assert.equal(r("#000000", "#FFFFFF"), 21);
  assert.equal(r("#767676", "#ffffff"), 4.54);
  assert.equal(r("#777", "#fff"), 4.48);
  assert.equal(r("#fff", "#000"), r("#000", "#fff"));
  assert.equal(contrastRatio("red", "#fff"), null);
  assert.equal(contrastRatio("#ffffff80", "#fff"), null);
  assert.equal(contrastRatio(null, "#fff"), null);
});

test("slideTexts: הכותרת וכל שדה ופריט, לפי הסדר; בגרף — המסקנה והמקור, בלי התוויות של הנקודות (הקוד מצייר אותן)", () => {
  assert.deepEqual(slideTexts(s1), ["השכונה צריכה מקום לשבת בו", "אין היום ברחוב מקום פתוח לפני שמונה בבוקר", "קלייה במקום", "פתוח משש"]);
  assert.deepEqual(slideTexts(s2), ["הקלייה במקום היא הסיבה לבוא", "[נתון: מספר הלקוחות בבוקר]", "לקוחות בבוקר", "יש להשלים"]);
  assert.deepEqual(slideTexts(s3), ["שלושה צעדים עד הפתיחה", "שיפוץ", "רישוי", "עד סוף החודש", "פתיחה"]);
  const withData = withOutlineIds({ ...deck, slides: [{ ...s1, blocks: [
    { type: "data", unit: "יחידות", series: [{ label: "מכירות", points: [{ label: "חנויות", value: 3 }, { label: "אתר", value: 1 }] }], source: "דוחות", takeaway: "החנויות מובילות" },
    { type: "quote", text: "חזרתי לקנות", attribution: "לקוחה" },
  ] }] } as DeckOutlineInput).slides[0];
  assert.deepEqual(slideTexts(withData), ["השכונה צריכה מקום לשבת בו", "החנויות מובילות", "דוחות", "חזרתי לקנות", "לקוחה"]);
});

test("missingTexts: רווחים ושבירות שורה מאוחדים; ניסוח שונה, טקסט חסר וטקסט מוסתר (hidden) נתפסים", () => {
  const good = `<section class="slide" dir="rtl"><h1>השכונה צריכה\n   מקום לשבת בו</h1><p>אין היום ברחוב מקום פתוח לפני שמונה בבוקר</p><ul><li>קלייה במקום</li><li>פתוח משש</li></ul></section>`;
  assert.deepEqual(missingTexts(s1, good), []);
  assert.deepEqual(missingTexts(s1, good.replace("קלייה במקום", "קלייה בבית")), ["קלייה במקום"]);
  assert.deepEqual(missingTexts(s1, good.replace("<li>פתוח משש</li>", "")), ["פתוח משש"]);
  assert.deepEqual(missingTexts(s1, good.replace("<li>פתוח משש</li>", "<li hidden>פתוח משש</li>")), ["פתוח משש"]);
});

test("imageSlots: הערך של data-asset בכל img, לפי הסדר; img בלי data-asset — מחרוזת ריקה", () => {
  assert.deepEqual(imageSlots(`<section><img data-asset="a1" data-focus="0.5,0.5"><div><img alt=""></div></section>`), ["a1", ""]);
  assert.deepEqual(imageSlots(`<section><p>בלי תמונות</p></section>`), []);
});

test("buildDesign: missing ו-removed — אותו דבר כמו ההערות, כנתונים (בשביל ערכת הבדיקות)", () => {
  const { warnings, missing, removed } = buildDesign(designerOutput(), deck, direction);
  assert.deepEqual(missing, [3]);
  assert.ok(removed >= 2, `script ו-url — לפחות שניים, היו ${removed}`);
  assert.ok(warnings.some((w) => w.includes(String(removed))), JSON.stringify(warnings));
  const clean = buildDesign({ css: "", slides: deck.slides.map((s) => ({ id: s.id, html: `<section><h1>${s.title}</h1></section>`, css: "" })) }, deck, direction);
  assert.deepEqual([clean.missing, clean.removed, clean.warnings], [[], 0, []]);
});

// התיקון (שלב 3ב)
test("parseFixIssues: בקשה תקינה עוברת כמו שהיא; אלמנט ופירוט ריקים לא נשמרים", () => {
  const ids = deck.slides.map((s) => s.id);
  const raw = [
    { slide_id: s1.id, checks: [{ check: "overflow", element: "title" }, { check: "content-missing", detail: s1.title }] },
    { slide_id: s3.id, checks: [{ check: "not-designed", element: "", detail: "" }] },
  ];
  assert.deepEqual(parseFixIssues(raw, ids), [raw[0], { slide_id: s3.id, checks: [{ check: "not-designed" }] }]);
  // העיצוב מחדש (שלב 5): שקופית שנערכה אחרי העיצוב נשלחת עם הבדיקה stale — הכפתור "עיצוב מחדש" (redesignIssues)
  const redesign = [{ slide_id: s1.id, checks: [{ check: "stale" }] }, { slide_id: s3.id, checks: [{ check: "not-designed" }] }];
  assert.deepEqual(parseFixIssues(redesign, ids), redesign, "stale ו-not-designed — הבקשה של העיצוב מחדש");
});

test("parseFixIssues: מה שהדפדפן לא אמור לשלוח — null (400), וטיפוס אחר לא זורק", () => {
  const ids = deck.slides.map((s) => s.id);
  const one = (checks: unknown, slide_id: unknown = s1.id) => parseFixIssues([{ slide_id, checks }], ids);
  assert.equal(parseFixIssues([], ids), null, "רשימה ריקה");
  assert.equal(parseFixIssues({ slide_id: s1.id }, ids), null, "לא רשימה");
  assert.equal(parseFixIssues(deck.slides.concat(deck.slides).map((s) => ({ slide_id: s.id, checks: [{ check: "overflow" }] })), ids), null, "יותר בקשות משקופיות");
  assert.equal(parseFixIssues([{ slide_id: s1.id, checks: [{ check: "overflow" }] }, { slide_id: s1.id, checks: [{ check: "clipped" }] }], ids), null, "אותה שקופית פעמיים");
  assert.equal(one([{ check: "overflow" }], "99999999-9999-4999-8999-999999999999"), null, "שקופית שלא במצגת");
  assert.equal(one([{ check: "overflow; drop table" }]), null, "בדיקה שאינה ברשימה");
  assert.equal(one([{ check: ["overflow"] }]), null, "בדיקה שאינה מחרוזת");
  assert.equal(one([]), null, "שקופית בלי בדיקות");
  assert.equal(one(Array.from({ length: FIX_LIMITS.checksPerSlide + 1 }, () => ({ check: "overflow" }))), null, "יותר מדי בדיקות");
  assert.equal(one([{ check: "overflow", element: "x".repeat(FIX_LIMITS.elementChars + 1) }]), null, "אלמנט ארוך מהתקרה — סירוב, לא חיתוך");
  assert.equal(one([{ check: "overflow", detail: "א".repeat(FIX_LIMITS.detailChars + 1) }]), null, "פירוט ארוך מהתקרה");
  assert.equal(one([{ check: "overflow", detail: 5 }]), null, "פירוט שאינו מחרוזת");
  assert.ok(one(Array.from({ length: FIX_LIMITS.checksPerSlide }, () => ({ check: "overflow" }))), "בדיוק בתקרה — עובר");
  assert.equal(parseFixIssues(null, ids), null);
  assert.equal(parseFixIssues([null], ids), null);
});

test("buildFixCandidate: רק השקופיות שסומנו מוחלפות, אחרי ניקוי ועם טביעת האצבע של התוכן; CSS משותף ושקופית שלא סומנה — לא נכנסים", () => {
  const { design } = buildDesign(designerOutput(), deck, direction);
  const raw = {
    css: ".slide{display:none}",
    slides: [
      { id: s1.id, html: `<section class="slide" data-slide="${s1.id}" dir="rtl"><h1>${s1.title}</h1><img src=x onerror=alert(1)></section>`, css: ".x{color:blue}", intent_he: "מתוקן" },
      { id: s2.id, html: `<section class="slide" data-slide="${s2.id}" dir="rtl"><p>שינוי שלא ביקשו</p></section>`, css: "" },
      { id: s1.id, html: "<section>כפילות</section>", css: "" },
    ],
  };
  const r = buildFixCandidate(raw, deck, design, [s1.id, s3.id]);
  assert.deepEqual(r.replaced, [s1.id], "s3 סומנה ולא חזרה — לא מוחלפת; s2 חזרה ולא סומנה — לא נכנסת");
  assert.equal(r.design.css, design.css, "הגיליון המשותף נעול");
  assert.deepEqual(r.design.slides[s2.id], design.slides[s2.id]);
  const fixed = r.design.slides[s1.id];
  assert.ok(fixed.html.includes(s1.title) && !/onerror|כפילות/.test(fixed.html), fixed.html);
  assert.match(fixed.css, new RegExp(`section\\[data-slide="${s1.id}"\\] \\.x\\{color:blue\\}`), "ה-CSS מוצמד לשקופית");
  assert.equal(fixed.content_hash, slideContentHash(s1));
  assert.equal(fixed.intent_he, "מתוקן");
  assert.ok(r.removed >= 1, "מה שהוסר בניקוי נספר");
  assert.equal(r.design.direction_hash, design.direction_hash);
});

test("buildFixCandidate: שקופית ריקה או חורגת מהתקרה לא מוחלפת; שקופית שלא עוצבה מקבלת עיצוב; פלט שאינו { slides } זורק", () => {
  const { design } = buildDesign(designerOutput(), deck, direction);
  assert.ok(!(s3.id in design.slides), "s3 לא עוצבה בעיצוב הראשון");
  const r = buildFixCandidate({ slides: [
    { id: s1.id, html: "   ", css: "" },
    { id: s2.id, html: `<section data-slide="${s2.id}">${"א".repeat(DESIGN_LIMITS.slideHtmlChars)}</section>`, css: "" },
    { id: s3.id, html: `<section class="slide" data-slide="${s3.id}" dir="rtl"><h1>${s3.title}</h1></section>`, css: "" },
  ] }, deck, design, [s1.id, s2.id, s3.id]);
  assert.deepEqual(r.replaced, [s3.id]);
  assert.deepEqual(r.design.slides[s1.id], design.slides[s1.id]);
  assert.equal(r.design.slides[s3.id].content_hash, slideContentHash(s3));
  assert.throws(() => buildFixCandidate({ css: "" }, deck, design, [s1.id]), /invalid fix/);
  assert.throws(() => buildFixCandidate("טקסט", deck, design, [s1.id]), /invalid fix/);
});

test("התקרות חלות על מה שנשמר, אחרי הניקוי וההצמדה לשקופית: CSS שעובר את התקרה רק לפני ההצמדה לא נשמר — ולא הופך את כל העיצוב ללא תקין", () => {
  let css = "";
  for (let i = 0; css.length < DESIGN_LIMITS.slideCssChars - 20; i++) css += `.a${i}{color:red}`;
  const html = `<section class="slide" data-slide="${s1.id}" dir="rtl"><h1>${s1.title}</h1></section>`;
  const ids = deck.slides.map((s) => s.id);
  const built = buildDesign({ css: "", slides: [{ id: s1.id, html, css }, { id: s2.id, html: `<section data-slide="${s2.id}"><p>x</p></section>`, css: "" }] }, deck, direction);
  assert.ok(!(s1.id in built.design.slides) && built.missing.includes(1), "השקופית לא נשמרה, ומדווחת כלא מעוצבת");
  assert.ok(validateStoredDesign(structuredClone(built.design), ids), "שאר העיצוב תקין בהצגה ובשמירה");
  const cand = buildFixCandidate({ slides: [{ id: s1.id, html, css }] }, deck, built.design, [s1.id]);
  assert.deepEqual(cand.replaced, [], "במועמד — לא מוחלפת");
  assert.ok(validateStoredDesign(structuredClone(cand.design), ids));
  const tampered = structuredClone(built.design) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  tampered.slides[s2.id].css = css;
  assert.equal(validateStoredDesign(tampered, ids), null, "מהדפדפן: CSS שמתארך בהצמדה מעבר לתקרה — נדחה, ולא נשמר ארוך מהתקרה");
});
