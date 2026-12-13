/**
 * ההתאמה (data-fit) והמדידה — פונקציה אחת שרצה בתוך הדף, ובדיוק אותו קוד בשני המסלולים (בריף 2.3, 2.4):
 * במסלול 1 Playwright מריץ אותה ב-page.evaluate (בהקשר עם JavaScript כבוי — נבדק שזה עובד), ובמסלול 2 היא נכנסת לסקריפט
 * שלנו בתוך ה-iframe (עם nonce). לכן היא חייבת להיות עצמאית: בלי סגירות (closures) ובלי ייבוא.
 *
 * מחזירה דו"ח לכל שקופית: אלמנטי טקסט (מיקום, גודל גופן סופי, גלישה, יציאה מהשקופית, ניגודיות, גופן), חפיפות בין טקסטים,
 * ואלמנטים שאינם טקסט ויוצאים מהשקופית (bleed — מידע בלבד, כי חיתוך שוליים יכול להיות מכוון).
 */
export async function measureInPage(opts) {
  const STEP = opts?.step ?? 0.95;
  const MAX_ITER = opts?.maxIter ?? 80;
  const LARGE = opts?.largeTextPx ?? 48;
  await document.fonts.ready;

  const slides = [...document.querySelectorAll("section.slide")];
  const r1 = (n) => Math.round(n * 10) / 10;
  const visible = (el) => {
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && el.getClientRects().length > 0;
  };
  const slideOf = (el) => el.closest("section.slide");

  // אלמנט טקסט: יש לו צומת טקסט ישיר שאינו ריק, <bdi> ישיר, או עטיפת הטקסט שלנו (span[data-cm="t"]) כילד ישיר.
  // ‏bdi והעטיפה עצמם הם חלק מההורה שלהם — כך המזהה בדו"ח הוא ה-data-el של האלמנט שהמודל עיצב
  const isWrap = (n) => n.nodeType === 1 && n.tagName.toLowerCase() === "span" && n.getAttribute("data-cm") === "t";
  const isTextEl = (el) => {
    if (el.namespaceURI !== "http://www.w3.org/1999/xhtml") return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "bdi" || tag === "br" || isWrap(el)) return false;
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.nodeValue.trim()) return true;
      if (n.nodeType === 1 && (n.tagName.toLowerCase() === "bdi" || isWrap(n))) return true;
    }
    return false;
  };
  const keyOf = (el, slide) => {
    const id = el.getAttribute("data-el");
    if (id) return id;
    const all = [...slide.querySelectorAll("*")];
    return `${el.tagName.toLowerCase()}#${all.indexOf(el)}`;
  };
  // גבולות הטקסט לפי תיבות השורה (line-height), לא לפי אזור התוכן של הגופן: עם line-height צפוף אזור התוכן חורג מהשורה
  // (נמדד: 5–11px ב-64px עם 1.1), והחריגה הזו לא נראית ולא נחתכת. בלי line-height מוגדר (normal) — אזור התוכן עצמו
  // קטעי השורות של צמתי הטקסט בלבד. Range על כל תוכן האלמנט מחזיר גם את תיבת הגבול של כל אלמנט-ילד שנבחר כולו (CSSOM),
  // למשל מסגרת של span ‏inline-block, והיא אינה טקסט (שלב 2, הדרכה שקופית 1: מסגרת שתלויה בכוונה 21px מחוץ לכותרת דווחה כגלישה)
  const glyphRuns = (el) => {
    const out = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      range.selectNodeContents(n);
      for (const x of range.getClientRects()) if (x.width > 0.5 && x.height > 0.5) out.push(x);
    }
    return out;
  };
  const textRects = (el) => {
    const rects = glyphRuns(el);
    if (!rects.length) return null;
    const lhRaw = getComputedStyle(el).lineHeight;
    const lh = lhRaw === "normal" ? null : parseFloat(lhRaw);
    return rects.map((x) => {
      if (!lh) return { left: x.left, right: x.right, top: x.top, bottom: x.bottom };
      const cy = (x.top + x.bottom) / 2;
      return { left: x.left, right: x.right, top: cy - lh / 2, bottom: cy + lh / 2 };
    });
  };
  // גבולות הדיו (הגליפים עצמם): קו הבסיס של כל קטע שורה = ראש אזור התוכן + ה-ascent של הגופן, ומעליו ומתחתיו ה-ascent
  // וה-descent של הדיו בפועל (canvas measureText — עובד גם כש-JavaScript כבוי בהקשר, נבדק). חפיפה, חיתוך ויציאה מהשקופית
  // נמדדים לפי הדיו: מה שהעין רואה. נמדד: "340%" ב-360px עם line-height 1.05 — תיבת השורה 378px, הדיו 219px, ובלי
  // המעבר לדיו הבדיקה דיווחה חפיפה עם השורה שמתחתיו, שלא נראית בצילום.
  const ctx2d = document.createElement("canvas").getContext("2d");
  const inkRects = (el) => {
    const rects = glyphRuns(el);
    if (!rects.length) return null;
    const cs = getComputedStyle(el);
    ctx2d.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = ctx2d.measureText(el.textContent.trim() || "א");
    if (!Number.isFinite(m.fontBoundingBoxAscent) || !Number.isFinite(m.actualBoundingBoxAscent)) return textRects(el);
    return rects.map((x) => {
      const base = x.top + m.fontBoundingBoxAscent;
      return { left: x.left, right: x.right, top: base - m.actualBoundingBoxAscent, bottom: base + m.actualBoundingBoxDescent };
    });
  };
  const union = (boxes) => {
    if (!boxes) return null;
    const l = Math.min(...boxes.map((x) => x.left)), t = Math.min(...boxes.map((x) => x.top));
    const r = Math.max(...boxes.map((x) => x.right)), b = Math.max(...boxes.map((x) => x.bottom));
    return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t };
  };
  const inkRect = (el) => union(inkRects(el));
  const textRect = (el) => {
    const boxes = textRects(el);
    if (!boxes) return null;
    const l = Math.min(...boxes.map((x) => x.left)), t = Math.min(...boxes.map((x) => x.top));
    const r = Math.max(...boxes.map((x) => x.right)), b = Math.max(...boxes.map((x) => x.bottom));
    return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t };
  };
  const inter = (a, b) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 2 && h > 2 ? w * h : 0;
  };
  // חפיפה בין שני אלמנטי טקסט: לפי קטעי השורות, לא לפי המלבן החוסם — שני inline שנשברים על אותן שורות לא חופפים
  const overlapArea = (x, y) => {
    const a = inkRects(x), b = inkRects(y);
    if (!a || !b) return 0;
    let area = 0;
    for (const ra of a) for (const rb of b) area += inter(ra, rb);
    return area;
  };
  const outOfSlide = (rect, s) =>
    rect.left < s.left - 1 || rect.top < s.top - 1 || rect.right > s.right + 1 || rect.bottom > s.bottom + 1;
  // גלישה של האלמנט עצמו: הגובה הטבעי (height:auto, max-height:none) גדול מהגובה שקיבל, או קטעי השורות של הטקסט חורגים
  // לרוחב מתיבת הריפוד שלו. לא scrollHeight: הוא כולל את חריגת אזור התוכן של הגופן גם כשהגובה אוטומטי (false positive שנמדד).
  // ולא scrollWidth: הוא כולל גם צאצא ממוקם (absolute), כמו קו קישוט ב-::before שהמעצב שם בכוונה מחוץ לתיבה (שלב 2, הדרכה
  // שקופית 4: דווחה גלישה שלא קיימת). אלמנט inline לא מגביל
  const ownOverflow = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === "inline" || cs.display === "contents") return false;
    const box = el.getBoundingClientRect();
    const padLeft = box.left + parseFloat(cs.borderLeftWidth), padRight = box.right - parseFloat(cs.borderRightWidth);
    const lines = textRects(el);
    if (lines && lines.some((x) => x.left < padLeft - 1 || x.right > padRight + 1)) return true;
    const h = el.style.height, mh = el.style.maxHeight;
    el.style.height = "auto";
    el.style.maxHeight = "none";
    const natural = el.getBoundingClientRect().height;
    el.style.height = h;
    el.style.maxHeight = mh;
    const current = el.getBoundingClientRect().height;
    return natural > current + 1;
  };
  // אב עם overflow שאינו visible, ששורות הטקסט חורגות מהתיבה שלו — הטקסט נחתך
  const clippedBy = (el) => {
    const s = slideOf(el);
    const tr = inkRect(el);
    if (!tr) return null;
    for (let p = el.parentElement; p && p !== s; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
      const pr = p.getBoundingClientRect();
      const box = { left: pr.left + p.clientLeft, top: pr.top + p.clientTop, right: pr.left + p.clientLeft + p.clientWidth, bottom: pr.top + p.clientTop + p.clientHeight };
      if (outOfSlide(tr, box)) return p;
    }
    return null;
  };

  const textEls = new Map(); // slide → [el]
  for (const s of slides) textEls.set(s, [...s.querySelectorAll("*")].filter((el) => isTextEl(el) && visible(el)));
  const overlapsAny = (el) => {
    for (const o of textEls.get(slideOf(el)) ?? []) {
      if (o === el || o.contains(el) || el.contains(o)) continue;
      if (overlapArea(el, o) > 0) return true;
    }
    return false;
  };
  const fails = (el) => {
    const tr = inkRect(el);
    return ownOverflow(el) || !!clippedBy(el) || (tr && outOfSlide(tr, slideOf(el).getBoundingClientRect())) || overlapsAny(el);
  };

  // ---- data-fit: מקטינים בצעדים עד המינימום ----
  const fitInfo = new Map();
  const fitEls = [...document.querySelectorAll('[data-fit^="shrink:"]')].filter(visible);
  for (const el of fitEls) {
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize);
    const lh = cs.lineHeight === "normal" ? null : parseFloat(cs.lineHeight) / fs;
    const min = parseInt(el.getAttribute("data-fit").split(":")[1], 10);
    fitInfo.set(el, { initial: fs, size: fs, min: Number.isFinite(min) ? min : fs, lhRatio: lh, steps: 0, done: false });
  }
  for (let iter = 0; iter < MAX_ITER; iter++) {
    let changed = false;
    for (const [el, f] of fitInfo) {
      if (f.done) continue;
      if (!fails(el)) continue;
      if (f.size <= f.min + 0.01) { f.done = true; continue; }
      f.size = Math.max(f.min, f.size * STEP);
      el.style.fontSize = f.size + "px";
      if (f.lhRatio) el.style.lineHeight = f.size * f.lhRatio + "px";
      f.steps++;
      changed = true;
    }
    if (!changed) break;
  }

  // ---- מדידה ----
  const parseColor = (c) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(c.trim());
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.some((x) => !Number.isFinite(x))) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const blend = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1,
  });
  const lum = ({ r, g, b }) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  // הרקע מתחת לנקודה: עוברים על הערימה מתחת לאלמנט הטקסט. תמונה, SVG, גרדיאנט ← "לא נבדק"
  const backgroundAt = (el, x, y) => {
    const stack = document.elementsFromPoint(x, y);
    let i = stack.indexOf(el);
    if (i < 0) i = stack.findIndex((n) => n.contains(el));
    const layers = [];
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
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (let k = layers.length - 1; k >= 0; k--) bg = blend(layers[k], bg);
    return { bg };
  };

  const loadedFaces = [];
  for (const f of document.fonts) loadedFaces.push({ family: f.family.replace(/^['"]|['"]$/g, ""), weight: f.weight, status: f.status });

  const report = { slides: [] };
  for (const s of slides) {
    const sr = s.getBoundingClientRect();
    const rel = (r) => r && { x: r1(r.left - sr.left), y: r1(r.top - sr.top), w: r1(r.width), h: r1(r.height) };
    const texts = [];
    for (const el of textEls.get(s)) {
      const cs = getComputedStyle(el);
      const tr = textRect(el);
      const ink = inkRect(el);
      const f = fitInfo.get(el);
      const fg = parseColor(cs.color);
      const size = parseFloat(cs.fontSize);
      let contrast = { status: "unchecked", reason: "no text rect" };
      if (tr && fg) {
        const pts = [[(tr.left + tr.right) / 2, (tr.top + tr.bottom) / 2], [tr.left + 4, tr.top + 4], [tr.right - 4, tr.bottom - 4]];
        let worst = null;
        for (const [x, y] of pts) {
          const b = backgroundAt(el, x, y);
          if (b.unchecked) { worst = { status: "unchecked", reason: b.unchecked }; break; }
          const opacity = parseFloat(cs.opacity);
          const c = blend({ ...fg, a: fg.a * (Number.isFinite(opacity) ? opacity : 1) }, b.bg);
          const rt = ratio(c, b.bg);
          if (!worst || rt < worst.ratio) worst = { ratio: Math.round(rt * 100) / 100, bg: b.bg };
        }
        if (worst.status === "unchecked") contrast = worst;
        else {
          const need = size >= LARGE || (size >= LARGE * 0.75 && parseInt(cs.fontWeight, 10) >= 700) ? 3 : 4.5;
          contrast = { status: worst.ratio >= need ? "pass" : "fail", ratio: worst.ratio, need };
        }
      }
      const family = cs.fontFamily.split(",")[0].trim().replace(/^['"]|['"]$/g, "");
      const faces = loadedFaces.filter((x) => x.family === family);
      const clip = clippedBy(el);
      texts.push({
        id: keyOf(el, s),
        tag: el.tagName.toLowerCase(),
        bound: el.getAttribute("data-bind"),
        text: el.textContent.trim().slice(0, 60),
        box: rel(el.getBoundingClientRect()),
        textBox: rel(tr),
        inkBox: rel(ink),
        fontSize: r1(size),
        fontWeight: cs.fontWeight,
        fit: f ? { initial: r1(f.initial), final: r1(f.size), min: f.min, steps: f.steps, atMin: f.size <= f.min + 0.01 } : el.getAttribute("data-fit") === "fixed" ? { fixed: true } : null,
        overflow: ownOverflow(el),
        clipped: !!clip,
        outOfBounds: ink ? outOfSlide(ink, sr) : false,
        contrast,
        font: { family, loaded: faces.some((x) => x.status === "loaded"), faces: faces.length },
      });
    }
    const els = textEls.get(s);
    const overlaps = [];
    for (let i = 0; i < els.length; i++) {
      for (let j = i + 1; j < els.length; j++) {
        if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
        const area = overlapArea(els[i], els[j]);
        if (area > 0) overlaps.push({ a: keyOf(els[i], s), b: keyOf(els[j], s), area: Math.round(area) });
      }
    }
    const bleed = [];
    for (const el of s.querySelectorAll("*")) {
      if (isTextEl(el) || !visible(el) || el.closest("svg") !== null && el.tagName.toLowerCase() !== "svg") continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && outOfSlide(r, sr)) bleed.push({ id: keyOf(el, s), box: rel(r) });
    }
    report.slides.push({ id: s.getAttribute("data-slide"), texts, overlaps, bleed });
  }
  report.fonts = loadedFaces.filter((f) => f.status !== "unloaded");
  return report;
}

/** הממצאים האוטומטיים מתוך הדו"ח (בריף 2.4), כרשימה שטוחה לכל שקופית */
export function defectsFromReport(slideReport) {
  const d = [];
  for (const t of slideReport.texts) {
    if (t.overflow) d.push({ check: "overflow", el: t.id });
    if (t.clipped) d.push({ check: "clipped", el: t.id });
    if (t.outOfBounds) d.push({ check: "out-of-bounds", el: t.id });
    // גודל סופי מתחת למינימום: ה-CSS של המודל קבע מראש גודל קטן מה-data-fit שלו
    if (t.fit && !t.fit.fixed && t.fit.final < t.fit.min - 0.01) d.push({ check: "below-min", el: t.id, detail: `${t.fit.final} < ${t.fit.min}` });
    // ההקטנה הגיעה למינימום והטקסט עדיין לא נכנס
    if (t.fit && !t.fit.fixed && t.fit.atMin && t.fit.steps > 0 && (t.overflow || t.clipped || t.outOfBounds)) d.push({ check: "fit-exhausted", el: t.id });
    if (t.contrast.status === "fail") d.push({ check: "contrast", el: t.id, detail: `${t.contrast.ratio} < ${t.contrast.need}` });
    if (!t.font.loaded) d.push({ check: "font-not-loaded", el: t.id, detail: t.font.family });
  }
  for (const o of slideReport.overlaps) d.push({ check: "overlap", el: `${o.a} × ${o.b}`, detail: `${o.area}px²` });
  return d;
}
