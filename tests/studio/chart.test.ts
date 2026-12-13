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

test("ארבעת סוגי הגרף מהכרטיס נתמכים, ולא נרשם 'drawn as column'; סוג לא מוכר — עמודות, עם ממצא", () => {
  for (const type of ["column", "bar", "line", "donut"]) {
    const f = fig();
    const r = renderChart(doc, f, block, { type, highlight: ["i_2"] }, `section[data-slide="sl_x"]`);
    assert.ok(f.querySelector(`.cm-${type}`), type);
    assert.ok(!r.findings.some((x) => /drawn as column/.test(x)), `${type}: ${r.findings}`);
  }
  const f = fig();
  const r = renderChart(doc, f, block, { type: "pie" }, "section");
  assert.ok(f.querySelector(".cm-column") && r.findings.some((x) => /unknown, drawn as column/.test(x)));
});

test("קו: לא ממוין, ומיקום התוויות ב-CSS עם מספרים בלבד ובסלקטור של השקופית", () => {
  const f = fig();
  const r = renderChart(doc, f, block, { type: "line", sort: "desc" }, `section[data-slide="sl_x"]`);
  assert.ok(r.findings.some((x) => /sort ignored/.test(x)));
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
