/*
 * בדיקות להרכבה בשרת (lib/studio/design/assemble.ts), לגופנים במסמך (font-faces.ts) ולדוח המדידה (measure-report.ts). המדידה עצמה
 * רצה רק בדפדפן — היא נבדקת ב-tests/browser/slide-stage.browser.mjs ומול האפליקציה הבנויה ב-tests/e2e/presentations-ui.e2e.mjs.
 *     npm test        (או: node --test tests/studio/assemble.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withOutlineIds, type DeckOutline, type DeckOutlineInput } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { assembleDeck } from "../../lib/studio/design/assemble.ts";
import { slideTexts } from "../../lib/studio/design/design.ts";
import { directionHash, validateDirection, type Direction } from "../../lib/studio/design/direction.ts";
import { fontFaceCss } from "../../lib/studio/design/font-faces.ts";
import { defectsFromSlide, reportFromMessage, type SlideMeasure } from "../../lib/studio/design/measure-report.ts";
import type { DeckDesign } from "../../lib/studio/design/types.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const INPUT = JSON.parse(readFileSync(root + "tests/fixtures/deck-outline.json", "utf8")) as DeckOutlineInput;
const direction = (validateDirection({
  name_he: "פנקס הקלייה", concept_he: "פנקס עבודה של קולה",
  palette: { background: "#F7F2E9", text: "#2B2118", text_muted: "#6B5B4B", accent: "#A63D1F" },
  type: { display_font: "Frank Ruhl Libre", text_font: "Heebo" },
  tokens: { "--c-bg": "#F7F2E9", "--c-text": "#2B2118", "--c-accent": "#A63D1F", "--f-display": "Frank Ruhl Libre", "--f-text": "Heebo" },
}) as { direction: Direction }).direction;

// עיצוב שבו כל שקופית מכילה את כל הטקסט שלה; html — החלפה לשקופית מסוימת
function designFor(deck: DeckOutline, html: Record<number, string> = {}, skip: number[] = []): DeckDesign {
  const slides: DeckDesign["slides"] = {};
  deck.slides.forEach((s, i) => {
    if (skip.includes(i)) return;
    const body = html[i] ?? slideTexts(s).map((t) => `<p>${t}</p>`).join("");
    slides[s.id] = { html: `<section class="slide" data-slide="${s.id}" dir="rtl">${body}</section>`, css: "", content_hash: slideContentHash(s) };
  });
  return { v: 1, direction, direction_hash: directionHash(direction), css: ".slide{color:var(--c-text)}", slides };
}
const SLOT = "6f1c2a9e-3b7d-4c55-9a10-2e8b7f4d0c31";
const SIGNED = `https://abcd.storage.supabase.co/storage/v1/object/sign/creative-assets/u/p/${SLOT}.png?token=t1`;
const sectionOf = (doc: string, id: string) => doc.match(new RegExp(`<section[^>]*data-slide="${id}"[\\s\\S]*?</section>`))?.[0] ?? "";

test("הרכבה רגילה: בלי ממצאים, section לכל שקופית, סקריפט אחד שלנו עם nonce שמופיע ב-CSP, ו-token חדש בכל הרכבה", () => {
  const deck = withOutlineIds(INPUT);
  const a = assembleDeck({ deck, design: designFor(deck), images: new Map() });
  const b = assembleDeck({ deck, design: designFor(deck), images: new Map() });
  assert.deepEqual(a.findings, {});
  for (const s of deck.slides) assert.ok(sectionOf(a.document, s.id).includes('class="slide"'), s.id);
  assert.equal((a.document.match(/<script/g) ?? []).length, 1);
  const nonce = a.document.match(/<script nonce="([^"]+)">/)?.[1];
  assert.ok(nonce && a.document.includes(`script-src 'nonce-${nonce}'`));
  assert.match(a.document, /default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; script-src/);
  assert.ok(a.document.includes(`token: "${a.token}"`) && a.token !== b.token);
});

test("הגופנים: רק המשפחות שבשימוש, עם hebrew ו-latin לכל משקל; משפחה מחוץ לרשימה — זריקה", () => {
  const deck = withOutlineIds(INPUT);
  const doc = assembleDeck({ deck, design: designFor(deck), images: new Map() }).document;
  assert.ok(doc.includes("font-family:'Heebo'") && doc.includes("font-family:'Frank Ruhl Libre'"));
  assert.ok(!doc.includes("font-family:'Rubik'"));
  const heebo = fontFaceCss(["Heebo"]);
  assert.equal((heebo.match(/@font-face/g) ?? []).length, 9 * 2, "תשעה משקלים, שתי תת-קבוצות");
  assert.ok(heebo.includes("src:url(data:font/woff2;base64,") && heebo.includes("unicode-range:U+0307-0308"));
  assert.equal(fontFaceCss(["Heebo"]), heebo, "מהמטמון — אותו ערך");
  assert.throws(() => fontFaceCss(["Comic Sans MS"]), /outside the list/);
});

test("ממצאים: שקופית שלא עוצבה, תוכן שהשתנה אחרי העיצוב (stale) וטקסט שחסר ב-HTML", () => {
  const deck = withOutlineIds(INPUT);
  const design = designFor(deck, { 1: `<h2>${deck.slides[1].title}</h2>` }, [2]);
  const edited = structuredClone(deck);
  (edited.slides[0].blocks[0] as { text: string }).text = "נוסח חדש";
  const r = assembleDeck({ deck: edited, design, images: new Map() });
  assert.deepEqual(r.findings[deck.slides[0].id], [{ check: "stale" }], "stale ולא content-missing — החוסר צפוי");
  assert.equal(r.findings[deck.slides[1].id]?.[0]?.check, "content-missing");
  assert.match(r.findings[deck.slides[1].id][0].detail ?? "", /לקוחות בבוקר/);
  assert.deepEqual(r.findings[deck.slides[2].id], [{ check: "not-designed" }]);
  assert.ok(sectionOf(r.document, deck.slides[2].id).length > 0, "שקופית שלא עוצבה — section ריק, כדי שהמספור יישאר");
});

test("תמונות: נכס מוכר מקבל את הקישור אחרי הניקוי, והמקור שלו נכנס ל-CSP; משבצת מומצאת או קישור במקור לא תקין — מוסתרת, עם ממצא", () => {
  const deck = withOutlineIds(INPUT);
  const img = (slot: string) => `<img data-asset="${slot}" data-el="hero" data-focus="0.2,0.8">`;
  const design = designFor(deck, {
    0: slideTexts(deck.slides[0]).map((t) => `<p>${t}</p>`).join("") + img(SLOT),
    1: slideTexts(deck.slides[1]).map((t) => `<p>${t}</p>`).join("") + img("barbershop-workstation"),
    2: slideTexts(deck.slides[2]).map((t) => `<p>${t}</p>`).join("") + img("bad-origin"),
  });
  const images = new Map([[SLOT, SIGNED], ["bad-origin", "javascript:alert(1)"], ["bad-http", "http://evil.example/x.png"]]);
  const r = assembleDeck({ deck, design, images });
  const s1 = sectionOf(r.document, deck.slides[0].id);
  assert.ok(s1.includes(`src="${SIGNED}"`) && !/<img[^>]*hidden/.test(s1), s1);
  assert.ok(r.document.includes("img-src data: https://abcd.storage.supabase.co;"), "רק המקור של הקישור שבשימוש");
  assert.ok(!r.document.includes("evil.example") && !r.document.includes("javascript:"));
  assert.match(r.document, /img\[data-el="hero"\]\{object-fit:cover;object-position:20\.0% 80\.0%\}/);
  for (const [i, slot] of [[1, "barbershop-workstation"], [2, "bad-origin"]] as const) {
    assert.deepEqual(r.findings[deck.slides[i].id], [{ check: "unknown-asset", detail: slot }]);
    assert.match(sectionOf(r.document, deck.slides[i].id), /<img[^>]*hidden/);
  }
});

test("גרף: data-chart לבלוק הנתונים מצויר; data-el לא בטוח מוחלף לפני שהוא נכנס ל-CSS; data-chart בלי בלוק — מוסתר, עם ממצא", () => {
  const input = structuredClone(INPUT) as DeckOutlineInput;
  input.slides[2].blocks = [{
    type: "data", unit: "יחידות", source: "דוחות", takeaway: "עלייה",
    series: [{ label: "מכירות", points: [{ label: "רבעון 1", value: 390000 }, { label: "רבעון 2", value: 680400 }] }],
  }] as DeckOutlineInput["slides"][number]["blocks"];
  const deck = withOutlineIds(input);
  const dataId = deck.slides[2].blocks[0].id;
  const text = (i: number) => slideTexts(deck.slides[i]).map((t) => `<p>${t}</p>`).join("");
  const design = designFor(deck, {
    2: `<h1>${deck.slides[2].title}</h1><figure data-el='a"]{}x' data-chart="${dataId}" data-spec='{"type":"line"}'></figure><p>עלייה</p><p>דוחות</p>`,
    1: `${text(1)}<figure data-chart="not-a-block"></figure>`,
  });
  const r = assembleDeck({ deck, design, images: new Map() });
  const s3 = sectionOf(r.document, deck.slides[2].id);
  assert.ok(s3.includes("cm-chart cm-line") && s3.includes("390,000"), s3.slice(0, 300));
  // הערך הלא בטוח עצמו (a"]{}x) לא בשום מקום במסמך — לא ב-CSS ולא כתכונה. לא בודקים את 'a"]' לבד: סלקטור תקין של נקודה בגרף
  // ([data-el="...~<uuid>"]) נגמר כך כשה-UUID האקראי נגמר ב-a, והבדיקה הייתה נכשלת לפעמים בלי באג
  assert.ok(!r.document.includes("{}x") && sectionOf(r.document, deck.slides[2].id).includes(`data-el="chart-${dataId}"`));
  assert.ok(r.document.includes(`[data-el="chart-${dataId}~pv~`));
  assert.deepEqual(r.findings[deck.slides[1].id], [{ check: "chart", detail: "not-a-block" }]);
  assert.equal(r.findings[deck.slides[2].id], undefined, "בגרף התוויות של הנקודות לא חייבות להופיע ב-HTML");
});

test("בידוד כיווני: קטע לטיני ומספרי בתוך עברית נעטף ב-bdi; הטקסט עצמו לא משתנה", () => {
  const deck = withOutlineIds(INPUT);
  const r = assembleDeck({ deck, design: designFor(deck, { 0: `${slideTexts(deck.slides[0]).map((t) => `<p>${t}</p>`).join("")}<p>ההשקה ב-Q3 2027</p>` }), images: new Map() });
  const s1 = sectionOf(r.document, deck.slides[0].id);
  assert.match(s1, /<span data-cm="t">ההשקה ב-<bdi>Q3 2027<\/bdi><\/span>/);
});

test("ניקוי: סקריפט או style שהגיעו לעיצוב לא נכנסים למסמך — רק הסקריפט שלנו", () => {
  const deck = withOutlineIds(INPUT);
  const html = `${slideTexts(deck.slides[0]).map((t) => `<p>${t}</p>`).join("")}<script>alert(1)</script><p style="color:red" onclick="x()">שלום</p>`;
  const r = assembleDeck({ deck, design: designFor(deck, { 0: html }), images: new Map() });
  assert.equal((r.document.match(/<script/g) ?? []).length, 1);
  assert.ok(!r.document.includes("alert(1)") && !r.document.includes("onclick") && !/<p[^>]*style=/.test(r.document));
});

test("תא קבוע: כל שקופית בתוך div.cm-cell בגודל 1920 על 1080 עם !important — גובה שהעיצוב נותן ל-section לא מזיז את השקופיות הבאות", () => {
  const deck = withOutlineIds(INPUT);
  const doc = assembleDeck({ deck, design: designFor(deck), images: new Map() }).document;
  assert.equal((doc.match(/<div class="cm-cell"><section/g) ?? []).length, deck.slides.length);
  assert.match(doc, /\.cm-cell\{display:block!important;position:relative!important;width:1920px!important;height:1080px!important;overflow:hidden!important/);
});

test("תמונה: מזהה באותיות גדולות מקבל את אותו קישור (slotKey); קישור ל-[::1] לא בשימוש — CSP לא מתיר IPv6", () => {
  const deck = withOutlineIds(INPUT);
  const text = (i: number) => slideTexts(deck.slides[i]).map((t) => `<p>${t}</p>`).join("");
  const design = designFor(deck, { 0: `${text(0)}<img data-asset="${SLOT.toUpperCase()}">`, 1: `${text(1)}<img data-asset="v6">` });
  const r = assembleDeck({ deck, design, images: new Map([[SLOT, SIGNED], ["v6", "http://[::1]:54399/x.png"]]) });
  assert.ok(sectionOf(r.document, deck.slides[0].id).includes(`src="${SIGNED}"`) && r.findings[deck.slides[0].id] === undefined);
  assert.deepEqual(r.findings[deck.slides[1].id], [{ check: "unknown-asset", detail: "v6" }]);
  assert.ok(!r.document.includes("[::1]"));
});

test("גרפים: בלוק נתונים בלי figure — ממצא; סדרה שנייה — ממצא משלה; טקסט שהמעצב כתב בתוך ה-figure נמחק כשהגרף מצויר — חסר", () => {
  const input = structuredClone(INPUT) as DeckOutlineInput;
  const data = { type: "data", unit: "יחידות", source: "דוחות", takeaway: "עלייה", series: [{ label: "מכירות", points: [{ label: "א", value: 1 }, { label: "ב", value: 2 }] }] };
  input.slides[0].blocks = [data] as DeckOutlineInput["slides"][number]["blocks"];
  input.slides[1].blocks = [{ ...data, series: [data.series[0], { label: "שנה קודמת", points: [{ label: "א", value: 3 }] }] }] as DeckOutlineInput["slides"][number]["blocks"];
  input.slides[2].blocks = [data] as DeckOutlineInput["slides"][number]["blocks"];
  const deck = withOutlineIds(input);
  const id = (i: number) => deck.slides[i].blocks[0].id;
  const design = designFor(deck, {
    0: `<h1>${deck.slides[0].title}</h1><p>עלייה</p><p>דוחות</p>`,
    1: `<h1>${deck.slides[1].title}</h1><figure data-chart="${id(1)}"></figure><p>עלייה</p><p>דוחות</p>`,
    2: `<h1>${deck.slides[2].title}</h1><figure data-chart="${id(2)}"><figcaption>עלייה</figcaption></figure><p>דוחות</p>`,
  });
  const r = assembleDeck({ deck, design, images: new Map() });
  assert.deepEqual(r.findings[deck.slides[0].id], [{ check: "chart-missing" }]);
  assert.deepEqual(r.findings[deck.slides[1].id], [{ check: "chart-series" }]);
  assert.deepEqual(r.findings[deck.slides[2].id], [{ check: "content-missing", detail: "עלייה" }]);
});

const SLIDE: SlideMeasure = {
  id: "s1",
  texts: [{
    id: "h1#0", tag: "h1", text: "כותרת", box: null, textBox: null, inkBox: null, fontSize: 64, fontWeight: "700",
    overflow: true, clipped: false, outOfBounds: true, contrast: { status: "fail", ratio: 2.1, need: 3 }, font: { family: "Heebo", loaded: false, faces: 0 },
  }],
  overlaps: [{ a: "h1#0", b: "p#1", area: 120 }],
  bleed: [],
  shown: "כותרת",
};

test("defectsFromSlide: גלישה, יציאה מהשקופית, ניגודיות, גופן שלא נטען וחפיפה", () => {
  assert.deepEqual(defectsFromSlide(SLIDE).map((d) => d.check), ["overflow", "out-of-bounds", "contrast", "font-not-loaded", "overlap"]);
  const ok = { ...SLIDE, texts: [{ ...SLIDE.texts[0], overflow: false, outOfBounds: false, contrast: { status: "pass" as const, ratio: 9, need: 3 }, font: { family: "Heebo", loaded: true, faces: 2 } }], overlaps: [] };
  assert.deepEqual(defectsFromSlide(ok), []);
});

test("reportFromMessage: רק הודעה מהצורה הנכונה ועם ה-token של ההרכבה הנוכחית", () => {
  const msg = { type: "cm-measure", token: "abc", report: { slides: [SLIDE], fonts: [] } };
  assert.equal(reportFromMessage(msg, "abc")?.slides[0].id, "s1");
  assert.equal(reportFromMessage(msg, "other"), null, "מסמך קודם");
  assert.equal(reportFromMessage({ ...msg, type: "cm-error" }, "abc"), null);
  assert.equal(reportFromMessage({ ...msg, report: { slides: [{ ...SLIDE, texts: [{ id: 1 }] }] } }, "abc"), null);
  assert.equal(reportFromMessage({ ...msg, report: { slides: [{ ...SLIDE, overlaps: "x" }] } }, "abc"), null);
  assert.equal(reportFromMessage({ ...msg, report: { slides: [{ ...SLIDE, shown: 5 }] } }, "abc"), null, "טקסט מוצג שאינו מחרוזת");
  assert.equal(reportFromMessage({ ...msg, report: { slides: [SLIDE, { ...SLIDE, texts: [] }] } }, "abc"), null, "אותו מזהה שקופית פעמיים — דוח פגום, ולא הרשומה הראשונה");
  assert.equal(reportFromMessage("cm-measure", "abc"), null);
});
