import type { Box, Contrast, MeasureReport, SlideMeasure, TextMeasure } from "./measure-report.ts";

/**
 * המדידה של השקופיות (Presentation Studio V2, שלב 3א) — פונקציה אחת שרצה **בתוך ה-iframe**, מהסקריפט שלנו (עם nonce, ‏measureScript
 * למטה). לכן היא חייבת להיות עצמאית: בלי ייבוא בזמן ריצה, ובלי שום משתנה מחוץ לגוף שלה (הטיפוסים נמחקים בקומפילציה). היא נשלחת
 * כטקסט (Function.prototype.toString), ובדיקת הדפדפן מול האפליקציה הבנויה (tests/e2e/presentations-ui.e2e.mjs) מוודאת שהטקסט
 * שהקומפיילר של Next מפיק עדיין רץ שם.
 *
 * מועבר מהניסוי (src/measure.mjs, ‏measureInPage) עם כל התיקונים שלו: גבולות הטקסט לפי תיבות השורה, החפיפה, החיתוך והיציאה מהשקופית
 * לפי הדיו של הגליפים, וגלישה לפי שורות הטקסט ולא לפי scrollWidth. **בלי הלולאה של data-fit** (הקטנת גופן אוטומטית): זרוע A לא
 * משתמשת בה והכרטיס של ה-Slide Designer לא מזכיר אותה — והשארתה הייתה מקטינה טקסט בתצוגה כשהתכונה מופיעה במקרה.
 *
 * מחזירה דו"ח לכל שקופית: אלמנטי טקסט (מיקום, גודל, גלישה, חיתוך, יציאה מהשקופית, ניגודיות, גופן), חפיפות בין טקסטים, ואלמנטים
 * שאינם טקסט ויוצאים מהשקופית (bleed — מידע בלבד, כי חיתוך שוליים יכול להיות מכוון).
 */
