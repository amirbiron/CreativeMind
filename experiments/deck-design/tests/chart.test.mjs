import { test } from "node:test";
import assert from "node:assert/strict";
import { renderChart } from "../src/chart.mjs";
import { mergeSlide } from "../src/merge.mjs";
import { domWindow } from "../src/sanitize.mjs";

const doc = domWindow.document;
const block = {
  type: "data", id: "b_aaaaaa", unit: "דולר", source: "דוגמה", takeaway: "עלייה",
  series: [{ id: "i_s", label: "ARR", points: [{ id: "i_1", label: "רבעון 1", value: 390000 }, { id: "i_2", label: "רבעון 2", value: 680400 }, { id: "i_3", label: "רבעון 3", value: 2.25 }] }],
};
const fig = () => { const f = doc.createElement("figure"); f.setAttribute("data-el", "ch"); return f; };

test("מספרים בפורמט עברי: מפריד אלפים, ספרה אחת אחרי הנקודה", () => {
  const f = fig();
  renderChart(doc, f, block, { type: "column" }, "section");
  const vals = [...f.querySelectorAll(".cm-val")].map((v) => v.textContent);
  assert.deepEqual(vals, ["390,000", "680,400", "2.3"]);
});

test("ארבעת סוגי התרשים מהכרטיס נתמכים, ולא נרשם ממצא 'drawn as column'", () => {
  for (const type of ["column", "bar", "line", "donut"]) {
    const f = fig();
    const r = renderChart(doc, f, block, { type, highlight: ["i_2"] }, `section[data-slide="sl_x"]`);
    assert.ok(f.querySelector(`.cm-${type}`), type);
    assert.ok(!r.findings.some((x) => /drawn as column/.test(x)), `${type}: ${r.findings}`);
  }
  const f = fig();
  const r = renderChart(doc, f, block, { type: "pie" }, "section");
  assert.ok(r.findings.some((x) => /unknown, drawn as column/.test(x)));
});

test("קו: לא ממוין, ומיקום התוויות ב-CSS עם מספרים בלבד ובסלקטור של השקופית", () => {
  const f = fig();
  const r = renderChart(doc, f, block, { type: "line", sort: "desc" }, `section[data-slide="sl_x"]`);
  assert.ok(r.findings.some((x) => /sort ignored/.test(x)));
  assert.deepEqual([...f.querySelectorAll(".cm-xl .cm-lab")].map((l) => l.textContent), ["רבעון 1", "רבעון 2", "רבעון 3"]);
  for (const line of r.css.split("\n")) assert.match(line, /^section\[data-slide="sl_x"\] \[data-el="ch~pv~i_\d"\]\{left:calc\(-?[\d.]+% - 120px\);top:calc\(-?[\d.]+% - 52px\)\}$/);
});

test("data-el לא בטוח של figure מוחלף לפני שהוא נכנס ל-CSS", () => {
  const slide = { id: "sl_x", title: "כותרת", notes: "", visual_brief: {}, blocks: [block] };
  const m = mergeSlide({ html: `<section class="slide" data-slide="sl_x"><h1>כותרת</h1><figure data-el='a"]{}x' data-chart="b_aaaaaa" data-spec='{"type":"line"}'></figure></section>`, slide, assets: {}, arm: "A" });
  assert.ok(!m.extraCss.includes('a"]'));
  assert.match(m.extraCss, /\[data-el="chart-b_aaaaaa~pv~i_1"\]/);
});
