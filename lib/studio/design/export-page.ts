/**
 * הייצוא ל-PowerPoint (Presentation Studio V2, שלב 4א) — פונקציה אחת שרצה **בתוך ה-iframe** של מסמך הייצוא, מהסקריפט שלנו (עם nonce,
 * ‏exportScript למטה), אחרי הספרייה dom-to-pptx (public/vendor/dom-to-pptx). לכן היא עצמאית, כמו measureInPage: בלי ייבוא ובלי
 * משתנה מחוץ לגוף שלה. היא נשלחת כטקסט (Function.prototype.toString), ובדיקת הדפדפן מול האפליקציה הבנויה מוודאת שהטקסט שהקומפיילר מפיק
 * עדיין רץ שם.
 *
 * מועבר מהניסוי (src/pptx.mjs, ‏exportPptx ו-prepareDomForExport), עם כל התיקונים שנבדקו בו (החלטה 8):
 * - יישור: text-align המחושב start/end הופך ל-right/left מפורש, כי הספרייה ממפה start תמיד ל-left (אין בה תמיכה ב-RTL).
 * - הקפאה: הסגנון המחושב של כל אלמנט נכתב לתוכו, לפני שמוסיפים אלמנטים — כך :first-child ו-:nth-child של המעצב לא זזים.
 * - pseudo-elements ← אלמנטים אמיתיים: הספרייה ממקמת pseudo-element לפי הקצה השמאלי של ההורה, וב-grid מימין לשמאל הוא מתהפך.
 * - רשימות: ol/ul שמסודרת ב-grid או ב-flex, או בלי סימני תבליט, הופכת ל-div — אחרת היא יוצאת כרשימה ממוספרת אנכית אחת.
 * החלק השני של תיקון הכיוון — rtl="1" על כל פסקה בעברית — רץ אחרי הייצוא, על הקובץ (pptx-post.ts).
 *
 * הגופנים: לכל משפחה ב-PowerPoint יש רק שני מקומות, רגיל ומודגש, והספרייה מכניסה כל משקל מתחת ל-600 למקום הרגיל וכל השאר למודגש
 * (classifyFontVariant ב-dist/dom-to-pptx.mjs). כשמוצהרים כמה משקלים לאותו מקום, היא ממזגת אותם, והמשקל הראשון שהוצהר מנצח — כך שהכרזה
 * על כל המשקלים של Heebo הייתה מטמיעה את ה-Thin (100) כ"רגיל". לכן ההטמעה ידנית (autoEmbedFonts: false), ולכל מקום — משקל אחד: 400
 * (או 700) אם הטקסט משתמש בו, ואחרת המשקל שהכי הרבה תווים כתובים בו; והקובץ שלו — המשקל המוצהר הקרוב, כמו שהדפדפן בוחר. הקבצים —
 * WOFF מהשרת שלנו (תוכנית הגופנים מ-font-faces.ts): woff2 היה מפעיל בספרייה מפענח WASM שמריץ new Function, וה-CSP חוסם אותו.
 * גופן שלא הצליח להיטמע (הורדה שנכשלה, קובץ פגום) הספרייה בולעת — רק console.error, והקובץ יוצא בלעדיו (exportToPptx ב-dist). לכן
 * חוזרת גם רשימת המקומות שביקשנו (fonts), והעורך בודק אותם על הקובץ עצמו (finishPptx ב-pptx-post.ts).
 */

/** משפחה ← משקל ← הקישורים לקבצים (העברית והלטינית) */
export type FontPlan = Record<string, Record<string, string[]>>;
export type ExportOptions = { plan: FontPlan; lang: string };
/** מקום של גופן שביקשנו להטמיע: משפחה, ורגיל או מודגש */
export type FontSlot = { name: string; bold: boolean };
/** מה שחוזר מהייצוא: הקובץ, והמקומות שביקשנו להטמיע בו */
export type ExportResult = { data: ArrayBuffer; fonts: FontSlot[] };