export async function measureInPage(opts?: { largeTextPx?: number }): Promise<MeasureReport> {
  const LARGE = opts?.largeTextPx ?? 48;
  await document.fonts.ready;

  // השקופיות: ה-section הראשי בכל תא (div.cm-cell — ההרכבה שמה כל שקופית בתא משלה, ישירות ב-body). לא כל section.slide: section
  // מקונן שהמעצב כתב, עם data-slide משלו, היה נמדד כשקופית נוספת עם מזהה כפול, והטקסט שבתוכו היה נעלם מהשקופית האמיתית
  const ROOT = "body > .cm-cell > section.slide";
  const slides = [...document.querySelectorAll<HTMLElement>(ROOT)];
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const visible = (el: Element) => {
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && el.getClientRects().length > 0;
  };
  const slideOf = (el: Element) => el.closest(ROOT) as HTMLElement;
  // הגבולות של שקופית: התא הקבוע שלה (div.cm-cell, 1920 על 1080 — assemble.ts), ולא ה-section, שהמעצב יכול לתת לו גובה אחר
  const frameOf = (s: HTMLElement) => (s.closest(".cm-cell") as HTMLElement | null) ?? s;
  type Rect = { left: number; top: number; right: number; bottom: number };
  type Union = Rect & { width: number; height: number };

  // אלמנט טקסט: יש לו צומת טקסט ישיר שאינו ריק, <bdi> ישיר, או עטיפת הטקסט שלנו (span[data-cm="t"]) כילד ישיר.
  // ‏bdi והעטיפה עצמם הם חלק מההורה שלהם — כך המזהה בדו"ח הוא ה-data-el של האלמנט שהמודל עיצב
  const isWrap = (n: Node) => n.nodeType === 1 && (n as Element).tagName.toLowerCase() === "span" && (n as Element).getAttribute("data-cm") === "t";
  const isTextEl = (el: Element) => {
    if (el.namespaceURI !== "http://www.w3.org/1999/xhtml") return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "bdi" || tag === "br" || isWrap(el)) return false;
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && (n.nodeValue ?? "").trim()) return true;
      if (n.nodeType === 1 && ((n as Element).tagName.toLowerCase() === "bdi" || isWrap(n))) return true;
    }
    return false;
  };
  const keyOf = (el: Element, slide: Element) => {
    const id = el.getAttribute("data-el");
    if (id) return id;
    const all = [...slide.querySelectorAll("*")];
    return `${el.tagName.toLowerCase()}#${all.indexOf(el)}`;
  };
  // קטעי השורות של צמתי הטקסט בלבד. Range על כל תוכן האלמנט מחזיר גם את תיבת הגבול של כל אלמנט-ילד שנבחר כולו (CSSOM), למשל
  // מסגרת של span ‏inline-block, והיא אינה טקסט (שלב 2 של הניסוי: מסגרת שתלויה בכוונה 21px מחוץ לכותרת דווחה כגלישה)
  // כל קטע נושא את האלמנט שמכיל את צומת הטקסט שלו — למדדי הדיו לפי הגופן שלו (inkRects)
  const glyphRuns = (el: Element) => {
    const out: { rect: DOMRect; owner: Element }[] = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(n.nodeValue ?? "").trim()) continue;
      range.selectNodeContents(n);
      for (const x of range.getClientRects()) if (x.width > 0.5 && x.height > 0.5) out.push({ rect: x, owner: n.parentElement ?? el });
    }
    return out;
  };
  // גבולות הטקסט לפי תיבות השורה (line-height), לא לפי אזור התוכן של הגופן: עם line-height צפוף אזור התוכן חורג מהשורה (נמדד:
  // 5–11px ב-64px עם 1.1), והחריגה הזו לא נראית ולא נחתכת. בלי line-height מוגדר (normal) — אזור התוכן עצמו
  const textRects = (el: Element): Rect[] | null => {
    const rects = glyphRuns(el).map((r) => r.rect);
    if (!rects.length) return null;
    const lhRaw = getComputedStyle(el).lineHeight;
    const lh = lhRaw === "normal" ? null : parseFloat(lhRaw);
    return rects.map((x) => {
      if (!lh) return { left: x.left, right: x.right, top: x.top, bottom: x.bottom };
      const cy = (x.top + x.bottom) / 2;
      return { left: x.left, right: x.right, top: cy - lh / 2, bottom: cy + lh / 2 };
    });
  };
  // גבולות הדיו (הגליפים עצמם): קו הבסיס של כל קטע שורה = ראש אזור התוכן + ה-ascent של הגופן, ומעליו ומתחתיו ה-ascent וה-descent
  // של הדיו בפועל (canvas measureText). חפיפה, חיתוך ויציאה מהשקופית נמדדים לפי הדיו: מה שהעין רואה. נמדד בניסוי: "340%" ב-360px
  // עם line-height 1.05 — תיבת השורה 378px, הדיו 219px, ובלי המעבר לדיו הבדיקה דיווחה חפיפה עם השורה שמתחתיו, שלא נראית בצילום
  // קטע של צאצא בגופן אחר (למשל <small> בתוך כותרת) נמדד במדדים של הגופן שלו, ולא של הכותרת; כשכל הטקסט באותו גופן — בדיוק כמו
  // בניסוי: המדדים של האלמנט, על כל הטקסט שלו
  const ctx2d = document.createElement("canvas").getContext("2d");
  const fontOf = (x: Element) => { const cs = getComputedStyle(x); return `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; };
  const metrics = (font: string, text: string) => {
    if (!ctx2d) return null;
    ctx2d.font = font;
    const m = ctx2d.measureText(text || "א");
    return Number.isFinite(m.fontBoundingBoxAscent) && Number.isFinite(m.actualBoundingBoxAscent) ? m : null;
  };
  const inkRects = (el: Element): Rect[] | null => {
    const runs = glyphRuns(el);
    if (!runs.length) return null;
    const own = fontOf(el);
    const elMetrics = metrics(own, (el.textContent ?? "").trim());
    if (!elMetrics) return textRects(el);
    const byOwner = new Map<Element, TextMetrics>();
    return runs.map(({ rect: x, owner }) => {
      let m = elMetrics;
      if (owner !== el && fontOf(owner) !== own) {
        if (!byOwner.has(owner)) byOwner.set(owner, metrics(fontOf(owner), (owner.textContent ?? "").trim()) ?? elMetrics);
        m = byOwner.get(owner) as TextMetrics;
      }
      const base = x.top + m.fontBoundingBoxAscent;
      return { left: x.left, right: x.right, top: base - m.actualBoundingBoxAscent, bottom: base + m.actualBoundingBoxDescent };
    });
  };
  const union = (boxes: Rect[] | null): Union | null => {
    if (!boxes) return null;
    const l = Math.min(...boxes.map((x) => x.left)), t = Math.min(...boxes.map((x) => x.top));
    const r = Math.max(...boxes.map((x) => x.right)), b = Math.max(...boxes.map((x) => x.bottom));
    return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t };
  };
  const inkRect = (el: Element) => union(inkRects(el));
  const textRect = (el: Element) => union(textRects(el));
  const inter = (a: Rect, b: Rect) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 2 && h > 2 ? w * h : 0;
  };
  // חפיפה בין שני אלמנטי טקסט: לפי קטעי השורות, לא לפי המלבן החוסם — שני inline שנשברים על אותן שורות לא חופפים
  const overlapArea = (x: Element, y: Element) => {
    const a = inkRects(x), b = inkRects(y);
    if (!a || !b) return 0;
    let area = 0;
    for (const ra of a) for (const rb of b) area += inter(ra, rb);
    return area;
  };
  const outOfSlide = (rect: Rect, s: Rect) =>
    rect.left < s.left - 1 || rect.top < s.top - 1 || rect.right > s.right + 1 || rect.bottom > s.bottom + 1;
  // גלישה של האלמנט עצמו: הגובה הטבעי (height:auto, max-height:none) גדול מהגובה שקיבל, או קטעי השורות של הטקסט חורגים לרוחב
  // מתיבת הריפוד שלו. לא scrollHeight: הוא כולל את חריגת אזור התוכן של הגופן גם כשהגובה אוטומטי (false positive שנמדד). ולא
  // scrollWidth: הוא כולל גם צאצא ממוקם (absolute), כמו קו קישוט ב-::before שהמעצב שם בכוונה מחוץ לתיבה. אלמנט inline לא מגביל
  const ownOverflow = (el: HTMLElement) => {
    const cs = getComputedStyle(el);
    if (cs.display === "inline" || cs.display === "contents") return false;
    const box = el.getBoundingClientRect();
    const padLeft = box.left + parseFloat(cs.borderLeftWidth), padRight = box.right - parseFloat(cs.borderRightWidth);
    const lines = textRects(el);
    if (lines && lines.some((x) => x.left < padLeft - 1 || x.right > padRight + 1)) return true;
    // הגובה הטבעי: עם important, כדי לגבור גם על height:…!important מה-CSS של העיצוב; אחר כך הערך והעדיפות המקוריים חוזרים
    const saved = (["height", "max-height"] as const).map((prop) => [prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)] as const);
    el.style.setProperty("height", "auto", "important");
    el.style.setProperty("max-height", "none", "important");
    const natural = el.getBoundingClientRect().height;
    for (const [prop, value, priority] of saved) {
      if (value) el.style.setProperty(prop, value, priority);
      else el.style.removeProperty(prop);
    }
    const current = el.getBoundingClientRect().height;
    return natural > current + 1;
  };
  // האלמנט עצמו או אב שלו עם overflow שאינו visible, שהדיו של הטקסט חורג מהתיבה שלו — הטקסט נחתך
  const clippedBy = (el: Element) => {
    const s = slideOf(el);
    const tr = inkRect(el);
    if (!tr) return null;
    for (let p: Element | null = el; p && p !== s; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
      const pr = p.getBoundingClientRect();
      const box = { left: pr.left + p.clientLeft, top: pr.top + p.clientTop, right: pr.left + p.clientLeft + p.clientWidth, bottom: pr.top + p.clientTop + p.clientHeight };
      if (outOfSlide(tr, box)) return p;
    }
    return null;
  };

  // ניגודיות (WCAG): הבהירות היחסית עם הסף 0.03928 של הניסוי. בצבעים של 8 ביט הוא נותן אותה תוצאה כמו 0.04045 של WCAG 2.2
  // (contrastRatio ב-direction.ts): אין ערך שלם בין 10.02 ל-10.31 מתוך 255
  type Rgba = { r: number; g: number; b: number; a: number };
  const parseColor = (c: string): Rgba | null => {
    const m = /^rgba?\(([^)]+)\)$/.exec(c.trim());
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.some((x) => !Number.isFinite(x))) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const blend = (top: Rgba, bottom: Rgba): Rgba => ({
    r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1,
  });
  const lum = ({ r, g, b }: Rgba) => {
    const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a: Rgba, b: Rgba) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  // הרקע מתחת לנקודה: עוברים על הערימה מתחת לאלמנט הטקסט. תמונה, SVG, גרדיאנט ← "לא נבדק"
  const backgroundAt = (el: Element, x: number, y: number): { bg: Rgba } | { unchecked: string } => {
    const stack = document.elementsFromPoint(x, y);
    let i = stack.indexOf(el);
    if (i < 0) i = stack.findIndex((n) => n.contains(el));
    const layers: Rgba[] = [];
    for (let k = Math.max(i, 0); k < stack.length; k++) {
      const n = stack[k];
      if (n !== el && el.contains(n)) continue;
      const tag = n.tagName.toLowerCase();
      if (tag === "img" || tag === "canvas" || tag === "video" || n.namespaceURI === "http://www.w3.org/2000/svg") {
        if (n === el || el.contains(n)) continue;
        return { unchecked: `${tag} beneath text` };
      }
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== "none") return { unchecked: "gradient/background-image beneath text" };
      const c = parseColor(cs.backgroundColor);
      if (c === null) return { unchecked: `unparsed color ${cs.backgroundColor}` };
      if (c.a > 0) { layers.push(c); if (c.a >= 1) break; }
    }
    let bg: Rgba = { r: 255, g: 255, b: 255, a: 1 };
    for (let k = layers.length - 1; k >= 0; k--) bg = blend(layers[k], bg);
    return { bg };
  };

  // הטקסט שהשקופית מציגה בפועל: כל צומת טקסט שיש לו תיבה בגודל שאינו אפס, שההורה שלו נראה (visibility), ושהשקיפות המצטברת שלו ושל
  // האבות שלו אינה אפס — לפי הסדר, כמו textContent. כך העורך יודע אם טקסט מהתוכן הוסתר ב-CSS (display:none, ‏visibility:hidden,
  // ‏opacity:0 או גודל אפס), ולא רק אם הוא כתוב ב-HTML. צמתים של רווח נשארים, כדי ששתי מילים בשתי עטיפות לא יתחברו. מה שלא נתפס כאן:
  // טקסט שנחתך (clipped) או יוצא מהשקופית (out-of-bounds) — אלה פגמים משלהם
  const shownText = (s: HTMLElement) => {
    const parts: string[] = [];
    const walker = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const value = n.nodeValue ?? "";
      const p = n.parentElement;
      if (!value.trim()) { parts.push(value); continue; }
      if (!p || getComputedStyle(p).visibility !== "visible") continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      if (![...range.getClientRects()].some((r) => r.width > 0 && r.height > 0)) continue;
      let opacity = 1;
      for (let q: Element | null = p; q; q = q.parentElement) { const o = parseFloat(getComputedStyle(q).opacity); if (Number.isFinite(o)) opacity *= o; }
      if (opacity <= 0) continue;
      parts.push(value);
    }
    return parts.join("");
  };

  // שקיפות של אב מחלישה גם את הטקסט וגם רקע שבתוך אותה קבוצה, והחישוב כאן לא מרכיב אותה — אז הניגודיות "לא נבדקה", ולא "עברה"
  const ancestorOpacity = (el: Element) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (parseFloat(getComputedStyle(p).opacity) < 1) return true;
    return false;
  };

  const loadedFaces: { family: string; weight: string; status: string }[] = [];
  for (const f of document.fonts) loadedFaces.push({ family: f.family.replace(/^['"]|['"]$/g, ""), weight: f.weight, status: f.status });

  const report: MeasureReport = { slides: [], fonts: [] };
  for (const s of slides) {
    const sr = frameOf(s).getBoundingClientRect();
    const rel = (r: Rect | DOMRect | null): Box | null => (r ? { x: r1(r.left - sr.left), y: r1(r.top - sr.top), w: r1(r.right - r.left), h: r1(r.bottom - r.top) } : null);
    const els = [...s.querySelectorAll<HTMLElement>("*")].filter((el) => isTextEl(el) && visible(el));
    const texts: TextMeasure[] = [];
    for (const el of els) {
      const cs = getComputedStyle(el);
      const tr = textRect(el);
      const ink = inkRect(el);
      const fg = parseColor(cs.color);
      const size = parseFloat(cs.fontSize);
      let contrast: Contrast = { status: "unchecked", reason: "no text rect" };
      if (tr && fg && ancestorOpacity(el)) contrast = { status: "unchecked", reason: "ancestor opacity" };
      else if (tr && fg) {
        const pts = [[(tr.left + tr.right) / 2, (tr.top + tr.bottom) / 2], [tr.left + 4, tr.top + 4], [tr.right - 4, tr.bottom - 4]];
        let worst: { ratio: number } | null = null;
        let unchecked: string | null = null;
        for (const [x, y] of pts) {
          const b = backgroundAt(el, x, y);
          if ("unchecked" in b) { unchecked = b.unchecked; break; }
          const opacity = parseFloat(cs.opacity);
          const c = blend({ ...fg, a: fg.a * (Number.isFinite(opacity) ? opacity : 1) }, b.bg);
          const rt = ratio(c, b.bg);
          if (!worst || rt < worst.ratio) worst = { ratio: Math.round(rt * 100) / 100 };
        }
        if (unchecked !== null) contrast = { status: "unchecked", reason: unchecked };
        else if (worst) {
          const need = size >= LARGE || (size >= LARGE * 0.75 && parseInt(cs.fontWeight, 10) >= 700) ? 3 : 4.5;
          contrast = { status: worst.ratio >= need ? "pass" : "fail", ratio: worst.ratio, need };
        }
      }
      const family = cs.fontFamily.split(",")[0].trim().replace(/^['"]|['"]$/g, "");
      const faces = loadedFaces.filter((x) => x.family === family);
      texts.push({
        id: keyOf(el, s),
        tag: el.tagName.toLowerCase(),
        text: (el.textContent ?? "").trim().slice(0, 60),
        box: rel(el.getBoundingClientRect()),
        textBox: rel(tr),
        inkBox: rel(ink),
        fontSize: r1(size),
        fontWeight: cs.fontWeight,
        overflow: ownOverflow(el),
        clipped: !!clippedBy(el),
        outOfBounds: ink ? outOfSlide(ink, sr) : false,
        contrast,
        font: { family, loaded: faces.some((x) => x.status === "loaded"), faces: faces.length },
      });
    }
    const overlaps: SlideMeasure["overlaps"] = [];
    for (let i = 0; i < els.length; i++) {
      for (let j = i + 1; j < els.length; j++) {
        if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
        const area = overlapArea(els[i], els[j]);
        if (area > 0) overlaps.push({ a: keyOf(els[i], s), b: keyOf(els[j], s), area: Math.round(area) });
      }
    }
    const bleed: SlideMeasure["bleed"] = [];
    for (const el of s.querySelectorAll("*")) {
      if (isTextEl(el) || !visible(el) || (el.closest("svg") !== null && el.tagName.toLowerCase() !== "svg")) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && outOfSlide(r, sr)) bleed.push({ id: keyOf(el, s), box: rel(r) });
    }
    report.slides.push({ id: s.getAttribute("data-slide") ?? "", texts, overlaps, bleed, shown: shownText(s) });
  }
  report.fonts = loadedFaces.filter((f) => f.status !== "unloaded");
  return report;
}

/**
 * הסקריפט שנכנס למסמך של ה-iframe (עם nonce): המדידה, ואז postMessage להורה עם token של ההרכבה. היעד "*": ל-iframe אין דרך
 * לדעת את המקור של ההורה (הוא במקור אטום, "null"), וההורה היחיד האפשרי הוא העורך שלנו — ה-srcdoc נוצר רק שם. מה שנשלח הוא מדידות
 * ו-60 התווים הראשונים של כל טקסט מהמצגת של המשתמש עצמו. האבטחה בצד המקבל: ההורה בודק source, ‏origin ו-token (SlideStage.tsx)
 */
export function measureScript(token: string): string {
  if (!/^[0-9a-f]{16,64}$/.test(token)) throw new Error("measureScript: invalid token");
  return `(${measureInPage.toString()})({}).then(function (report) {
  parent.postMessage({ type: "cm-measure", token: "${token}", report: report }, "*");
}, function (err) { parent.postMessage({ type: "cm-error", token: "${token}", message: String(err) }, "*"); });`;
}
