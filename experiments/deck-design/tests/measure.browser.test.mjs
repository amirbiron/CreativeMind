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

// גלישה לרוחב נמדדת לפי הטקסט עצמו: קו קישוט ב-::before שממוקם בכוונה מחוץ לתיבה (absolute, ‏right:100%) אינו גלישה.
// שלב 2, הדרכה שקופית 4: ‏scrollWidth כלל את הקישוט, ודווחה גלישה שלא קיימת. וטקסט שבאמת רחב מהתיבה שלו — כן גלישה.
// ומסגרת של ילד inline-block אינה טקסט (הדרכה שקופית 1): המדידה לוקחת רק צמתי טקסט.
const decoDeck = {
  tokens: { "--c-bg": "#fff6e5", "--c-text": "#241f19", "--f-display": "IBM Plex Sans Hebrew", "--f-text": "IBM Plex Sans Hebrew" },
  sharedCss: `.stamp{position:absolute;right:400px;top:200px;margin:0;display:block;width:max-content;padding:16px 24px;border:3px solid #8a2b22;font-size:48px;line-height:1.14}
    .stamp::before{content:'';position:absolute;top:50%;right:100%;width:280px;height:3px;background:#999}
    .narrow{position:absolute;right:400px;top:600px;margin:0;width:200px;white-space:nowrap;font-size:48px;line-height:1.2}
    .hang{position:absolute;right:400px;top:780px;margin:0;width:1100px;font-size:60px;line-height:1.2}
    .box{display:inline-block;border:2px solid #777;padding:4px 19px 10px;margin-inline-start:-21px;white-space:nowrap}`,
  slides: [{ id: "sl_d", html: `<section class="slide" data-slide="sl_d" dir="rtl"><p class="stamp" data-el="stamp">על דיוג מדווחים בכפתור הייעודי,</p><p class="narrow" data-el="narrow">טקסט ארוך שלא נכנס ברוחב</p><p class="hang" data-el="hang"><span class="box">מבקשים הבהרה בכתב</span> לפני שפועלים.</p></section>`, css: "", extraCss: "" }],
};

test("גלישה לרוחב: קישוט מחוץ לתיבה אינו גלישה, טקסט רחב מהתיבה הוא גלישה", async () => {
  const browser = await chromium.launch();
  try {
    for (const run of [renderPath1, renderPath2]) {
      const r = await run(browser, decoDeck);
      const over = defectsFromReport(r.report.slides[0]).filter((d) => d.check === "overflow").map((d) => d.el);
      assert.ok(!over.includes("stamp"), `${run.name}: decoration counted as overflow (${over})`);
      // מסגרת inline-block בתחילת שורה, שתלויה בכוונה מחוץ לה (margin שלילי בגודל המסגרת והריפוד): האותיות בתוך הכותרת, אין גלישה
      assert.ok(!over.includes("hang"), `${run.name}: hanging frame counted as overflow (${over})`);
      assert.ok(over.includes("narrow"), `${run.name}: real horizontal overflow not detected (${over})`);
    }
  } finally {
    await browser.close();
  }
});
