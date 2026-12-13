/**
 * ייצוא: pseudo-element שהוא פריט ב-grid מימין לשמאל צריך לצאת בצד ימין של השקופית בקובץ ה-PowerPoint, ורשימה שמסודרת ב-grid
 * צריכה לצאת כפריטים נפרדים ולא כרשימה ממוספרת אחת. שני הבאגים נמדדו ב-Spike (C שקופית 2, A שקופית 3); בלי prepareDomForExport
 * הבדיקה הזו נכשלת (נבדק בריצת בקרה עם materialize: false).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { chromium } from "../src/pw.mjs";
import { exportPptx } from "../src/pptx.mjs";

const deck = {
  tokens: { "--c-bg": "#fff6e5", "--c-text": "#241f19", "--f-display": "Heebo", "--f-text": "Heebo" },
  sharedCss: `.box{position:absolute;inset:100px 100px 600px 100px;display:grid;grid-template-columns:1fr 1fr}
    .box::before{content:'';grid-column:1;grid-row:1;background:#F2E5CF}
    .box p{grid-row:1;margin:0;font-size:40px}
    ol{position:absolute;inset:600px 100px 100px 100px;margin:0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(3,1fr)}
    li{font-size:36px}`,
  slides: [{ id: "sl_t", css: "", extraCss: "", html: `<section class="slide" data-slide="sl_t" dir="rtl"><div class="box"><p style="grid-column:1">לפני</p><p style="grid-column:2">אחרי</p></div><ol><li>שלב ראשון</li><li>שלב שני</li><li>שלב שלישי</li></ol></section>` }],
};

async function slideXml(materialize) {
  const browser = await chromium.launch();
  try {
    const r = await exportPptx(browser, deck, { rtlFix: true, materialize });
    const zip = await JSZip.loadAsync(r.buffer);
    return { xml: await zip.file("ppt/slides/slide1.xml").async("string"), pres: await zip.file("ppt/presentation.xml").async("string") };
  } finally {
    await browser.close();
  }
}

test("pseudo-element ב-grid מימין לשמאל יוצא בצד ימין, ורשימה ב-grid לא הופכת לרשימה ממוספרת", async () => {
  const { xml, pres } = await slideXml(true);
  const slideW = Number(/<p:sldSz cx="(\d+)"/.exec(pres)[1]);
  // הצורה שמולאה בצבע הרקע של ה-pseudo-element: ה-x שלה צריך להיות בחצי הימני
  const shapes = [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]);
  const bg = shapes.find((s) => /srgbClr val="F2E5CF"/i.test(s));
  assert.ok(bg, "no shape with the pseudo-element's fill");
  const x = Number(/<a:off x="(-?\d+)"/.exec(bg)[1]);
  assert.ok(x > slideW / 2 - slideW * 0.05, `pseudo-element shape starts at x=${x}, slide width ${slideW} (expected right half)`);
  // ‏ol ממוספר היה יוצא עם buAutoNum
  assert.ok(!/buAutoNum/.test(xml), "the grid list was exported as an auto-numbered PowerPoint list");
});
