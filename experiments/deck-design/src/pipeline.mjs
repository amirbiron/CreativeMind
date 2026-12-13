/**
 * מפלט של מודל לשקופיות שאפשר לרנדר — אותה שרשרת לכל זרוע (בריף 2.2):
 *   A: ניקוי HTML ← מיזוג (נכסים, תרשימים, בידוד) ← ניקוי final
 *   B: Scene Graph ← HTML מעוגן (scene.mjs) ← ניקוי ← מיזוג ← ניקוי final
 *   C: ניקוי HTML ← מיזוג (bindings, ‏repeat, נכסים, תרשימים) ← ניקוי final
 * ה-CSS: המשותף נבדק בלי הצמדה; ה-CSS של כל שקופית נבדק ומוצמד לשקופית שלו (דגש 2 של אמיר).
 * כל ממצא נאסף לפי שקופית, כדי שייכנס לבדיקות האוטומטיות ול-Critic.
 */
import crypto from "node:crypto";
import { slideDesignHash, deckDesignHash, deckContentHash, slideContentHash, artifactHash } from "./content.mjs";
import { mergeSlide } from "./merge.mjs";
import { sanitizeCss, sanitizeHtml, sanitizeTokens, domWindow } from "./sanitize.mjs";
import { sceneToHtml } from "./scene.mjs";

/** כל המחרוזות שהקהל אמור לראות בשקופית (בלי הערות ובלי ה-Visual Brief). unit וכותרת הסדרה לא נדרשים: אין להם binding בכרטיס */
export function expectedStrings(slide) {
  const out = [slide.title];
  for (const b of slide.blocks) {
    if (b.type === "statement") out.push(b.text);
    if (b.type === "points") out.push(...b.items.map((i) => i.text));
    if (b.type === "quote") out.push(b.text, b.attribution);
    if (b.type === "stat") out.push(b.value, b.label, ...(b.context ? [b.context] : []), b.source);
    if (b.type === "comparison") { for (const c of b.columns) out.push(c.label, ...c.items.map((i) => i.text)); if (b.verdict) out.push(b.verdict); }
    if (b.type === "process") for (const s of b.steps) out.push(s.label, ...(s.detail ? [s.detail] : []));
    if (b.type === "data") { out.push(b.takeaway, b.source); for (const p of b.series[0].points) out.push(p.label); }
  }
  return out;
}

const norm = (s) => s.replace(/\s+/g, " ").trim();

/** טקסט גלוי של שקופית אחרי מיזוג: בלי אלמנטים מוסתרים */
function visibleText(html) {
  const host = domWindow.document.createElement("div");
  host.innerHTML = html;
  host.querySelectorAll("[hidden]").forEach((n) => n.remove());
  return norm(host.textContent);
}

export function sectionClasses(html) {
  const m = /<section\b[^>]*\bclass="([^"]*)"/i.exec(html);
  return m ? m[1].split(/\s+/).filter(Boolean) : [];
}

/**
 * arm: "A" | "B" | "C". design — הפלט של המודל (אחרי מיזוג סבב התיקון, אם היה). content — המצגת עם המזהים.
 * direction — הכיוון האמנותי. assets — slot ← { dataUrl, sha256 }. notes — להוסיף הערות מרצה (לייצוא).
 * מחזיר { deck, findings, hashes, designForHash }.
 */
export function prepareDeck({ arm, design, content, direction, assets, notes = false }) {
  const findings = {};
  const add = (sid, f) => (findings[sid] ??= []).push(f);
  const tk = sanitizeTokens(direction.tokens);
  const deckLevel = tk.violations.map((v) => ({ check: "token", msg: `${v.name}: ${v.why}` }));
  let sharedCss = "";
  if (arm !== "B") {
    const sc = sanitizeCss(String(design.css ?? ""));
    sharedCss = sc.css;
    for (const v of sc.violations) deckLevel.push({ check: "css-rejected", msg: `shared: ${v.why}${v.selector ? ` (${v.selector})` : ""}` });
  }
  const byId = new Map((design.slides ?? []).map((s) => [s.id, s]));
  const slides = [];
  const designSlides = {};
  for (const slide of content.slides) {
    const d = byId.get(slide.id);
    if (!d) {
      add(slide.id, { check: "missing-slide", msg: "designer returned no design for this slide" });
      slides.push({ id: slide.id, html: `<section class="slide" data-slide="${slide.id}" dir="rtl"></section>`, css: "", extraCss: "" });
      continue;
    }
    let modelHtml, slideCssRaw, generatedCss = "";
    if (arm === "B") {
      const r = sceneToHtml(d, slide.id, tk.tokens);
      r.findings.forEach((f) => add(slide.id, f));
      modelHtml = r.html;
      slideCssRaw = "";
      generatedCss = r.css;
      designSlides[slide.id] = { scene: { background: d.background ?? null, elements: d.elements ?? [] } };
    } else {
      modelHtml = String(d.html ?? "");
      slideCssRaw = String(d.css ?? "");
      designSlides[slide.id] = { html: modelHtml, css: slideCssRaw };
    }
    const clean = sanitizeHtml(modelHtml, "model");
    for (const v of clean.violations) add(slide.id, { check: "html-rejected", msg: v.kind === "element" ? `<${v.tag}>` : `${v.name} on <${v.on}>` });
    const sc = sanitizeCss(slideCssRaw, { scope: slide.id, sectionClasses: sectionClasses(clean.html) });
    for (const v of sc.violations) add(slide.id, { check: "css-rejected", msg: `${v.why}${v.selector ? ` (${v.selector})` : ""}` });
    let gen = { css: "" };
    if (generatedCss) {
      gen = sanitizeCss(generatedCss);
      for (const v of gen.violations) add(slide.id, { check: "css-rejected", msg: `scene: ${v.why}` });
    }
    const m = mergeSlide({ html: clean.html, slide, assets, arm: arm === "A" ? "A" : "C", notes });
    m.findings.forEach((f) => add(slide.id, f));
    const fin = sanitizeHtml(m.html, "final");
    for (const v of fin.violations) add(slide.id, { check: "html-rejected", msg: `after merge: ${v.kind === "element" ? `<${v.tag}>` : v.name}` });
    // כיסוי התוכן: כל מחרוזת שהקהל אמור לראות מופיעה בשקופית? ב-A זה גם בודק שהמודל לא שינה ניסוח
    const text = visibleText(fin.html);
    for (const s of expectedStrings(slide)) {
      if (!text.includes(norm(s))) add(slide.id, { check: arm === "A" ? "content-changed-or-missing" : "unbound-content", msg: JSON.stringify(s.slice(0, 50)) });
    }
    slides.push({ id: slide.id, html: fin.html, css: [sc.css, gen.css].filter(Boolean).join("\n"), extraCss: m.extraCss });
  }
  for (const f of deckLevel) for (const s of content.slides) add(s.id, f);
  const designForHash = {
    tokens: tk.tokens, css: arm === "B" ? "" : String(design.css ?? ""), slides: designSlides,
    assets: Object.fromEntries(Object.entries(assets).map(([k, v]) => [k, v.sha256])),
  };
  const hashes = {
    content_hash: deckContentHash(content),
    design_hash: deckDesignHash(designForHash),
    slides: Object.fromEntries(content.slides.map((s) => [s.id, { content_hash: slideContentHash(s), design_hash: designSlides[s.id] ? slideDesignHash(designForHash, s.id) : null }])),
  };
  hashes.artifact_hash = artifactHash(hashes.content_hash, hashes.design_hash);
  return { deck: { tokens: tk.tokens, sharedCss, slides }, findings, hashes, designForHash };
}

export const fileSha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
