/**
 * זרוע B: Scene Graph ← HTML מעוגן + CSS שהקוד שלנו מייצר (בריף 1: "רנדרר פשוט שהופך כל אלמנט ל-div עם position absolute").
 * הפלט עובר אחר כך את אותו מיזוג (mergeSlide, ‏arm "C") ואת אותו ניקוי כמו שאר הזרועות, כך שהטקסט נכנס באותה דרך בדיוק.
 * המספרים נבדקים ב-Zod (סופיים ובטווח), צבעים רק כשמות טוקנים מהכיוון, גופן רק display/text — ולכן ה-CSS שנוצר לא יכול
 * להכיל ערך מהמודל שלא עבר בדיקה.
 */
import { z } from "zod";

const num = (min, max) => z.number().finite().min(min).max(max);
const token = z.string().regex(/^--[a-z0-9-]+$/i);
const Base = {
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  x: num(-1920, 3840), y: num(-1080, 2160), w: num(0, 3840), h: num(0, 2160),
  z: z.number().int().min(-50).max(500).default(0), rotation: num(-360, 360).optional(),
};
const Text = z.object({
  ...Base, kind: z.literal("text"), ref: z.string().min(1).max(80),
  style: z.object({
    font: z.enum(["display", "text"]), size: num(8, 1200), weight: z.union([z.number(), z.string()]).optional(),
    color: token, align: z.enum(["right", "center", "left"]).default("right"), line_height: num(0.5, 3).optional(),
  }),
  fit: z.union([z.literal("fixed"), z.object({ min: num(8, 1200) })]).default("fixed"),
});
const Shape = z.object({
  ...Base, kind: z.literal("shape"), shape: z.enum(["rect", "ellipse", "line"]),
  fill: z.union([token, z.literal("none")]).default("none"), stroke: token.optional(), stroke_width: num(0, 200).optional(),
  radius: num(0, 2000).optional(), opacity: num(0, 1).optional(),
});
const Image = z.object({ ...Base, kind: z.literal("image"), asset: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/), focus: z.tuple([num(0, 1), num(0, 1)]).optional(), opacity: num(0, 1).optional() });
const Chart = z.object({ ...Base, kind: z.literal("chart"), block: z.string().regex(/^b_[a-f0-9]{6}$/), spec: z.record(z.any()).default({}) });
export const SceneSlide = z.object({
  id: z.string(), background: token.optional(), intent_he: z.string().optional(),
  elements: z.array(z.discriminatedUnion("kind", [Text, Shape, Image, Chart])).max(200),
});

const weight = (w) => {
  const n = typeof w === "number" ? w : parseInt(String(w ?? "400"), 10);
  return Number.isFinite(n) && n >= 100 && n <= 900 ? Math.round(n / 100) * 100 : 400;
};
const esc = (s) => String(s).replace(/[^A-Za-z0-9_~.:@-]/g, "");

/**
 * ממיר שקופית אחת. tokens — הטוקנים של הכיוון (אחרי ניקוי), כדי לוודא ששם טוקן קיים.
 * מחזיר { html, css, findings }. אלמנט לא תקין לא מופיע, ונרשם כממצא.
 */
export function sceneToHtml(raw, slideId, tokens) {
  const findings = [];
  const parsed = SceneSlide.safeParse(raw);
  if (!parsed.success) {
    // שקופית שלא עברה: מנסים אלמנט-אלמנט, כדי שאלמנט אחד שבור לא יפיל את כולה
    findings.push({ check: "dialect", msg: `scene schema: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` });
  }
  const elements = parsed.success
    ? parsed.data.elements
    : (Array.isArray(raw?.elements) ? raw.elements : []).flatMap((e) => {
        const r = SceneSlide.shape.elements.element.safeParse(e);
        return r.success ? [r.data] : [];
      });
  const tok = (t) => {
    if (t === "none") return "transparent";
    if (!Object.hasOwn(tokens, t)) { findings.push({ check: "dialect", msg: `unknown token ${t}` }); return "transparent"; }
    return `var(${t})`;
  };
  const root = `section[data-slide="${slideId}"]`;
  const css = [];
  const bg = raw?.background && /^--[a-z0-9-]+$/i.test(raw.background) ? tok(raw.background) : "var(--c-bg)";
  css.push(`${root}{background:${bg}}`);
  const ids = new Set();
  const parts = [];
  for (const e of elements) {
    if (ids.has(e.id)) { findings.push({ check: "dialect", msg: `duplicate element id ${e.id}` }); continue; }
    ids.add(e.id);
    const sel = `${root} [data-el="${e.id}"]`;
    const box = `position:absolute;left:${e.x}px;top:${e.y}px;width:${e.w}px;height:${e.h}px;z-index:${e.z}` +
      (e.rotation ? `;transform:rotate(${e.rotation}deg);transform-origin:center` : "");
    if (e.kind === "text") {
      const s = e.style;
      const fit = e.fit === "fixed" ? "fixed" : `shrink:${Math.round(e.fit.min)}`;
      const balance = e.ref === "title" ? ";text-wrap:balance" : "";
      css.push(`${sel}{${box};margin:0;font-family:var(--f-${s.font});font-size:${s.size}px;font-weight:${weight(s.weight)};color:${tok(s.color)};` +
        `text-align:${s.align};line-height:${s.line_height ?? 1.3}${balance};overflow-wrap:break-word}`);
      parts.push(`<div data-el="${esc(e.id)}" data-bind="${esc(e.ref)}" data-fit="${fit}"></div>`);
    } else if (e.kind === "shape") {
      if (e.shape === "line") {
        // קו כ-SVG שממלא את התיבה: מ-(0,0) עד (w,h)
        const sw = e.stroke_width ?? 2;
        css.push(`${sel}{${box};overflow:visible}${sel} line{stroke:${e.stroke ? tok(e.stroke) : tok(e.fill)};stroke-width:${sw}px}`);
        parts.push(`<svg data-el="${esc(e.id)}" viewBox="0 0 ${Math.max(e.w, 1)} ${Math.max(e.h, 1)}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="0" x2="${Math.max(e.w, 0)}" y2="${Math.max(e.h, 0)}" vector-effect="non-scaling-stroke"></line></svg>`);
      } else {
        const radius = e.shape === "ellipse" ? "50%" : `${e.radius ?? 0}px`;
        const border = e.stroke ? `;border:${e.stroke_width ?? 2}px solid ${tok(e.stroke)}` : "";
        css.push(`${sel}{${box};background:${tok(e.fill)};border-radius:${radius}${border};opacity:${e.opacity ?? 1}}`);
        parts.push(`<div data-el="${esc(e.id)}" aria-hidden="true"></div>`);
      }
    } else if (e.kind === "image") {
      const [fx, fy] = e.focus ?? [0.5, 0.5];
      css.push(`${sel}{${box};opacity:${e.opacity ?? 1}}`);
      parts.push(`<img data-el="${esc(e.id)}" data-asset="${esc(e.asset)}" data-focus="${fx},${fy}">`);
    } else if (e.kind === "chart") {
      css.push(`${sel}{${box};margin:0}`);
      const spec = JSON.stringify(e.spec ?? {}).replace(/'/g, "&#39;").replace(/</g, "\\u003c");
      parts.push(`<figure data-el="${esc(e.id)}" data-chart="${esc(e.block)}" data-spec='${spec}'></figure>`);
    }
  }
  const html = `<section class="slide" data-slide="${slideId}" dir="rtl">${parts.join("")}</section>`;
  return { html, css: css.join("\n"), findings };
}
