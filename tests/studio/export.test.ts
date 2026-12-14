/*
 * בדיקות לייצוא ל-PowerPoint (Presentation Studio V2, שלב 4א) — החלקים שרצים בשרת או בלי DOM: הספרייה שבריפו (טביעת אצבע), המקור
 * של האפליקציה (appOrigin), מסמך הייצוא (assembleDeck במצב ייצוא), הגופנים (התוכנית, הקבצים והנתיב שמגיש אותם), שם הקובץ, ותיקון
 * הכיוון בקובץ (pptx-post.ts). הייצוא עצמו בדפדפן — tests/browser/export-page.browser.mjs; הנתיב שמגיש את הגופנים, מול האפליקציה הבנויה —
 * tests/browser/export-flow.browser.mjs.
 *     npm test        (או: node --test tests/studio/export.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { withOutlineIds, type DeckOutlineInput } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { appOrigin, assembleDeck } from "../../lib/studio/design/assemble.ts";
import { DOM_TO_PPTX_PATH, exportScript, xmlSafeText } from "../../lib/studio/design/export-page.ts";
import { FONT_ROUTE, exportFontPlan, fontFile } from "../../lib/studio/design/font-faces.ts";
import { finishPptx, pptxFileName, type ImageTools } from "../../lib/studio/design/pptx-post.ts";
import { domWindow } from "../../lib/studio/design/sanitize.ts";
import { validateDirection } from "../../lib/studio/design/direction.ts";
import type { DeckDesign } from "../../lib/studio/design/types.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const deck = withOutlineIds(JSON.parse(readFileSync(root + "tests/fixtures/deck-outline.json", "utf8")) as DeckOutlineInput);
const direction = (validateDirection({
  name_he: "כיוון", concept_he: "כיוון לבדיקה",
  palette: { background: "#FFFFFF", text: "#111111", text_muted: "#555555", accent: "#A63D1F" },
  type: { display_font: "Heebo", text_font: "Heebo" },
  tokens: { "--c-bg": "#FFFFFF", "--c-text": "#111111", "--f-text": "Heebo" },
}) as { ok: true; direction: DeckDesign["direction"] }).direction;
const [s1, s2] = deck.slides;
// שקופית 1 מעוצבת, עם הערות מרצה שיש בהן תגיות; שקופית 2 — לא עוצבה
const design: DeckDesign = {
  v: 1, direction, direction_hash: "0".repeat(64), css: "",
  slides: { [s1.id]: { html: `<section class="slide" data-slide="${s1.id}" dir="rtl"><h1>${s1.title}</h1></section>`, css: "", content_hash: slideContentHash(s1) } },
};
const deckWithNotes = { ...deck, slides: deck.slides.map((s, i) => (i === 0 ? { ...s, notes: "<b>לא תגית</b> & הערה" } : i === 1 ? { ...s, notes: "הערה לשקופית שלא עוצבה" } : s)) };
const ORIGIN = "https://app.example.org";

test("הספרייה שבריפו: הקובץ הוא 2.1.3 מה-registry עם ששת התיקונים שלנו, בדיוק (README ו-creativemind.patch שבתיקייה)", () => {
  const file = readFileSync(root + "public" + DOM_TO_PPTX_PATH);
  assert.equal(createHash("sha256").update(file).digest("hex"), "65014dd9830201356b9c76a304d20c43b5171da079725a3d2facb89a54a5fea5");
  const text = file.toString("utf8");
  const marked = [...new Set([...text.matchAll(/CreativeMind patch (\d+)/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  assert.deepEqual(marked, [1, 2, 3, 4, 5, 6], "כל תיקון מסומן בקובץ");
  const dir = root + "public/vendor/dom-to-pptx/2.1.3/";
  assert.ok(statSync(dir + "LICENSE.txt").size > 0 && statSync(dir + "creativemind.patch").size > 0, "הרישיון וקובץ ה-patch לצד הקובץ");
});

test("appOrigin: רק origin מנורמל — https, או http בכתובת מקומית; נתיב, לוכסן, תו של CSP, צורה לא מנורמלת או טיפוס אחר — null", () => {
  for (const ok of ["https://app.example.org", "https://app.example.org:8443", "http://127.0.0.1:3100", "http://localhost:3000"]) assert.equal(appOrigin(ok), ok, ok);
  for (const bad of ["https://app.example.org/", "https://app.example.org/x", "http://app.example.org", "https://a.org; script-src *", "https://a.org 'unsafe-eval'",
    "javascript:alert(1)", "data:text/html,x", "https://user:pw@a.org", "", 5, null, { origin: ORIGIN }, "https://" + "a".repeat(200) + ".org"]) {
    assert.equal(appOrigin(bad), null, JSON.stringify(bad));
  }
  // צורות שעוברות את הדקדוק, וההחלטה על הפרוטוקול נעשית על המארח המפורק (0x7f.1 ← 127.0.0.1, כתובת מקומית) — רק ההשוואה ל-origin המנורמל
  // דוחה אותן, וכך המחרוזת שנכנסת ל-CSP ולכתובת של הספרייה היא בדיוק זו שנבדקה (ו-location.origin של דפדפן תמיד מנורמל)
  for (const bad of ["http://0x7f.1:3100", "http://2130706433:3100", "https://APP.example.org", "https://app.example.org:443"]) {
    assert.equal(appOrigin(bad), null, bad);
  }
});

test("מסמך הייצוא: הספרייה וסקריפט הייצוא עם ה-nonce, connect-src רק למקור של האפליקציה, ובלי סקריפט המדידה", () => {
  const r = assembleDeck({ deck: deckWithNotes, design, images: new Map(), exportFor: { origin: ORIGIN } });
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(r.document)?.[1] ?? "";
  assert.match(csp, new RegExp(`connect-src ${ORIGIN.replace(/\./g, "\\.")};`));
  const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
  assert.ok(nonce && r.document.includes(`<script nonce="${nonce}" src="${ORIGIN}${DOM_TO_PPTX_PATH}"></script>`), "הספרייה נטענת מהאפליקציה עם ה-nonce");
  assert.equal((r.document.match(/<script/g) ?? []).length, 2, "שני סקריפטים בלבד: הספרייה וסקריפט הייצוא");
  assert.ok(r.document.includes('"cm-pptx"') && !r.document.includes('"cm-measure"'), "סקריפט הייצוא ולא המדידה");
  assert.ok(r.document.includes(`${ORIGIN}${FONT_ROUTE}/heebo/heebo-hebrew-400-normal.woff`), "תוכנית הגופנים מצביעה על הנתיב של האפליקציה");
  assert.ok(r.document.includes("font-src data:"), "הגופנים לתצוגה נשארים data: — אותה פריסה כמו בעורך");
  // הערות המרצה: לא בשקופיות (אלמנט נוסף היה משנה את :last-child של המעצב) אלא בפרמטרים של סקריפט הייצוא, שמוסיף אותן אחרי
  // ההקפאה — לכל שקופית עם הערות, גם לשקופית שלא עוצבה, ו-"<" מוחלף כך שהתגיות לא סוגרות את הסקריפט
  const doc = new domWindow.DOMParser().parseFromString(r.document, "text/html");
  assert.equal(doc.querySelector("[data-pptx-notes]"), null, "אין אלמנט של הערות במסמך");
  const expected = Object.fromEntries(deckWithNotes.slides.filter((s) => s.notes.trim()).map((s) => [s.id, s.notes]));
  assert.ok(Object.keys(expected).length >= 3 && expected[s1.id] === "<b>לא תגית</b> & הערה" && expected[s2.id]);
  assert.ok(r.document.includes(`"notes":${JSON.stringify(expected).replace(/</g, "\\u003c")}`), "ההערות בפרמטרים של הסקריפט, עם \"<\" מוחלף");
  assert.equal(doc.querySelectorAll("b").length, 0, "התגיות בהערות לא הפכו לאלמנטים");
});

test("xmlSafeText: תו בקרה שאסור ב-XML, U+FFFE/U+FFFF וחצי זוג בודד — רווח; טאב, ירידת שורה, CR, עברית ואימוג'י — כמו שהם", () => {
  assert.equal(xmlSafeText("שורה\u000bשבורה\u0001\u0000\u001f\u000c\ufffe\uffff"), "שורה שבורה      ");
  assert.equal(xmlSafeText("א\tב\nג\rד 😀 \u007f"), "א\tב\nג\rד 😀 \u007f");
  assert.equal(xmlSafeText("x\ud83dy\ude00z"), "x y z", "חצאי זוג בודדים");
});

test("מסמך הייצוא: בלי תווים שאסורים ב-XML — לא בטקסט של השקופית ולא בהערות", () => {
  const dirty = { ...deck, slides: deck.slides.map((s, i) => (i === 0 ? { ...s, title: "כותרת\u000bשבורה", notes: "הערה\u000bעם\u0001תו" } : s)) };
  const dirtyDesign: DeckDesign = { ...design, slides: { [s1.id]: { html: `<section class="slide" data-slide="${s1.id}" dir="rtl"><h1>כותרת\u000bשבורה</h1></section>`, css: "", content_hash: slideContentHash(dirty.slides[0]) } } };
  const r = assembleDeck({ deck: dirty, design: dirtyDesign, images: new Map(), exportFor: { origin: ORIGIN } });
  const doc = new domWindow.DOMParser().parseFromString(r.document, "text/html");
  assert.equal(doc.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim(), "כותרת שבורה");
  assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(doc.querySelector("section")?.textContent ?? ""), "בטקסט של השקופית");
  assert.ok(r.document.includes('"notes":{"' + s1.id + '":"הערה עם תו"') && !r.document.includes("\\u000b") && !r.document.includes("\\u0001"), "בהערות");
  // ובתצוגה הטקסט לא משתנה — הניקוי רק בייצוא
  assert.match(assembleDeck({ deck: dirty, design: dirtyDesign, images: new Map() }).document, /כותרת\u000bשבורה/);
});

test("מסמך התצוגה לא השתנה: בלי הערות מרצה, connect-src 'none', וסקריפט המדידה; מקור לא תקין בייצוא — זריקה", () => {
  const r = assembleDeck({ deck: deckWithNotes, design, images: new Map() });
  assert.ok(r.document.includes("connect-src 'none'") && r.document.includes('"cm-measure"') && !r.document.includes("data-pptx-notes") && !r.document.includes(DOM_TO_PPTX_PATH));
  assert.throws(() => assembleDeck({ deck, design, images: new Map(), exportFor: { origin: "https://evil.org; script-src *" } }), /invalid export origin/);
});

test("exportScript: token בפורמט שלנו בלבד, ו-\"<\" בפרמטרים לא סוגר את תגית הסקריפט", () => {
  assert.throws(() => exportScript("not-a-token", { plan: {}, lang: "he-IL", notes: {} }), /invalid token/);
  const s = exportScript("a".repeat(32), { plan: { "</script><script>alert(1)</script>": { 400: ["x"] } }, lang: "he-IL", notes: { x: "</script>" } });
  assert.ok(!s.includes("</script>") && s.includes("\\u003c/script>"));
});

test("תוכנית הגופנים: לכל משקל של המשפחה — הקובץ העברי והלטיני בפורמט WOFF, וכל קישור מוביל לקובץ שהנתיב מגיש", () => {
  const plan = exportFontPlan(["Heebo", "IBM Plex Sans Hebrew"], ORIGIN);
  assert.deepEqual(Object.keys(plan.Heebo), ["100", "200", "300", "400", "500", "600", "700", "800", "900"]);
  for (const urls of [...Object.values(plan.Heebo), ...Object.values(plan["IBM Plex Sans Hebrew"])]) {
    assert.equal(urls.length, 2);
    for (const url of urls) {
      const m = new RegExp(`^${ORIGIN}${FONT_ROUTE}/([^/]+)/([^/]+)$`).exec(url);
      assert.ok(m && fontFile(m[1], m[2]), url);
    }
  }
  assert.throws(() => exportFontPlan(["Comic Sans"], ORIGIN), /outside the list/);
});

test("fontFile: רק WOFF של משפחה מהרשימה, באחד המשקלים שלה ובתת-קבוצה עברית או לטינית; כל השאר — null", () => {
  assert.ok(fontFile("heebo", "heebo-latin-700-normal.woff"));
  assert.ok(fontFile("ibm-plex-sans-hebrew", "ibm-plex-sans-hebrew-hebrew-400-normal.woff"), "משפחה שיש 'hebrew' בשם שלה");
  for (const [dir, file] of [["heebo", "heebo-hebrew-400-normal.woff2"], ["heebo", "../heebo/heebo-hebrew-400-normal.woff"], ["..", "heebo-hebrew-400-normal.woff"],
    ["heebo", "alef-hebrew-400-normal.woff"], ["alef", "alef-hebrew-300-normal.woff"], ["heebo", "heebo-latin-ext-400-normal.woff"], ["comic", "comic-hebrew-400-normal.woff"],
    ["heebo", "heebo-hebrew-400-italic.woff"], [["heebo"], "x"], ["heebo", null]] as [unknown, unknown][]) {
    assert.equal(fontFile(dir, file), null, JSON.stringify([dir, file]));
  }
});

test("pptxFileName: שם המצגת בלי תווים אסורים ותווי בקרה, עד 100 תווים בלי לחתוך באמצע תו, ו-\"מצגת\" כשלא נשאר כלום", () => {
  assert.equal(pptxFileName("השקה: רבעון 4/2025?"), "השקה רבעון 4 2025.pptx");
  assert.equal(pptxFileName("  \u0000\t\n  "), "מצגת.pptx");
  assert.equal(pptxFileName("😀".repeat(150)), "😀".repeat(100) + ".pptx");
});

const P_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const slideXml = `<?xml version="1.0" encoding="UTF-8"?><p:sld ${P_NS}><p:cSld><p:spTree><p:sp><p:txBody>
<a:p><a:r><a:t>שלום Q4 2025</a:t></a:r></a:p>
<a:p><a:pPr algn="r"/><a:r><a:t>כבר עם pPr</a:t></a:r></a:p>
<a:p><a:r><a:t>English only</a:t></a:r></a:p>
</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
const xmlTools = { parse: (s: string) => new domWindow.DOMParser().parseFromString(s, "application/xml"), serialize: (d: Document) => new domWindow.XMLSerializer().serializeToString(d) };
// בבדיקות שלא עוסקות בתמונות: בלי המרה
const noImages: ImageTools = { toJpeg: async () => null };

test("finishPptx: rtl=\"1\" בכל פסקה שיש בה עברית — גם כשיש לה כבר pPr — ובפסקה באנגלית לא; קבצים אחרים לא משתנים", async () => {
  const zip = new JSZip();
  zip.file("ppt/slides/slide1.xml", slideXml);
  zip.file("ppt/presentation.xml", "<x>שלום</x>");
  const done = await finishPptx(await zip.generateAsync({ type: "uint8array" }), xmlTools, [], noImages);
  assert.deepEqual(done.missing, []);
  const out = await JSZip.loadAsync(done.data);
  const doc = xmlTools.parse(await out.file("ppt/slides/slide1.xml")!.async("string"));
  const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const paras = [...doc.getElementsByTagNameNS(A, "p")].map((p) => {
    const pPr = [...p.childNodes].find((c) => (c as Element).localName === "pPr") as Element | undefined;
    return [p.textContent?.trim(), pPr?.getAttribute("rtl") ?? null, pPr?.getAttribute("algn") ?? null];
  });
  assert.deepEqual(paras, [["שלום Q4 2025", "1", null], ["כבר עם pPr", "1", "r"], ["English only", null, null]]);
  assert.equal(await out.file("ppt/presentation.xml")!.async("string"), "<x>שלום</x>");
});

test("finishPptx: שקופית שאינה XML תקין — זריקה, ולא קובץ חצי מתוקן", async () => {
  const zip = new JSZip();
  zip.file("ppt/slides/slide1.xml", "<p:sld><a:p>שבור");
  await assert.rejects(finishPptx(await zip.generateAsync({ type: "uint8array" }), xmlTools, [], noImages), /not valid XML/);
});

// חבילה במבנה שהספרייה כותבת (updatePresentationXML ו-updateRelsPresentationXML ב-dist): Heebo רגיל ומודגש, כל אחד עם קשר וקובץ
type Pkg = { slots?: string; rels?: string; files?: Record<string, Uint8Array | string>; presentation?: boolean };
async function fontPkg({ slots = '<p:regular r:id="rId9"/><p:bold r:id="rId10"/>', rels, files, presentation = true }: Pkg = {}) {
  const zip = new JSZip();
  if (presentation) {
    zip.file("ppt/presentation.xml", `<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:embeddedFontLst><p:embeddedFont><p:font typeface="Heebo"/>${slots}</p:embeddedFont></p:embeddedFontLst></p:presentation>`);
  }
  zip.file("ppt/_rels/presentation.xml.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels ?? '<Relationship Id="rId9" Target="fonts/9.fntdata" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font"/><Relationship Id="rId10" Target="fonts/10.fntdata" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font"/>'}</Relationships>`);
  for (const [name, body] of Object.entries(files ?? { "ppt/fonts/9.fntdata": new Uint8Array([1, 2, 3]), "ppt/fonts/10.fntdata": new Uint8Array([4, 5]) })) zip.file(name, body);
  return zip.generateAsync({ type: "uint8array" });
}
const HEEBO = [{ name: "Heebo", bold: false }, { name: "Heebo", bold: true }];

test("finishPptx: כל מקום שביקשנו מוטמע — המשפחה, המקום, הקשר והקובץ — ואז missing ריק", async () => {
  assert.deepEqual((await finishPptx(await fontPkg(), xmlTools, HEEBO, noImages)).missing, []);
  // יעד מוחלט מהשורש של החבילה
  const abs = '<Relationship Id="rId9" Target="/ppt/fonts/9.fntdata"/><Relationship Id="rId10" Target="/ppt/fonts/10.fntdata"/>';
  assert.deepEqual((await finishPptx(await fontPkg({ rels: abs }), xmlTools, HEEBO, noImages)).missing, []);
});

test("finishPptx: מקום שלא הוטמע — המשפחה שלו ב-missing, פעם אחת, והקובץ עדיין חוזר עם rtl", async () => {
  const cases: [string, Pkg, typeof HEEBO][] = [
    ["בלי המקום המודגש", { slots: '<p:regular r:id="rId9"/>' }, HEEBO],
    ["בלי הקשר", { rels: '<Relationship Id="rId9" Target="fonts/9.fntdata"/>' }, HEEBO],
    ["בלי הקובץ", { files: { "ppt/fonts/9.fntdata": new Uint8Array([1]) } }, HEEBO],
    ["קובץ ריק", { files: { "ppt/fonts/9.fntdata": new Uint8Array([1]), "ppt/fonts/10.fntdata": new Uint8Array(0) } }, HEEBO],
    ["בלי אף מקום", { slots: "" }, HEEBO],
  ];
  for (const [label, pkg, fonts] of cases) assert.deepEqual((await finishPptx(await fontPkg(pkg), xmlTools, fonts, noImages)).missing, ["Heebo"], label);
  // משפחה שלא הוטמעה בכלל, לצד אחת שכן
  assert.deepEqual((await finishPptx(await fontPkg(), xmlTools, [...HEEBO, { name: "Assistant", bold: false }], noImages)).missing, ["Assistant"]);
  const withSlide = await JSZip.loadAsync(await fontPkg({ slots: "" }));
  withSlide.file("ppt/slides/slide1.xml", slideXml);
  const done = await finishPptx(await withSlide.generateAsync({ type: "uint8array" }), xmlTools, HEEBO, noImages);
  assert.deepEqual(done.missing, ["Heebo"]);
  assert.match(await (await JSZip.loadAsync(done.data)).file("ppt/slides/slide1.xml")!.async("string"), /rtl="1"/);
});

test("finishPptx: ביקשנו גופנים ואין ppt/presentation.xml — זריקה", async () => {
  await assert.rejects(finishPptx(await fontPkg({ presentation: false }), xmlTools, HEEBO, noImages), /presentation\.xml is missing/);
});

// התמונות (שלב 4ב): המרה מדומה — לפי הבית הראשון של ה-"PNG": 1 אטום (JPEG קטן יותר), 2 שקוף (null), 3 תקלה (זריקה), 4 אטום שה-JPEG שלו
// גדול יותר. ההמרה האמיתית, במקודד של הדפדפן — tests/browser/export-page.browser.mjs
const png = (kind: number, size: number, fill = 7) => new Uint8Array(size).fill(fill).map((v, i) => (i === 0 ? kind : v));
const fakeJpeg: ImageTools = {
  toJpeg: async (buf) => {
    const b = new Uint8Array(buf);
    if (b[0] === 2) return null;
    if (b[0] === 3) throw new Error("decode failed");
    const out = new Uint8Array(b[0] === 4 ? b.byteLength + 10 : Math.floor(b.byteLength / 4)).fill(b[1]);
    out[0] = 0xff;
    return out.buffer;
  },
};
// "ext:" — קשר חיצוני (TargetMode="External"): ה-Target הוא כתובת ולא חלק בחבילה, גם כשהוא נראה כמו נתיב יחסי
const rels = (targets: string[]) => `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${targets.map((t, i) => { const ext = t.startsWith("ext:"); const target = ext ? t.slice(4) : t; return `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${ext ? "hyperlink" : "image"}" Target="${target}"${ext ? ' TargetMode="External"' : ""}/>`; }).join("")}</Relationships>`;
async function mediaPkg(withJpegDefault: boolean) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>${withJpegDefault ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : ""}<Default Extension="png" ContentType="image/png"/></Types>`);
  zip.file("ppt/media/image-1-1.png", png(1, 4000));
  zip.file("ppt/media/image-2-1.png", png(1, 4000)); // אותו צילום בשקופית אחרת
  zip.file("ppt/media/image-3-1.png", png(2, 3000));
  zip.file("ppt/media/image-4-1.png", png(3, 3000));
  zip.file("ppt/media/image-5-1.png", png(4, 500));
  zip.file("ppt/media/image-5-2.svg", "<svg/>");
  zip.file("ppt/media/image-6-1.png", png(2, 3000)); // אותה תמונה שקופה פעמיים
  zip.file("ppt/slides/_rels/slide1.xml.rels", rels(["../media/image-1-1.png"]));
  zip.file("ppt/slides/_rels/slide2.xml.rels", rels(["../media/image-2-1.png"]));
  zip.file("ppt/slides/_rels/slide3.xml.rels", rels(["../media/image-3-1.png"]));
  zip.file("ppt/slides/_rels/slide4.xml.rels", rels(["../media/image-4-1.png"]));
  zip.file("ppt/slides/_rels/slide5.xml.rels", rels(["../media/image-5-1.png", "../media/image-5-2.svg", "ext:https://example.org/a.png", "ext:../media/image-1-1.png"]));
  zip.file("ppt/slides/_rels/slide6.xml.rels", rels(["../media/image-6-1.png"]));
  zip.file("ppt/notesSlides/_rels/notesSlide1.xml.rels", rels(["/ppt/media/image-2-1.png", "../slides/slide1.xml"]));
  return zip.generateAsync({ type: "uint8array" });
}
const targetsOf = async (zip: JSZip, name: string) => [...xmlTools.parse(await zip.file(name)!.async("string")).getElementsByTagName("Relationship")].map((r) => r.getAttribute("Target"));

test("finishPptx: תמונה אטומה ← JPEG (אם קטן יותר), שקופה ותקולה נשארות PNG, וכפילויות נשמרות פעם אחת — והקשרים מצביעים על מה שנשאר", async () => {
  const done = await finishPptx(await mediaPkg(false), xmlTools, [], fakeJpeg);
  const out = await JSZip.loadAsync(done.data);
  const files = Object.keys(out.files).filter((f) => f.startsWith("ppt/media/") && !out.files[f].dir).sort();
  assert.deepEqual(files, ["ppt/media/image-1-1.jpeg", "ppt/media/image-3-1.png", "ppt/media/image-4-1.png", "ppt/media/image-5-1.png", "ppt/media/image-5-2.svg"]);
  assert.deepEqual(done.media, { converted: 2, deduped: 2, failed: 1 }, "שני הצילומים הומרו, אחד מהם כפול; התמונה השקופה הכפולה; והתקולה");
  assert.equal((await out.file("ppt/media/image-1-1.jpeg")!.async("uint8array"))[0], 0xff);
  assert.deepEqual(await targetsOf(out, "ppt/slides/_rels/slide1.xml.rels"), ["../media/image-1-1.jpeg"]);
  assert.deepEqual(await targetsOf(out, "ppt/slides/_rels/slide2.xml.rels"), ["../media/image-1-1.jpeg"], "השקופית השנייה מצביעה על אותו קובץ");
  assert.deepEqual(await targetsOf(out, "ppt/slides/_rels/slide6.xml.rels"), ["../media/image-3-1.png"], "כפילות של PNG שקוף");
  assert.deepEqual(await targetsOf(out, "ppt/slides/_rels/slide5.xml.rels"), ["../media/image-5-1.png", "../media/image-5-2.svg", "https://example.org/a.png", "../media/image-1-1.png"],
    "JPEG גדול יותר, SVG וקישורים חיצוניים — כמו שהם, גם קישור חיצוני שנראה כמו הנתיב של תמונה שעברה");
  assert.deepEqual(await targetsOf(out, "ppt/notesSlides/_rels/notesSlide1.xml.rels"), ["/ppt/media/image-1-1.jpeg", "../slides/slide1.xml"], "Target מוחלט מהשורש");
  // כל Target פנימי מצביע על קובץ שקיים בחבילה
  for (const name of Object.keys(out.files).filter((f) => f.endsWith(".rels"))) {
    const dir = name.replace(/_rels\/[^/]+$/, "");
    const internal = [...xmlTools.parse(await out.file(name)!.async("string")).getElementsByTagName("Relationship")].filter((r) => r.getAttribute("TargetMode") !== "External").map((r) => r.getAttribute("Target"));
    for (const t of internal) {
      if (!t) continue;
      const path = t.startsWith("/") ? t.slice(1) : (dir + t).split("/").reduce((acc: string[], seg) => (seg === ".." ? acc.slice(0, -1) : [...acc, seg]), []).join("/");
      if (path.startsWith("ppt/media/")) assert.ok(out.file(path), `${name} → ${t}`);
    }
  }
  const ct = await out.file("[Content_Types].xml")!.async("string");
  assert.equal((ct.match(/Extension="jpeg"/g) ?? []).length, 1, "Default ל-jpeg נוסף");
});

test("finishPptx: Default ל-jpeg שכבר קיים לא מוכפל; ובלי שום המרה — סוגי התוכן והקשרים לא משתנים", async () => {
  const done = await finishPptx(await mediaPkg(true), xmlTools, [], fakeJpeg);
  const ct = await (await JSZip.loadAsync(done.data)).file("[Content_Types].xml")!.async("string");
  assert.equal((ct.match(/Extension="jpeg"/g) ?? []).length, 1);
  const none = await JSZip.loadAsync((await finishPptx(await mediaPkg(false), xmlTools, [], noImages)).data);
  assert.ok(!(await none.file("[Content_Types].xml")!.async("string")).includes('Extension="jpeg"'), "בלי המרה לא נוסף Default");
  assert.deepEqual(await targetsOf(none, "ppt/slides/_rels/slide1.xml.rels"), ["../media/image-1-1.png"]);
  assert.deepEqual(await targetsOf(none, "ppt/slides/_rels/slide2.xml.rels"), ["../media/image-1-1.png"], "גם בלי המרה — כפילות של PNG נשמרת פעם אחת");
});

