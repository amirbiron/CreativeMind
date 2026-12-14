/**
 * בריף 2.8 + דגשים 3 ו-4 של אמיר. מחסן קטן בזיכרון שבו כל כתיבה מצהירה על ה-hash שהיא מצפה לו, ברמה שבה היא נוגעת —
 * בדיוק כמו expectedHash ו-409 באפליקציה. כאן לא מחליטים איזה hash יהיה ה-ETag במסד; רק מוכיחים שההתנהגות נכונה.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { deckContentHash, deckDesignHash, slideContentHash, slideDesignHash } from "../src/content.mjs";
import { mergeSlide } from "../src/merge.mjs";

const content0 = JSON.parse(fs.readFileSync(new URL("../content/deck.json", import.meta.url), "utf8"));
const [s1, s2, s3] = content0.slides;
const b = (s, i = 0) => s.blocks[i].id;

const design0 = {
  tokens: { "--c-bg": "#f4efe6", "--c-text": "#1b1b1b" },
  css: ".slide{padding:96px}",
  slides: {
    [s1.id]: { html: `<section class="slide" data-slide="${s1.id}" dir="rtl"><h1 data-el="t" data-bind="title" data-fit="shrink:44"></h1><div data-el="n" data-bind="${b(s1)}.value" data-fit="shrink:200"></div></section>`, css: "" },
    [s2.id]: { html: `<section class="slide" data-slide="${s2.id}" dir="rtl"><h1 data-el="t" data-bind="title" data-fit="shrink:44"></h1><p data-el="v" data-bind="${b(s2)}.verdict" data-fit="shrink:28"></p></section>`, css: "" },
    [s3.id]: { html: `<section class="slide" data-slide="${s3.id}" dir="rtl"><h1 data-el="t" data-bind="title" data-fit="shrink:44"></h1><ol data-el="steps" data-repeat="${b(s3)}"><li data-el="step"><b data-el="l" data-bind="@label" data-fit="shrink:24"></b><span data-el="d" data-bind="@detail" data-fit="shrink:20"></span></li></ol></section>`, css: "" },
  },
  assets: {},
};

/** מחסן: כל פעולה מקבלת את ה-hash שהיא מצפה לו. אי-התאמה ← { status: 409 } ושום דבר לא משתנה */
class Store {
  constructor(content, design) { this.content = structuredClone(content); this.design = structuredClone(design); }
  slide(id) { return this.content.slides.find((s) => s.id === id); }
  editTitle(slideId, expected, title) {
    if (slideContentHash(this.slide(slideId)) !== expected) return { status: 409 };
    this.slide(slideId).title = title;
    return { status: 200 };
  }
  reorderSteps(slideId, expected, order) {
    const s = this.slide(slideId);
    if (slideContentHash(s) !== expected) return { status: 409 };
    const blk = s.blocks[0];
    blk.steps = order.map((id) => blk.steps.find((x) => x.id === id));
    return { status: 200 };
  }
  deleteBlock(slideId, expected, blockId) {
    const s = this.slide(slideId);
    if (slideContentHash(s) !== expected) return { status: 409 };
    s.blocks = s.blocks.filter((x) => x.id !== blockId);
    return { status: 200 };
  }
  darker(expectedDeckDesign, tokens) {
    if (deckDesignHash(this.design) !== expectedDeckDesign) return { status: 409 };
    this.design.tokens = { ...this.design.tokens, ...tokens };
    return { status: 200 };
  }
  /**
   * הצעת עיצוב לשקופית (דגש 3): נושאת גם את ה-design_hash שעליו נבנתה וגם את ה-content_hash של התוכן שעליו התבססה.
   * design_hash ישן ← 409. תוכן שהשתנה בינתיים ← בדיקת התאמה מחדש: אם כל ה-bindings עדיין נפתרים — מוחלת (rechecked);
   * אם לא — נדחית כ-needs-redesign. כך הצעה לא נדחית בגלל עריכת טקסט, ולא מוחלת על תוכן שהיא לא מתאימה לו.
   */
  applySlideDesign(slideId, proposal) {
    if (slideDesignHash(this.design, slideId) !== proposal.based_on_design_hash) return { status: 409, why: "stale design" };
    const s = this.slide(slideId);
    let outcome = "applied";
    if (slideContentHash(s) !== proposal.based_on_content_hash) {
      const m = mergeSlide({ html: proposal.design.html, slide: s, assets: {}, arm: "C" });
      if (m.findings.some((f) => f.check === "missing-binding")) return { status: 422, why: "needs-redesign" };
      outcome = "rechecked";
    }
    this.design.slides[slideId] = proposal.design;
    return { status: 200, outcome };
  }
}

const hashes = (st) => ({ c: deckContentHash(st.content), d: deckDesignHash(st.design) });

test("(1) עריכת טקסט משנה רק את content_hash", () => {
  const st = new Store(content0, design0);
  const before = hashes(st);
  assert.equal(st.editTitle(s1.id, slideContentHash(s1), "כותרת חדשה").status, 200);
  const after = hashes(st);
  assert.notEqual(after.c, before.c);
  assert.equal(after.d, before.d);
});

test("(2) 'יותר כהה' משנה רק את design_hash", () => {
  const st = new Store(content0, design0);
  const before = hashes(st);
  assert.equal(st.darker(deckDesignHash(st.design), { "--c-bg": "#111111", "--c-text": "#f4efe6" }).status, 200);
  const after = hashes(st);
  assert.equal(after.c, before.c);
  assert.notEqual(after.d, before.d);
});

