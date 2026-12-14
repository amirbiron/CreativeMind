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
 *
 * המשקל (שלב 4ב, החלטה 5 וההחלטות של אמיר, 14.12.2026): הספרייה שומרת כל תמונה כ-PNG בכפול מגודל התצוגה (getProcessedImage ב-dist),
 * ובמצגת בית הקפה של הניסוי שבעה צילומים הגיעו ל-27.3MB. כל PNG אטום — שאין בו אף פיקסל שקוף — נשמר כ-JPEG באותה רזולוציה, באיכות
 * 0.9 (jpeg.ts), ורק אם הוא יוצא קטן יותר. PNG עם שקיפות (פינות מעוגלות, צורה על רקע שקוף) נשאר. נמדד: צילום של 4MB ← כ-260KB, רקע
 * במעבר צבע של 1.45MB ← 33KB, ופס אטום של גרף (צבע אחד) ← JPEG זהה לו פיקסל אחר פיקסל; התוויות והמספרים של הגרף ממילא טקסט (החלטה 3).
 * אחר כך תמונות שהבתים שלהן זהים (אותו צילום בשתי שקופיות, באותו גודל) נשמרות פעם אחת, וכל הקשרים מצביעים עליה. הקובץ עובר לסיומת
 * .jpeg — ‏[Content_Types].xml של pptxgenjs כותב תמיד Default ל-jpeg ‏(makeXmlContTypes ב-dist), וזה נבדק כאן ומתווסף אם חסר — וה-Target
 * בכל קובץ קשרים מתעדכן. לתמונות אין Override בסוגי התוכן, כך ששינוי השם לא משאיר רשומה יתומה. הטקסט בשקופיות לא משתנה.
 */

export type XmlTools = { parse: (xml: string) => Document; serialize: (doc: Document) => string };
/**
 * ההמרה של תמונה, מהקורא (jpeg.ts בדפדפן): ה-PNG ← JPEG, או null כשיש בו שקיפות. זורקת כשהתמונה לא נפתחה או לא קודדה — ואז היא
 * נשארת PNG ונספרת ב-failed: ההמרה רק מקטינה את הקובץ, והקובץ בלעדיה תקין
 */
export type ImageTools = { toJpeg: (png: ArrayBuffer) => Promise<ArrayBuffer | null> };
/** מה קרה לתמונות: כמה הומרו ל-JPEG, כמה כפילויות הוסרו, וכמה לא הומרו בגלל שגיאה */
export type MediaReport = { converted: number; deduped: number; failed: number };

const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const HEBREW = /[\u0590-\u05FF]/;
const SLIDE = /^ppt\/slides\/slide\d+\.xml$/;
const MEDIA = /^ppt\/media\/[^/]+$/;
const CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types";

/**
 * הקובץ אחרי הייצוא: rtl="1" בכל פסקה בעברית, התמונות הקלות (JPEG לכל PNG אטום, בלי כפילויות), ו-missing — המשפחות (בלי כפילות, לפי
 * הסדר) שמקום שביקשנו להן לא הוטמע. XML שלא נקרא, או קובץ בלי ppt/presentation.xml — זריקה (ערוץ כשל אחד, K11): קובץ חצי מתוקן לא יוצא
 */
