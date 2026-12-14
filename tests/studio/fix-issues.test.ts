/*
 * בדיקות לתיקון האוטומטי בעורך (lib/studio/design/fix-issues.ts, שלב 3ב): מה נשלח לתיקון (fixIssues) — ושהשרת מקבל אותו כמו שהוא
 * (parseFixIssues) — ואיזו שקופית מהמועמד מתקבלת (acceptFix). ובדיקת התקרה: השקופית עם הכי הרבה טקסט שהתוכן מתיר, כשכל הטקסט חסר,
 * עדיין נכנסת בתקרת הפירוט (FIX_LIMITS) — אם OUTLINE_LIMITS יגדלו, הבדיקה הזו נופלת לפני שבקשת תיקון תקינה נדחית בייצור. שלב 5: מה
 * שהכפתור "עיצוב מחדש" שולח (redesignIssues), גם מהממצאים האמיתיים של ההרכבה אחרי עריכה והוספה של שקופית.
 *     npm test        (או: node --test tests/studio/fix-issues.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OUTLINE_LIMITS, withOutlineIds, type DeckOutlineInput } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { assembleDeck } from "../../lib/studio/design/assemble.ts";
import { parseFixIssues, slideTexts } from "../../lib/studio/design/design.ts";
import { acceptFix, fixIssues, redesignIssues } from "../../lib/studio/design/fix-issues.ts";
import { newSlide } from "../../lib/studio/outline-edit.ts";
import type { MeasureReport, SlideMeasure, TextMeasure } from "../../lib/studio/design/measure-report.ts";
import { FIX_LIMITS, type DeckDesign, type SlideFinding } from "../../lib/studio/design/types.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const deck = withOutlineIds(JSON.parse(readFileSync(root + "tests/fixtures/deck-outline.json", "utf8")) as DeckOutlineInput);
const ids = deck.slides.map((s) => s.id);
const [s1, s2, s3] = ids;

// דוח מדידה מדומה: טקסט תקין, ו-bad מסמן בו פגמים
function text(id: string, bad: Partial<Pick<TextMeasure, "overflow" | "clipped" | "outOfBounds">> & { contrast?: boolean; font?: boolean } = {}): TextMeasure {
  return {
    id, tag: "p", text: "x", box: null, textBox: null, inkBox: null, fontSize: 40, fontWeight: "400",
    overflow: !!bad.overflow, clipped: !!bad.clipped, outOfBounds: !!bad.outOfBounds,
    contrast: bad.contrast ? { status: "fail", ratio: 2.1, need: 4.5 } : { status: "pass", ratio: 9, need: 4.5 },
    font: { family: "Heebo", loaded: !bad.font, faces: 1 },
  };
}
// shown — הטקסט שהשקופית מציגה; ברירת המחדל: כל הטקסט של השקופית במצגת (slideTexts), כלומר שום דבר לא מוסתר
const slide = (id: string, texts: TextMeasure[] = [text("t")], overlaps: SlideMeasure["overlaps"] = [], shown?: string): SlideMeasure =>
  ({ id, texts, overlaps, bleed: [], shown: shown ?? slideTexts(deck.slides.find((s) => s.id === id) ?? deck.slides[0]).join(" ") });
const report = (...slides: SlideMeasure[]): MeasureReport => ({ slides, fonts: [] });

test("fixIssues: הממצאים של השרת ואחריהם הפגמים מהמדידה, עם האלמנט והפירוט; שקופית נקייה לא נשלחת", () => {
  const findings: Record<string, SlideFinding[]> = { [s2]: [{ check: "content-missing", detail: "לקוחות בבוקר" }], [s3]: [{ check: "not-designed" }] };
  const r = report(slide(s1, [text("title", { overflow: true, contrast: true })], [{ a: "title", b: "lead", area: 1200 }]), slide(s2), slide(s3, []));
  assert.deepEqual(fixIssues(deck, findings, r), [
    { slide_id: s1, checks: [{ check: "overflow", element: "title" }, { check: "contrast", element: "title", detail: "2.1 < 4.5" }, { check: "overlap", element: "title × lead", detail: "1200px²" }] },
    { slide_id: s2, checks: [{ check: "content-missing", detail: "לקוחות בבוקר" }] },
    { slide_id: s3, checks: [{ check: "not-designed" }] },
  ]);
  assert.deepEqual(fixIssues(deck, {}, report(slide(s1), slide(s2), slide(s3))), [], "בלי פגם — אין תיקון");
});

test("fixIssues: שקופית שנערכה אחרי העיצוב (stale) לא נשלחת — גם כשיש בה פגם מדידה", () => {
  const findings: Record<string, SlideFinding[]> = { [s1]: [{ check: "stale" }] };
  assert.deepEqual(fixIssues(deck, findings, report(slide(s1, [text("t", { clipped: true })]))), []);
});

test("fixIssues: הבקשה נבנית בתוך התקרות של השרת — עד 50 בדיקות (השרת קודם), אלמנט ארוך בלי ההצבעה; והשרת מקבל אותה כמו שהיא", () => {
  const many = Array.from({ length: 40 }, (_, i) => text(`t${i}`, { overflow: true, clipped: true }));
  const long = "x".repeat(FIX_LIMITS.elementChars + 1);
  const findings: Record<string, SlideFinding[]> = { [s1]: [{ check: "unknown-asset", detail: "hero" }] };
  const issues = fixIssues(deck, findings, report(slide(s1, [text(long, { outOfBounds: true }), ...many])));
  assert.equal(issues[0].checks.length, FIX_LIMITS.checksPerSlide);
  assert.deepEqual(issues[0].checks[0], { check: "unknown-asset", detail: "hero" }, "הממצאים של השרת קודם");
  assert.deepEqual(issues[0].checks[1], { check: "out-of-bounds" }, "אלמנט ארוך מהתקרה — הבדיקה נשלחת בלי ההצבעה");
  assert.deepEqual(parseFixIssues(issues, ids), issues, "השרת מקבל בדיוק את מה שהעורך בונה");
});

test("התקרה של הפירוט: השקופית עם הכי הרבה טקסט ש-OUTLINE_LIMITS מתירים, כשכל הטקסט חסר — הפירוט נכנס, והבקשה עוברת בשרת", () => {
  const L = OUTLINE_LIMITS;
  const t = (n: number) => `${"מילה ".repeat(n)}`.trim();
  const comparison = () => ({
    type: "comparison" as const,
    columns: Array.from({ length: L.comparisonColumns.max }, () => ({ label: t(30), items: Array.from({ length: L.comparisonItems.max }, () => ({ text: t(90) })) })),
    verdict: t(90),
  });
  const big = withOutlineIds({ ...deck, slides: [{ ...deck.slides[0], title: t(30), blocks: Array.from({ length: L.blocks.max }, comparison) }] } as DeckOutlineInput);
  const only = big.slides[0];
  // העיצוב בלי אף טקסט מהתוכן (ההרכבה צריכה מהכיוון רק את הטוקנים)
  const design = {
    v: 1, direction: { tokens: {} }, direction_hash: "0".repeat(64), css: "",
    slides: { [only.id]: { html: `<section class="slide" data-slide="${only.id}" dir="rtl"><p>אחר</p></section>`, css: "", content_hash: slideContentHash(only) } },
  } as unknown as DeckDesign;
  const missing = assembleDeck({ deck: big, design, images: new Map() }).findings[only.id];
  const detail = missing?.find((f) => f.check === "content-missing")?.detail ?? "";
  assert.equal(detail.split(" · ").length, 1 + L.blocks.max * (L.comparisonColumns.max * (1 + L.comparisonItems.max) + 1), "כל הטקסטים חסרים");
  assert.ok(detail.length <= FIX_LIMITS.detailChars, `הפירוט (${detail.length}) בתוך התקרה (${FIX_LIMITS.detailChars})`);
  const issues = fixIssues(big, { [only.id]: missing }, report(slide(only.id)));
  assert.equal(issues[0].checks[0].detail, detail, "הפירוט נשלח כולו");
  assert.ok(parseFixIssues(issues, [only.id]));
});

test("redesignIssues: שקופיות שנערכו אחרי העיצוב ושעוד לא עוצבו, בסדר של המצגת ובדיקה אחת לכל אחת; פגם אחר לא נשלח", () => {
  const findings: Record<string, SlideFinding[]> = {
    [s3]: [{ check: "not-designed" }], [s1]: [{ check: "stale" }, { check: "content-missing", detail: "x" }], [s2]: [{ check: "content-missing", detail: "y" }],
  };
  assert.deepEqual(redesignIssues(deck, findings), [{ slide_id: s1, checks: [{ check: "stale" }] }, { slide_id: s3, checks: [{ check: "not-designed" }] }]);
  assert.deepEqual(redesignIssues(deck, { [s1]: [{ check: "stale" }, { check: "not-designed" }] }), [{ slide_id: s1, checks: [{ check: "not-designed" }] }], "שתיהן — לא עוצבה");
  assert.deepEqual(redesignIssues(deck, {}), [], "אין מה לעצב מחדש");
});

test("redesignIssues מהממצאים של ההרכבה: שקופית שנערכה אחרי העיצוב ושקופית שנוספה — והשרת מקבל את הבקשה כמו שהיא", () => {
  // עיצוב לכל השקופיות, עם טביעת האצבע של התוכן כשעוצבו (ההרכבה צריכה מהכיוון רק את הטוקנים)
  const design = {
    v: 1, direction: { tokens: {} }, direction_hash: "0".repeat(64), css: "",
    slides: Object.fromEntries(deck.slides.map((s) => [s.id, { html: `<section class="slide" data-slide="${s.id}" dir="rtl"><p>x</p></section>`, css: "", content_hash: slideContentHash(s) }])),
  } as unknown as DeckDesign;
  const added = newSlide();
  const edited = { ...deck, slides: [{ ...deck.slides[0], title: "כותרת אחרת" }, deck.slides[1], added, ...deck.slides.slice(2)] };
  const issues = redesignIssues(edited, assembleDeck({ deck: edited, design, images: new Map() }).findings);
  assert.deepEqual(issues, [{ slide_id: s1, checks: [{ check: "stale" }] }, { slide_id: added.id, checks: [{ check: "not-designed" }] }]);
  assert.deepEqual(parseFixIssues(issues, edited.slides.map((s) => s.id)), issues);
});

test("acceptFix: מתקבלת רק שקופית שחזרה, בלי ממצא ובלי פגם במדידה; שלא נמדדה — לא", () => {
  const findings: Record<string, SlideFinding[]> = { [s2]: [{ check: "content-missing", detail: "x" }] };
  const r = report(slide(s1), slide(s2), slide(s3, [text("t", { font: true })]));
  assert.deepEqual(acceptFix(deck, [s1, s2, s3], [s1, s2, s3], findings, r), { accepted: [s1], rejected: [s2, s3] }, "s2 — טקסט חסר; s3 — גופן שלא נטען");
  assert.deepEqual(acceptFix(deck, [s1], [], {}, r), { accepted: [], rejected: [s1] }, "לא חזרה מהתיקון");
  assert.deepEqual(acceptFix(deck, [s1], [s1], {}, report()), { accepted: [], rejected: [s1] }, "לא בדוח — אי אפשר לדעת");
});

test("acceptFix: טקסט שכתוב ב-HTML אבל לא מוצג בדפדפן (הוסתר ב-CSS) — השקופית לא מתקבלת, גם בלי ממצא ובלי פגם", () => {
  const [first, ...rest] = slideTexts(deck.slides[0]);
  const hidden = report(slide(s1, [text("t")], [], rest.join(" ")));
  assert.deepEqual(acceptFix(deck, [s1], [s1], {}, hidden), { accepted: [], rejected: [s1] }, `הכותרת ("${first}") לא מוצגת`);
  const spaced = report(slide(s1, [text("t")], [], slideTexts(deck.slides[0]).map((t) => t.replace(/ /g, "\n  ")).join("")));
  assert.deepEqual(acceptFix(deck, [s1], [s1], {}, spaced).accepted, [s1], "רווחים ושבירות שורה לא הופכים טקסט ל\"לא מוצג\"");
});
