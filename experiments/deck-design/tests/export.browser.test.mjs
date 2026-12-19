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

/**
 * רווח בין טקסט לאלמנט שכן (שלב 2: ‏"הלומדות עד" יצא "הלומדותעד", ‏"680,400 דולר" יצא "680,400דולר"). dom-to-pptx חותך רווח
 * בתחילת הילד הראשון ובסוף הילד האחרון של כל אלמנט, גם של אלמנט inline. העטיפה שלנו (span[data-cm=t]) הפכה רווח שהיה בין שני
 * אחים לרווח בקצה העטיפה, והוא נחתך. השקופית נבנית דרך mergeSlide בזרוע A, כמו בריצה האמיתית.
 */
import { mergeSlide } from "../src/merge.mjs";

test("רווח בין טקסט לאלמנט שכן נשמר בקובץ ה-PowerPoint", async () => {
  const html = `<section class="slide" data-slide="sl_w"><h1 class="h">ומשלימים את הלומדות <span class="d">עד סוף השבוע</span></h1><p class="p1"><span>עלה ל־</span><span>680,400 <span class="c">דולר</span></span> בתוך שנה</p><p class="p2">שלום <b>עולם</b> והמשך</p></section>`;
  const merged = mergeSlide({ html, slide: { id: "sl_w", blocks: [] }, assets: {}, arm: "A" });
  const wsDeck = {
    tokens: { "--c-bg": "#ffffff", "--c-text": "#111111", "--f-display": "Heebo", "--f-text": "Heebo" },
    sharedCss: `.h{position:absolute;top:80px;right:100px;margin:0;font-size:60px}.d{display:inline-block;padding-left:28px}
      .p1{position:absolute;top:300px;right:100px;margin:0;font-size:40px}.c{font-size:30px}
      .p2{position:absolute;top:500px;right:100px;margin:0;font-size:40px}`,
    slides: [{ id: "sl_w", html: merged.html, css: "", extraCss: merged.extraCss }],
  };
  const browser = await chromium.launch();
  let xml;
  try {
    const r = await exportPptx(browser, wsDeck, { rtlFix: true });
    xml = await (await JSZip.loadAsync(r.buffer)).file("ppt/slides/slide1.xml").async("string");
  } finally {
    await browser.close();
  }
  const paras = [...xml.matchAll(/<a:p>[\s\S]*?<\/a:p>/g)].map((m) => [...m[0].matchAll(/<a:t>([^<]*)<\/a:t>|<a:br\/>/g)].map((t) => t[1] ?? " ").join(""));
  const all = paras.join(" ").replace(/\s+/g, " ");
  for (const phrase of ["הלומדות עד סוף", "680,400 דולר", "דולר בתוך שנה", "שלום עולם והמשך"]) {
    assert.ok(all.includes(phrase), `"${phrase}" not in exported text: ${JSON.stringify(paras)}`);
  }
});
