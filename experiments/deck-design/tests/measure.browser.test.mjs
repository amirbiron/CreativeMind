/**
 * בדיקת דפדפן לחפיפה לפי דיו: "340%" ענק עם line-height צפוף מעל שורה — לא חפיפה (רווח נראה לעין); שני טקסטים שבאמת
 * יושבים זה על זה — חפיפה. רצה בשני המסלולים כדי לוודא שהקוד זהה בשניהם.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "../src/pw.mjs";
import { renderPath1, renderPath2 } from "../src/render.mjs";
import { defectsFromReport } from "../src/measure.mjs";

const deck = {
  tokens: { "--c-bg": "#fff6e5", "--c-text": "#241f19", "--f-display": "Karantina", "--f-text": "IBM Plex Sans Hebrew" },
  sharedCss: `.n{position:absolute;right:100px;top:54px;margin:0;font-family:var(--f-display);font-weight:700;font-size:360px;line-height:1.05}
    .l{position:absolute;right:100px;top:422px;margin:0;font-size:46px;line-height:1.1}
    .a{position:absolute;right:100px;top:700px;margin:0;font-size:60px;line-height:1.2}
    .b{position:absolute;right:140px;top:715px;margin:0;font-size:60px;line-height:1.2}`,
  slides: [{ id: "sl_t", html: `<section class="slide" data-slide="sl_t" dir="rtl"><p class="n" data-el="num">340%</p><p class="l" data-el="lbl">ROI ב-6 חודשים</p><p class="a" data-el="x">שורה ראשונה</p><p class="b" data-el="y">שורה שנייה</p></section>`, css: "", extraCss: "" }],
};

test("חפיפה נמדדת לפי הדיו, באותה צורה בשני המסלולים", async () => {
  const browser = await chromium.launch();
  try {
    for (const run of [renderPath1, renderPath2]) {
      const r = await run(browser, deck);
      const overlaps = defectsFromReport(r.report.slides[0]).filter((d) => d.check === "overlap").map((d) => d.el);
      assert.ok(!overlaps.includes("num × lbl"), `${run.name}: false overlap num × lbl`);
      assert.ok(overlaps.includes("x × y"), `${run.name}: real overlap x × y not detected (${overlaps})`);
    }
  } finally {
    await browser.close();
  }
});