export async function finishPptx(data: ArrayBuffer | Uint8Array, xml: XmlTools, fonts: readonly FontSlot[], images: ImageTools): Promise<{ data: ArrayBuffer; missing: string[]; media: MediaReport }> {
  const zip = await JSZip.loadAsync(data);
  const missing = await missingFonts(zip, xml, fonts);
  await addRtl(zip, xml);
  const media = await lighterMedia(zip, xml, images);
  return { data: await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" }), missing, media };
}

/** נתיב בתוך החבילה, בלי "." ו-"..": ‏ppt/slides/../media/a.png ← ppt/media/a.png. נתיב שיוצא מהחבילה — null */
function normalize(path: string): string | null {
  const out: string[] = [];
  for (const seg of path.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") { if (!out.length) return null; out.pop(); } else out.push(seg);
  }
  return out.join("/");
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.byteLength === b.byteLength && a.every((v, i) => v === b[i]);

async function lighterMedia(zip: JSZip, xml: XmlTools, images: ImageTools): Promise<MediaReport> {
  const media = () => Object.keys(zip.files).filter((f) => MEDIA.test(f) && !zip.files[f].dir).sort();
  // 1. ‏PNG אטום ← JPEG, אם הוא קטן יותר. השם החדש — אותו שם עם .jpeg, ורק אם אין כבר קובץ כזה
  const moved = new Map<string, string>();
  let converted = 0, failed = 0;
  for (const name of media().filter((f) => /\.png$/i.test(f))) {
    const next = name.replace(/\.png$/i, ".jpeg");
    if (zip.file(next)) continue;
    const png = await zip.file(name)!.async("arraybuffer");
    let jpeg: ArrayBuffer | null;
    try {
      jpeg = await images.toJpeg(png);
    } catch {
      // ההמרה רק מקטינה: התמונה נשארת PNG, והקורא מקבל את המספר ב-failed ורושם אותו
      failed++;
      continue;
    }
    if (!jpeg || jpeg.byteLength >= png.byteLength) continue;
    zip.remove(name);
    zip.file(next, jpeg);
    moved.set(name, next);
    converted++;
  }
  // 2. כפילויות: אותם בתים בדיוק — הראשון לפי השם נשאר, והקשרים של האחרים עוברים אליו
  const kept: { name: string; bytes: Uint8Array }[] = [];
  const same = new Map<string, string>();
  for (const name of media()) {
    const bytes = await zip.file(name)!.async("uint8array");
    const twin = kept.find((k) => sameBytes(k.bytes, bytes));
    if (twin) { same.set(name, twin.name); zip.remove(name); } else kept.push({ name, bytes });
  }
  // 3. הקשרים: כל Target פנימי שמצביע על קובץ שעבר — לשם החדש, באותה תיקייה (כל התמונות ב-ppt/media)
  const final = (p: string) => { const a = moved.get(p) ?? p; return same.get(a) ?? a; };
  if (moved.size || same.size) {
    for (const relsName of Object.keys(zip.files).filter((f) => /(^|\/)_rels\/[^/]+\.rels$/.test(f))) {
      const dir = relsName.replace(/_rels\/[^/]+$/, "");
      const doc = await readXml(zip, relsName, xml);
      let changed = false;
      for (const rel of [...doc.getElementsByTagNameNS(REL_NS, "Relationship")]) {
        const target = rel.getAttribute("Target");
        if (!target || rel.getAttribute("TargetMode") === "External") continue;
        const resolved = target.startsWith("/") ? normalize(target.slice(1)) : normalize(dir + target);
        if (!resolved) continue;
        const next = final(resolved);
        if (next === resolved) continue;
        rel.setAttribute("Target", target.slice(0, target.lastIndexOf("/") + 1) + next.slice(next.lastIndexOf("/") + 1));
        changed = true;
      }
      if (changed) zip.file(relsName, xml.serialize(doc));
    }
  }
  // 4. סוגי התוכן: Default ל-jpeg, אם הומרה תמונה ואין
  if (converted) {
    const doc = await readXml(zip, "[Content_Types].xml", xml);
    const has = [...doc.getElementsByTagNameNS(CT_NS, "Default")].some((d) => d.getAttribute("Extension")?.toLowerCase() === "jpeg");
    if (!has) {
      const d = doc.createElementNS(CT_NS, "Default");
      d.setAttribute("Extension", "jpeg");
      d.setAttribute("ContentType", "image/jpeg");
      doc.documentElement.insertBefore(d, doc.documentElement.firstChild);
      zip.file("[Content_Types].xml", xml.serialize(doc));
    }
  }
  return { converted, deduped: same.size, failed };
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
