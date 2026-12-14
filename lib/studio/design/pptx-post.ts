import JSZip from "jszip";

/**
 * תיקונים על קובץ ה-PowerPoint אחרי הייצוא (Presentation Studio V2, שלב 4א) — בדפדפן, על הקובץ שחזר ממסמך הייצוא (export-page.ts).
 * קובץ טהור: ה-XML נקרא ונכתב דרך כלים שהקורא מעביר — DOMParser ו-XMLSerializer של הדפדפן, או של jsdom בבדיקות.
 *
 * הכיוון: dom-to-pptx לא כותבת rtl בשום מקום (המילה לא מופיעה בקוד שלה), ופסקה בעברית בלי rtl="1" נשברת ב-PowerPoint בסדר הלא נכון
 * של קטעי האנגלית והמספרים ושל הפיסוק. מועבר מהניסוי (src/pptx.mjs, ‏addRtlToHebrewParagraphs): rtl="1" על a:pPr בכל פסקה שיש בה אות
 * עברית, ו-a:pPr חדש כשאין. החלק הראשון של תיקון הכיוון — יישור מפורש — רץ לפני הייצוא, בתוך המסמך.
 */

export type XmlTools = { parse: (xml: string) => Document; serialize: (doc: Document) => string };

const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const HEBREW = /[\u0590-\u05FF]/;
const SLIDE = /^ppt\/slides\/slide\d+\.xml$/;

/** הקובץ עם rtl="1" בכל פסקה בעברית. XML שלא נקרא — זריקה (ערוץ כשל אחד, K11): קובץ חצי מתוקן לא יוצא */
export async function addRtlToHebrewParagraphs(data: ArrayBuffer | Uint8Array, xml: XmlTools): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(data);
  for (const name of Object.keys(zip.files).filter((f) => SLIDE.test(f))) {
    const doc = xml.parse(await zip.file(name)!.async("string"));
    if (doc.getElementsByTagName("parsererror").length) throw new Error(`pptx: ${name} is not valid XML`);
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
  return zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
}

/**
 * שם הקובץ להורדה: שם המצגת, בלי התווים שמערכות קבצים לא מתירות ובלי תווי בקרה, עד 100 תווים — בתווים ולא ביחידות UTF-16, כדי לא
 * לחתוך באמצע תו — ו-"מצגת" כשלא נשאר כלום
 */
export function pptxFileName(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return `${Array.from(clean).slice(0, 100).join("").trim() || "מצגת"}.pptx`;
}
