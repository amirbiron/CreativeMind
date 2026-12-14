import JSZip from "jszip";
import type { FontSlot } from "./export-page";

/**
 * תיקונים על קובץ ה-PowerPoint אחרי הייצוא (Presentation Studio V2, שלב 4א) — בדפדפן, על הקובץ שחזר ממסמך הייצוא (export-page.ts).
 * קובץ טהור: ה-XML נקרא ונכתב דרך כלים שהקורא מעביר — DOMParser ו-XMLSerializer של הדפדפן, או של jsdom בבדיקות.
 *
 * הכיוון: dom-to-pptx לא כותבת rtl בשום מקום (המילה לא מופיעה בקוד שלה), ופסקה בעברית בלי rtl="1" נשברת ב-PowerPoint בסדר הלא נכון
 * של קטעי האנגלית והמספרים ושל הפיסוק. מועבר מהניסוי (src/pptx.mjs, ‏addRtlToHebrewParagraphs): rtl="1" על a:pPr בכל פסקה שיש בה אות
 * עברית, ו-a:pPr חדש כשאין. החלק הראשון של תיקון הכיוון — יישור מפורש — רץ לפני הייצוא, בתוך המסמך.
 *
 * הגופנים: גופן שלא הצליח להיטמע הספרייה בולעת (רק console.error), ולכן בודקים על הקובץ עצמו שכל מקום שביקשנו (FontSlot מהמסמך)
 * באמת שם — כמו ש-PowerPoint קורא אותו: p:embeddedFont עם p:font typeface של המשפחה ב-ppt/presentation.xml, ובתוכו p:regular או
 * p:bold עם r:id; הקשר עם ה-Id הזה ב-ppt/_rels/presentation.xml.rels; והקובץ שהוא מצביע עליו (fonts/N.fntdata), לא ריק. המבנה —
 * כמו שהספרייה כותבת אותו (updatePresentationXML ו-updateRelsPresentationXML ב-dist). מקום שחסר — המשפחה שלו חוזרת ב-missing, והעורך
 * מוריד את הקובץ עם שורת אזהרה (החלטה של אמיר, 14.12.2026).
 */

export type XmlTools = { parse: (xml: string) => Document; serialize: (doc: Document) => string };

const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const HEBREW = /[\u0590-\u05FF]/;
const SLIDE = /^ppt\/slides\/slide\d+\.xml$/;

/**
 * הקובץ אחרי הייצוא: rtl="1" בכל פסקה בעברית, ו-missing — המשפחות (בלי כפילות, לפי הסדר) שמקום שביקשנו להן לא הוטמע. XML שלא נקרא,
 * או קובץ בלי ppt/presentation.xml — זריקה (ערוץ כשל אחד, K11): קובץ חצי מתוקן לא יוצא
 */
export async function finishPptx(data: ArrayBuffer | Uint8Array, xml: XmlTools, fonts: readonly FontSlot[]): Promise<{ data: ArrayBuffer; missing: string[] }> {
  const zip = await JSZip.loadAsync(data);
  const missing = await missingFonts(zip, xml, fonts);
  await addRtl(zip, xml);
  return { data: await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" }), missing };
}

async function readXml(zip: JSZip, name: string, xml: XmlTools): Promise<Document> {
  const file = zip.file(name);
  if (!file) throw new Error(`pptx: ${name} is missing`);
  const doc = xml.parse(await file.async("string"));
  if (doc.getElementsByTagName("parsererror").length) throw new Error(`pptx: ${name} is not valid XML`);
  return doc;
}

async function missingFonts(zip: JSZip, xml: XmlTools, fonts: readonly FontSlot[]): Promise<string[]> {
  if (!fonts.length) return [];
  const pres = await readXml(zip, "ppt/presentation.xml", xml);
  const rels = zip.file("ppt/_rels/presentation.xml.rels") ? await readXml(zip, "ppt/_rels/presentation.xml.rels", xml) : null;
  const targets = new Map<string, string>();
  for (const r of rels ? [...rels.getElementsByTagNameNS(REL_NS, "Relationship")] : []) {
    const id = r.getAttribute("Id"), target = r.getAttribute("Target");
    if (id && target) targets.set(id, target);
  }
  const missing: string[] = [];
  for (const { name, bold } of fonts) {
    const entry = [...pres.getElementsByTagNameNS(P_NS, "embeddedFont")]
      .find((e) => [...e.getElementsByTagNameNS(P_NS, "font")].some((f) => f.getAttribute("typeface") === name));
    const slot = entry?.getElementsByTagNameNS(P_NS, bold ? "bold" : "regular")[0];
    const target = slot ? targets.get(slot.getAttributeNS(R_NS, "id") ?? "") : undefined;
    // יעד של קשר הוא יחסי לתיקייה של החלק (ppt/), או מוחלט מהשורש של החבילה כשהוא מתחיל ב-"/"
    const file = target ? zip.file(target.startsWith("/") ? target.slice(1) : `ppt/${target}`) : null;
    const embedded = file ? (await file.async("uint8array")).byteLength > 0 : false;
    if (!embedded && !missing.includes(name)) missing.push(name);
  }
  return missing;
}

async function addRtl(zip: JSZip, xml: XmlTools): Promise<void> {
  for (const name of Object.keys(zip.files).filter((f) => SLIDE.test(f))) {
    const doc = await readXml(zip, name, xml);
    for (const p of [...doc.getElementsByTagNameNS(A_NS, "p")]) {
      const text = [...p.getElementsByTagNameNS(A_NS, "t")].map((t) => t.textContent ?? "").join("");
      if (!HEBREW.test(text)) continue;
      let pPr = [...p.childNodes].find((c): c is Element => c.nodeType === 1 && (c as Element).localName === "pPr");
      if (!pPr) {
        pPr = doc.createElementNS(A_NS, "a:pPr");
        p.insertBefore(pPr, p.firstChild);
      }
      pPr.setAttribute("rtl", "1");
    }
    zip.file(name, xml.serialize(doc));
  }
}

/**
 * שם הקובץ להורדה: שם המצגת, בלי התווים שמערכות קבצים לא מתירות ובלי תווי בקרה, עד 100 תווים — בתווים ולא ביחידות UTF-16, כדי לא
 * לחתוך באמצע תו — ו-"מצגת" כשלא נשאר כלום
 */
export function pptxFileName(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return `${Array.from(clean).slice(0, 100).join("").trim() || "מצגת"}.pptx`;
}