/** הנתיב של הספרייה בתוך האפליקציה (public/). משתנה רק עם גרסה חדשה — ראו public/vendor/dom-to-pptx/2.1.3/README.md */
export const DOM_TO_PPTX_PATH = "/vendor/dom-to-pptx/2.1.3/dom-to-pptx.bundle.js";

export async function exportInPage(opts: ExportOptions): Promise<ExportResult> {
  const ROOT = "body > .cm-cell > section.slide";
  const HTML_NS = "http://www.w3.org/1999/xhtml";
  await document.fonts.ready;
  // התמונות: כל img סיים — נטען או נכשל — ועד 20 שניות. תמונה שלא נטענה יוצאת בלי התמונה (הספרייה מדלגת עליה)
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise<void>((done) => {
    img.addEventListener("load", () => done(), { once: true });
    img.addEventListener("error", () => done(), { once: true });
    setTimeout(done, 20_000);
  }))));
  const lib = (window as unknown as { domToPptx?: { exportToPptx?: (slides: HTMLElement[], options: object) => Promise<Blob> } }).domToPptx;
  if (!lib || typeof lib.exportToPptx !== "function") throw new Error("dom-to-pptx did not load");

  const slides = [...document.querySelectorAll<HTMLElement>(ROOT)];
  const els = slides.flatMap((s) => [s, ...s.querySelectorAll<HTMLElement>("*")]).filter((el) => el.namespaceURI === HTML_NS);

  // 1. יישור מפורש בטקסט מימין לשמאל
  for (const el of els) {
    const cs = getComputedStyle(el);
    if (cs.direction !== "rtl") continue;
    if (cs.textAlign === "start") el.style.textAlign = "right";
    else if (cs.textAlign === "end") el.style.textAlign = "left";
  }

  // 2. הקפאה ו-pseudo-elements: קודם אוספים הכול — גם את הסגנון של האלמנטים וגם את זה של ה-pseudo-elements — ורק אז משנים
  const plan = els.map((el) => {
    const pseudos: { flag: string; snapshot: Record<string, string> }[] = [];
    for (const [pseudo, flag] of [["::before", "b"], ["::after", "a"]]) {
      const cs = getComputedStyle(el, pseudo);
      if (cs.content === "none" || cs.content === "normal" || cs.display === "none") continue;
      const snapshot: Record<string, string> = {};
      for (let i = 0; i < cs.length; i++) snapshot[cs[i]] = cs.getPropertyValue(cs[i]);
      pseudos.push({ flag, snapshot });
    }
    const style = getComputedStyle(el);
    const frozen: Record<string, string> = {};
    for (let i = 0; i < style.length; i++) frozen[style[i]] = style.getPropertyValue(style[i]);
    return { el, frozen, pseudos };
  });
  for (const x of plan) for (const [p, v] of Object.entries(x.frozen)) x.el.style.setProperty(p, v);
  const off = document.createElement("style");
  off.textContent = '[data-cm-mat~="b"]::before{content:none!important}[data-cm-mat~="a"]::after{content:none!important}';
  document.head.appendChild(off);
  for (const { el, pseudos } of plan) {
    for (const { flag, snapshot } of pseudos) {
      const span = document.createElement("span");
      for (const [p, v] of Object.entries(snapshot)) if (p !== "content") span.style.setProperty(p, v);
      span.setAttribute("data-cm", "pseudo");
      if (flag === "b") el.insertBefore(span, el.firstChild); else el.appendChild(span);
      el.setAttribute("data-cm-mat", `${el.getAttribute("data-cm-mat") ?? ""} ${flag}`.trim());
    }
  }

  // 3. רשימות — אחרי ההקפאה, כך שהסגנון שה-ol/li קיבלו מהדפדפן כבר כתוב עליהם. רשימת תבליטים אנכית אמיתית נשארת רשימה
  const swap = (el: Element) => {
    const div = document.createElement("div");
    for (const a of [...el.attributes]) div.setAttribute(a.name, a.value);
    div.setAttribute("data-cm-list", el.tagName.toLowerCase());
    while (el.firstChild) div.appendChild(el.firstChild);
    el.replaceWith(div);
  };
  for (const list of slides.flatMap((s) => [...s.querySelectorAll("ol, ul")])) {
    if (!list.isConnected) continue;
    const items = [...list.children].filter((c) => c.tagName === "LI");
    const laidOut = /^(inline-)?(grid|flex)$/.test(getComputedStyle(list).display);
    const markers = items.some((li) => { const c = getComputedStyle(li); return c.display === "list-item" && c.listStyleType !== "none"; });
    if (!laidOut && markers) continue;
    items.forEach(swap);
    swap(list);
  }

  // 4. הגופנים להטמעה: כמה תווים כתובים בכל משקל של כל משפחה (המשפחה הראשונה ברשימה של font-family)
  const usage = new Map<string, Map<number, number>>();
  for (const s of slides) {
    const walker = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.nodeValue ?? "").trim();
      const p = n.parentElement;
      if (!text || !p) continue;
      const cs = getComputedStyle(p);
      const family = cs.fontFamily.split(",")[0].trim().replace(/^['"]|['"]$/g, "");
      const weight = parseInt(cs.fontWeight, 10) || 400;
      const byWeight = usage.get(family) ?? new Map<number, number>();
      byWeight.set(weight, (byWeight.get(weight) ?? 0) + text.length);
      usage.set(family, byWeight);
    }
  }
  // המשקל המוצהר שהדפדפן היה בוחר למשקל שלא הוצהר (CSS Fonts, font-weight matching): מעל 500 — קודם כבד יותר, מתחת ל-400 — קודם קל יותר
  const nearest = (declared: number[], want: number) => {
    if (declared.includes(want)) return want;
    const up = declared.filter((w) => w > want).sort((a, b) => a - b);
    const down = declared.filter((w) => w < want).sort((a, b) => b - a);
    return (want > 500 ? [...up, ...down] : [...down, ...up])[0];
  };
  const fonts: { name: string; weight: number; urls: string[] }[] = [];
  for (const [family, byWeight] of usage) {
    const available = opts.plan[family];
    if (!available) continue;
    const declared = Object.keys(available).map(Number).filter((w) => Number.isFinite(w));
    for (const bold of [false, true]) {
      const used = [...byWeight].filter(([w]) => (w >= 600) === bold);
      if (!used.length || !declared.length) continue;
      const preferred = bold ? 700 : 400;
      const pick = used.some(([w]) => w === preferred) ? preferred : used.sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
      const urls = available[String(nearest(declared, pick))];
      if (urls?.length) fonts.push({ name: family, weight: preferred, urls });
    }
  }

  const blob = await lib.exportToPptx(slides, { skipDownload: true, width: 13.333, height: 7.5, autoEmbedFonts: false, fonts, lang: opts.lang });
  return { data: await blob.arrayBuffer(), fonts: fonts.map((f) => ({ name: f.name, bold: f.weight >= 600 })) };
}

/**
 * הסקריפט של מסמך הייצוא: exportInPage, והקובץ חוזר לעורך ב-postMessage — כ-ArrayBuffer שמועבר (transfer) ולא מועתק, עם המקומות של
 * הגופנים שביקשנו. token — מזהה
 * ההרכבה, כמו במדידה: העורך מקבל רק את ההודעה של המסמך ששלח. הפרמטרים נכנסים כ-JSON, עם "<" מוחלף, כדי שלא יסגרו את תגית הסקריפט
 */
export function exportScript(token: string, opts: ExportOptions): string {
  if (!/^[0-9a-f]{16,64}$/.test(token)) throw new Error("exportScript: invalid token");
  const json = JSON.stringify(opts).replace(/</g, "\\u003c");
  return `(${exportInPage.toString()})(${json}).then(function (r) {
  parent.postMessage({ type: "cm-pptx", token: "${token}", data: r.data, fonts: r.fonts }, "*", [r.data]);
}, function (err) { parent.postMessage({ type: "cm-pptx-error", token: "${token}", message: String((err && err.message) || err).slice(0, 300) }, "*"); });`;
}