test("(3) עיצוב מחדש עם design_hash ישן נדחה, אבל לא מתנגש עם עריכת טקסט מקבילה", () => {
  const st = new Store(content0, design0);
  const oldSlideDesign = slideDesignHash(st.design, s2.id);
  const oldContent = slideContentHash(st.slide(s2.id));
  // מישהו אחר שינה את הטוקנים (העיצוב של כל השקופיות השתנה)
  assert.equal(st.darker(deckDesignHash(st.design), { "--c-bg": "#000000" }).status, 200);
  const redesign = { design: { html: design0.slides[s2.id].html.replace('data-el="v"', 'data-el="verdict"'), css: "" }, based_on_design_hash: oldSlideDesign, based_on_content_hash: oldContent };
  assert.equal(st.applySlideDesign(s2.id, redesign).status, 409);
  // עריכת טקסט באותה שקופית עדיין עוברת: היא מצפה ל-content_hash, שלא השתנה
  assert.equal(st.editTitle(s2.id, oldContent, "כותרת אחרת").status, 200);
  // ועיצוב מחדש עם ה-design_hash העדכני עובר גם אחרי עריכת הטקסט (בדיקת התאמה מחדש — דגש 3)
  const fresh = { ...redesign, based_on_design_hash: slideDesignHash(st.design, s2.id) };
  const r = st.applySlideDesign(s2.id, fresh);
  assert.equal(r.status, 200);
  assert.equal(r.outcome, "rechecked");
});

test("(4) הזזת פריטים משנה רק את content_hash, והמזהים במיזוג נשארים צמודים לפריט", () => {
  const st = new Store(content0, design0);
  const before = hashes(st);
  const merge = () => mergeSlide({ html: design0.slides[s3.id].html, slide: st.slide(s3.id), assets: {}, arm: "C" }).html;
  const html0 = merge();
  const ids = st.slide(s3.id).blocks[0].steps.map((x) => x.id);
  assert.equal(st.reorderSteps(s3.id, slideContentHash(st.slide(s3.id)), [...ids].reverse()).status, 200);
  const after = hashes(st);
  assert.notEqual(after.c, before.c);
  assert.equal(after.d, before.d);
  const html1 = merge();
  const elIds = (h) => [...h.matchAll(/data-el="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(new Set(elIds(html1)), new Set(elIds(html0)));
  // הטקסט של כל פריט נשאר על האלמנט שמזהה הפריט שלו
  for (const s of st.slide(s3.id).blocks[0].steps) {
    const m = new RegExp(`data-el="l~${s.id}"[^>]*>(.*?)</b>`).exec(html1);
    assert.ok(m && m[1].replace(/<[^>]+>/g, "") === s.label, `label of ${s.id}`);
  }
});

test("דגש 3: הצעה שהתוכן שלה נמחק בינתיים נדחית כ-needs-redesign, ורק השקופית הזו מושפעת", () => {
  const st = new Store(content0, design0);
  const proposal = { design: design0.slides[s1.id], based_on_design_hash: slideDesignHash(st.design, s1.id), based_on_content_hash: slideContentHash(st.slide(s1.id)) };
  const otherBefore = slideDesignHash(st.design, s2.id);
  assert.equal(st.deleteBlock(s1.id, slideContentHash(st.slide(s1.id)), b(s1)).status, 200);
  const r = st.applySlideDesign(s1.id, proposal);
  assert.equal(r.status, 422);
  assert.equal(r.why, "needs-redesign");
  assert.equal(slideDesignHash(st.design, s2.id), otherBefore);
});

test("דגש 4: data-repeat נותן לכל עותק מזהה ייחודי ויציב (מזהה הפריט, לא המיקום)", () => {
  const html = design0.slides[s3.id].html;
  const m = mergeSlide({ html, slide: s3, assets: {}, arm: "C" });
  const ids = [...m.html.matchAll(/data-el="([^"]+)"/g)].map((x) => x[1]);
  assert.equal(new Set(ids).size, ids.length, "unique");
  for (const st of s3.blocks[0].steps) assert.ok(ids.includes(`step~${st.id}`));
  // השוואה מקוננת (עמודה ← פריטים): גם שם ייחודי
  const cmp = `<section class="slide" data-slide="${s2.id}" dir="rtl"><div data-el="cols" data-repeat="${b(s2)}"><div data-el="col"><h2 data-el="cl" data-bind="@label" data-fit="shrink:30"></h2><ul data-el="its" data-repeat="@items"><li data-el="it" data-bind="@text" data-fit="shrink:24"></li></ul></div></div></section>`;
  const m2 = mergeSlide({ html: cmp, slide: s2, assets: {}, arm: "C" });
  const ids2 = [...m2.html.matchAll(/data-el="([^"]+)"/g)].map((x) => x[1]);
  assert.equal(new Set(ids2).size, ids2.length);
  assert.equal(m2.findings.length, 0, JSON.stringify(m2.findings));
});

test("binding לסוג תוכן שנמחק מזוהה כ-missing binding", () => {
  const slide = structuredClone(s1);
  slide.blocks = [];
  // סכמה דורשת לפחות block אחד — כאן בודקים רק את המיזוג
  const m = mergeSlide({ html: design0.slides[s1.id].html, slide, assets: {}, arm: "C" });
  assert.ok(m.findings.some((f) => f.check === "missing-binding"));
});
