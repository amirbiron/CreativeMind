/*
 * בדיקות לגרף מבלוק נתונים (lib/studio/design/chart.ts). מועברות מהניסוי (tests/chart.test.mjs בענף claude/presentation-v2-ad-test);
 * הבדיקה של data-el לא בטוח עוברת דרך ההרכבה, ב-tests/studio/assemble.test.ts.
 *     npm test        (או: node --test tests/studio/chart.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderChart, type DataBlock } from "../../lib/studio/design/chart.ts";
import { domWindow } from "../../lib/studio/design/sanitize.ts";

const doc = domWindow.document;
const block: DataBlock = {
  type: "data", id: "b_aaaaaa", unit: "דולר", source: "דוגמה", takeaway: "עלייה",
  series: [{ id: "i_s", label: "ARR", points: [{ id: "i_1", label: "רבעון 1", value: 390000 }, { id: "i_2", label: "רבעון 2", value: 680400 }, { id: "i_3", label: "רבעון 3", value: 2.25 }] }],
};
const fig = () => { const f = doc.createElement("figure"); f.setAttribute("data-el", "ch"); return f; };

test("מספרים בפורמט עברי: מפריד אלפים, ספרה אחת אחרי הנקודה", () => {
  const f = fig();
  renderChart(doc, f, block, { type: "column" }, "section");
  assert.deepEqual([...f.querySelectorAll(".cm-val")].map((v) => v.textContent), ["390,000", "680,400", "2.3"]);
});

test("ארבעת סוגי הגרף מהכרטיס נתמכים, בלי ממצא; סוג לא מוכר — עמודות, עם ממצא", () => {
  for (const type of ["column", "bar", "line", "donut"]) {
    const f = fig();
    const r = renderChart(doc, f, block, { type, highlight: ["i_2"] }, `section[data-slide="sl_x"]`);
    assert.ok(f.querySelector(`.cm-${type}`), type);
    assert.deepEqual(r.findings, [], type);
  }
  const f = fig();
  const r = renderChart(doc, f, block, { type: "pie" }, "section");
  assert.ok(f.querySelector(".cm-column") && r.findings.includes("unknown-type"));
});

test("קו: לא ממוין, ומיקום התוויות ב-CSS עם מספרים בלבד ובסלקטור של השקופית", () => {
  const f = fig();
  const r = renderChart(doc, f, block, { type: "line", sort: "desc" }, `section[data-slide="sl_x"]`);
  assert.deepEqual(r.findings, ["sort-ignored"]);
  assert.deepEqual([...f.querySelectorAll(".cm-xl .cm-lab")].map((l) => l.textContent), ["רבעון 1", "רבעון 2", "רבעון 3"]);
  for (const line of r.css.split("\n")) assert.match(line, /^section\[data-slide="sl_x"\] \[data-el="ch~pv~i_\d"\]\{left:calc\(-?[\d.]+% - 120px\);top:calc\(-?[\d.]+% - 52px\)\}$/);
});

test("עמודות ממוינות מהגבוה, והנקודה המודגשת מסומנת; הערך לא בצבע ההדגשה (רק הצורה)", () => {
  const f = fig();
  renderChart(doc, f, block, { type: "column", sort: "desc", highlight: ["i_2"] }, "section");
  assert.deepEqual([...f.querySelectorAll(".cm-lab")].map((l) => l.textContent), ["רבעון 2", "רבעון 1", "רבעון 3"]);
  assert.equal(f.querySelectorAll(".cm-hl").length, 1);
  assert.equal(f.querySelector(".cm-hl .cm-lab")?.textContent, "רבעון 2");
});

const withValues = (values: number[]): DataBlock => ({ ...block, series: [{ ...block.series[0], points: values.map((value, i) => ({ id: `i_${i + 1}`, label: `נקודה ${i + 1}`, value })) }] });
const rects = (f: Element) => [...f.querySelectorAll("rect")].map((r) => Object.fromEntries(["x", "y", "width", "height"].map((a) => [a, Number(r.getAttribute(a))])));

test("ערכים שליליים: הטווח כולל את האפס, וכל צורה נמתחת מקו האפס לכיוון שלה — ולא באורך אפס", () => {
  const f = fig();
  renderChart(doc, f, withValues([30, -10]), { type: "column" }, "section");
  // הטווח 40 (מ-‎−10 עד 30); קו האפס ב-25% מלמטה. 30 — מעל הקו, ‎−10 — מתחתיו
  assert.deepEqual(rects(f).map((r) => [r.y, r.height]), [[0, 75], [75, 25]]);
  const g = fig();
  renderChart(doc, g, withValues([30, -10]), { type: "bar" }, "section");
  // RTL: המרחק מהקצה הימני. קו האפס 25% מימין; 30 — שמאלה ממנו, ‎−10 — ימינה ממנו
  assert.deepEqual(rects(g).map((r) => [r.x, r.width]), [[0, 75], [75, 25]]);
  const h = fig();
  renderChart(doc, h, withValues([50, 100]), { type: "column" }, "section");
  assert.deepEqual(rects(h).map((r) => [r.y, r.height]), [[50, 50], [0, 100]], "נתונים חיוביים בלבד — כמו בניסוי (value / max)");
});

test("טבעת עם ערך שלילי או בלי ערך חיובי — פסים, עם ממצא; טבעת רגילה בלי ממצא", () => {
  for (const values of [[5, -1, 3], [0, 0]]) {
    const f = fig();
    const r = renderChart(doc, f, withValues(values), { type: "donut" }, "section");
    assert.ok(f.querySelector(".cm-bar") && !f.querySelector(".cm-donut") && r.findings.includes("donut-as-bar"), JSON.stringify(values));
  }
  const f = fig();
  assert.deepEqual(renderChart(doc, f, withValues([5, 0, 3]), { type: "donut" }, "section").findings, []);
});

test("spec לא תקין: סוג או מזהה הדגשה שאינם מחרוזת — ברירת המחדל וממצא קבוע, בלי חריגה; סדרה שנייה — ממצא", () => {
  const f = fig();
  const r = renderChart(doc, f, block, { type: { toString: 1 }, highlight: [{ a: 1 }, "i_1", 7] }, "section");
  assert.ok(f.querySelector(".cm-column"));
  assert.deepEqual(r.findings.sort(), ["unknown-highlight", "unknown-type"]);
  assert.equal(f.querySelectorAll(".cm-hl").length, 1, "רק המזהה התקין מודגש");
  assert.deepEqual(renderChart(doc, fig(), block, { highlight: "i_1" }, "section").findings, ["unknown-highlight"]);
  const two = { ...block, series: [block.series[0], { ...block.series[0], id: "i_t" }] };
  assert.deepEqual(renderChart(doc, fig(), two, {}, "section").findings, ["extra-series"]);
});
