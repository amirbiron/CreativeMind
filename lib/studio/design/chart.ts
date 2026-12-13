/**
 * הגרף מבלוק נתונים (Presentation Studio V2, שלב 3א): הקוד שלנו מצייר, לא המודל. **בשרת** — חלק מההרכבה (assemble.ts), על ה-DOM של
 * jsdom. מועבר מהניסוי (src/chart.mjs בענף claude/presentation-v2-ad-test) בלי שינוי בהתנהגות; השינויים הם טיפוסים בלבד.
 *
 * הצורות הן SVG (צורות בלבד), והתוויות הן טקסט HTML — כך שהן עוברות את הבידוד הכיווני, משתמשות בגופני הטוקנים, ונשארות טקסט ניתן
 * לעריכה בייצוא. בלי style attributes: הגאומטריה בתכונות SVG, והמיקום של תוויות ליד נקודות — ב-CSS שהקוד מייצר (מספרים שחושבו
 * מהנתונים בלבד), מוצמד לשקופית.
 *
 * spec: { type: "bar" | "column" | "line" | "donut", highlight: [pointId...], labels: "direct" | "axis", sort: "desc" | "none" } —
 * ארבעת הסוגים שכרטיס ה-Slide Designer מציע. צבע ההדגשה רק על הצורה, לא על הטקסט: טקסט קטן בצבע ה-accent נכשל בניגודיות (נמדד
 * בניסוי: 3.96). מספרים בפורמט עברי (Intl, ‏he-IL): ‏680,400 ולא 680400. המיקום של תוויות בגרף קו הוא בקואורדינטות של התיבה
 * (left/top באחוזים) — גאומטריה של שרטוט, כמו SVG, ולא פריסת טקסט; הסדר מימין לשמאל כבר בחישוב (xPct).
 */
import type { Block } from "../deck-outline.ts";
import { fillText } from "./bidi.ts";

export type DataBlock = Extract<Block, { type: "data" }>;
export type ChartSpec = { type?: unknown; highlight?: unknown; labels?: unknown; sort?: unknown };
/**
 * מה שהגרף צייר אחרת ממה שה-spec ביקש: סדרות מעבר לראשונה לא מצוירות (extra-series); סוג לא מוכר או לא תקין — עמודות (unknown-type);
 * טבעת עם ערך שלילי או סכום אפס — פסים, כי טבעת לא יכולה להראות אותם (donut-as-bar); נקודה להדגשה שאינה מחרוזת או לא קיימת
 * (unknown-highlight); ומיון שלא נעשה בגרף קו, כי הוא היה הופך את הרצף (sort-ignored). קודים קבועים, בלי הערכים מה-spec (U3)
 */
export type ChartFinding = "extra-series" | "unknown-type" | "donut-as-bar" | "unknown-highlight" | "sort-ignored";
const TYPES = ["bar", "column", "line", "donut"] as const;

const SVG_NS = "http://www.w3.org/2000/svg";

export const CHART_CSS = `
.cm-chart{position:relative;width:100%;height:100%;display:flex;gap:2%;font-family:var(--f-text);color:var(--c-text)}
.cm-chart.cm-column{flex-direction:row;align-items:stretch}
.cm-chart.cm-bar{flex-direction:column;justify-content:space-between}
.cm-col{flex:1 1 0;display:flex;flex-direction:column;align-items:stretch;min-width:0}
.cm-col .cm-val{text-align:center;font-weight:700;font-size:var(--s-caption,28px);line-height:1.1;margin-bottom:8px}
.cm-col .cm-track{flex:1 1 auto;position:relative;min-height:0}
.cm-col .cm-lab{text-align:center;font-size:var(--s-caption,24px);line-height:1.2;margin-top:12px;min-height:2.4em}
.cm-row{display:flex;flex-direction:row;align-items:center;gap:16px;flex:1 1 0;min-height:0}
.cm-row .cm-lab{flex:0 0 32%;font-size:var(--s-caption,24px);line-height:1.2}
.cm-row .cm-track{flex:1 1 auto;position:relative;height:60%}
.cm-row .cm-val{flex:0 0 auto;font-weight:700;font-size:var(--s-caption,28px)}
.cm-track svg,.cm-plot svg{position:absolute;inset:0;width:100%;height:100%;display:block;overflow:visible}
.cm-track rect{fill:var(--c-muted)}
.cm-hl .cm-track rect{fill:var(--c-accent)}
.cm-hl .cm-val{font-weight:800}
.cm-chart.cm-axis.cm-column{border-bottom:2px solid var(--c-muted)}
.cm-chart.cm-line{flex-direction:column;gap:12px}
.cm-plot{position:relative;flex:1 1 auto;min-height:0}
.cm-chart.cm-axis .cm-plot{border-bottom:2px solid var(--c-muted)}
.cm-plot polyline{fill:none;stroke:var(--c-muted);stroke-width:4px}
.cm-plot line{stroke:var(--c-muted);stroke-width:16px;stroke-linecap:round}
.cm-plot line.cm-hl{stroke:var(--c-accent);stroke-width:22px}
.cm-pv{position:absolute;width:240px;margin-inline-start:0;text-align:center;font-weight:700;font-size:var(--s-caption,26px);line-height:1.1;white-space:nowrap}
.cm-pv.cm-hl{font-weight:800}
.cm-xl{display:flex;flex-direction:row}
.cm-xl .cm-lab{flex:1 1 0;min-width:0;text-align:center;font-size:var(--s-caption,22px);line-height:1.2}
.cm-chart.cm-donut{flex-direction:row;align-items:center;gap:5%}
.cm-ring{position:relative;flex:0 0 auto;height:100%;aspect-ratio:1}
.cm-ring svg{position:absolute;inset:0;width:100%;height:100%;display:block}
.cm-ring circle{fill:none;stroke-width:16}
.cm-legend{flex:1 1 auto;display:flex;flex-direction:column;gap:14px;min-width:0}
.cm-li{display:flex;flex-direction:row;align-items:center;gap:14px;font-size:var(--s-caption,24px);line-height:1.2}
.cm-sw{flex:0 0 auto;width:22px;height:22px;border-radius:4px}
.cm-li .cm-lab{flex:1 1 auto;min-width:0}
.cm-li .cm-val{flex:0 0 auto;font-weight:700}
.cm-s0{stroke:var(--c-muted);background:var(--c-muted);opacity:1}
.cm-s1{stroke:var(--c-muted);background:var(--c-muted);opacity:.72}
.cm-s2{stroke:var(--c-muted);background:var(--c-muted);opacity:.52}
.cm-s3{stroke:var(--c-muted);background:var(--c-muted);opacity:.36}
.cm-s4{stroke:var(--c-muted);background:var(--c-muted);opacity:.24}
.cm-shl{stroke:var(--c-accent);background:var(--c-accent);opacity:1}
`;

const NUM = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 1 });
const fmt = (v: number) => NUM.format(v);
const r2 = (n: number) => Math.round(n * 100) / 100;

function text(doc: Document, cls: string, value: string, id?: string): HTMLElement {
  const el = doc.createElement("div");
  el.setAttribute("class", cls);
  el.setAttribute("data-cm", "chart-text");
  if (id) el.setAttribute("data-el", id);
  fillText(doc, el, value);
  return el;
}

/**
 * ממלא את ה-figure בתרשים. מחזיר { findings, css }: מה שצויר אחרת מה-spec (ChartFinding), ו-CSS שהקוד ייצר למיקום תוויות, מוצמד
 * ל-scope (הסלקטור של השקופית). הנתונים כבר עברו את isDeckOutline: כל value מספר סופי בטווח של OUTLINE_LIMITS.dataValueAbs
 * (lib/studio/deck-outline.ts) — ולכן ההפרשים והסכומים כאן סופיים (24 נקודות לכל היותר)
 */
export function renderChart(doc: Document, figure: Element, block: DataBlock, spec: ChartSpec, scope = ""): { findings: ChartFinding[]; css: string } {
  const findings: ChartFinding[] = [];
  const css: string[] = [];
  const base = figure.getAttribute("data-el");
  const series = block.series[0];
  if (block.series.length > 1) findings.push("extra-series");
  // טיפוס לפני חברות (U3): סוג ומזהי הדגשה רק כמחרוזות; כל ערך אחר — ברירת המחדל, עם ממצא קבוע
  let type: (typeof TYPES)[number] = typeof spec?.type === "string" && (TYPES as readonly string[]).includes(spec.type) ? (spec.type as (typeof TYPES)[number]) : "column";
  if (spec?.type !== undefined && spec.type !== type) findings.push("unknown-type");
  const rawHighlight = spec?.highlight === undefined ? [] : Array.isArray(spec.highlight) ? spec.highlight : null;
  const hl = new Set((rawHighlight ?? []).filter((x): x is string => typeof x === "string"));
  if (rawHighlight === null || rawHighlight.some((x) => typeof x !== "string") || [...hl].some((id) => !series.points.some((p) => p.id === id))) findings.push("unknown-highlight");
  // טבעת מראה חלקים של שלם: ערך שלילי או סכום אפס אי אפשר לצייר בה — פסים, שמראים גם ערכים שליליים
  if (type === "donut" && (series.points.some((p) => p.value < 0) || !series.points.some((p) => p.value > 0))) { type = "bar"; findings.push("donut-as-bar"); }
  const points = [...series.points];
  // קו הוא רצף (לרוב זמן): מיון היה הופך את המגמה, ולכן לא ממיינים בו
  if (spec?.sort === "desc" && type !== "line") points.sort((a, b) => b.value - a.value);
  if (spec?.sort === "desc" && type === "line") findings.push("sort-ignored");

  const wrap = doc.createElement("div");
  wrap.setAttribute("class", `cm-chart cm-${type}${spec?.labels === "axis" ? " cm-axis" : ""}`);
  wrap.setAttribute("data-el", `${base}~chart`);

  if (type === "column" || type === "bar") {
    // הטווח כולל את האפס, וכל צורה נמתחת מקו האפס לכיוון של הערך — ערך שלילי בצד השני, ולא באורך אפס. בנתונים חיוביים בלבד lo=0,
    // והצורה כמו בניסוי (frac = value / max)
    const lo = Math.min(0, ...points.map((p) => p.value)), hi = Math.max(0, ...points.map((p) => p.value));
    const span = hi - lo || 1;
    const zero = -lo / span;
    for (const p of points) {
      const cell = doc.createElement("div");
      cell.setAttribute("class", `${type === "column" ? "cm-col" : "cm-row"}${hl.has(p.id) ? " cm-hl" : ""}`);
      cell.setAttribute("data-el", `${base}~${p.id}`);
      const val = text(doc, "cm-val", fmt(p.value));
      const lab = text(doc, "cm-lab", p.label);
      const track = doc.createElement("div");
      track.setAttribute("class", "cm-track");
      const svg = doc.createElementNS(SVG_NS, "svg");
      svg.setAttribute("viewBox", "0 0 100 100");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      const rect = doc.createElementNS(SVG_NS, "rect");
      const at = (p.value - lo) / span;
      const [from, to] = [Math.min(at, zero), Math.max(at, zero)];
      if (type === "column") {
        rect.setAttribute("x", "10"); rect.setAttribute("width", "80");
        rect.setAttribute("y", String(r2(100 - to * 100))); rect.setAttribute("height", String(r2((to - from) * 100)));
      } else {
        // RTL: המרחק נמדד מהקצה הימני, והפס גדל מימין לשמאל (ערך שלילי — מקו האפס ימינה)
        rect.setAttribute("y", "0"); rect.setAttribute("height", "100");
        rect.setAttribute("x", String(r2(100 - to * 100))); rect.setAttribute("width", String(r2((to - from) * 100)));
      }
      svg.appendChild(rect);
      track.appendChild(svg);
      if (type === "column") cell.append(val, track, lab);
      else cell.append(lab, track, val);
      wrap.appendChild(cell);
    }
  } else if (type === "line") {
    // נקודה i ממוקמת במרכז העמודה ה-i של שורת התוויות. השורה היא flex מימין לשמאל, ולכן הראשונה מימין
    const n = points.length;
    const vals = points.map((p) => p.value);
    const lo = Math.min(0, ...vals), hi = Math.max(...vals) || 1;
    const xPct = (i: number) => ((n - i - 0.5) / n) * 100;
    const yPct = (v: number) => 100 - ((v - lo) / (hi - lo || 1)) * 78 - 8; // 8% שוליים למטה, 14% למעלה לתוויות
    const plot = doc.createElement("div");
    plot.setAttribute("class", "cm-plot");
    plot.setAttribute("data-el", `${base}~plot`);
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    const line = doc.createElementNS(SVG_NS, "polyline");
    line.setAttribute("points", points.map((p, i) => `${r2(xPct(i))},${r2(yPct(p.value))}`).join(" "));
    line.setAttribute("vector-effect", "non-scaling-stroke");
    svg.appendChild(line);
    points.forEach((p, i) => {
      // נקודה: קו באורך אפס עם קצה עגול — עיגול שלא נמתח גם כש-preserveAspectRatio="none"
      const dot = doc.createElementNS(SVG_NS, "line");
      const x = r2(xPct(i)), y = r2(yPct(p.value));
      for (const [k, v] of [["x1", x], ["y1", y], ["x2", x], ["y2", y]] as const) dot.setAttribute(k, String(v));
      dot.setAttribute("vector-effect", "non-scaling-stroke");
      if (hl.has(p.id)) dot.setAttribute("class", "cm-hl");
      svg.appendChild(dot);
    });
    plot.appendChild(svg);
    points.forEach((p, i) => {
      const id = `${base}~pv~${p.id}`;
      plot.appendChild(text(doc, `cm-pv${hl.has(p.id) ? " cm-hl" : ""}`, fmt(p.value), id));
      // מעל הנקודה: left/top באחוזים מתוך התיבה של ה-plot (120 = חצי רוחב התווית)
      css.push(`${scope} [data-el="${id}"]{left:calc(${r2(xPct(i))}% - 120px);top:calc(${r2(yPct(p.value))}% - 52px)}`);
    });
    const xl = doc.createElement("div");
    xl.setAttribute("class", "cm-xl");
    for (const p of points) xl.appendChild(text(doc, "cm-lab", p.label));
    wrap.append(plot, xl);
  } else {
    // donut: קשתות על עיגול אחד (stroke-dasharray), מתחילות למעלה ונעות עם כיוון השעון; מקרא כטקסט
    const total = points.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
    const ring = doc.createElement("div");
    ring.setAttribute("class", "cm-ring");
    ring.setAttribute("data-el", `${base}~ring`);
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("aria-hidden", "true");
    const g = doc.createElementNS(SVG_NS, "g");
    g.setAttribute("transform", "rotate(-90 50 50)");
    const R = 38, C = 2 * Math.PI * R;
    let offset = 0, k = 0;
    const legend = doc.createElement("div");
    legend.setAttribute("class", "cm-legend");
    for (const p of points) {
      const len = (Math.max(0, p.value) / total) * C;
      const cls = hl.has(p.id) ? "cm-shl" : `cm-s${Math.min(k++, 4)}`;
      const c = doc.createElementNS(SVG_NS, "circle");
      for (const [a, v] of [["cx", 50], ["cy", 50], ["r", R]] as const) c.setAttribute(a, String(v));
      c.setAttribute("stroke-dasharray", `${r2(len)} ${r2(C - len)}`);
      c.setAttribute("stroke-dashoffset", String(r2(-offset)));
      c.setAttribute("class", cls);
      g.appendChild(c);
      offset += len;
      const li = doc.createElement("div");
      li.setAttribute("class", `cm-li${hl.has(p.id) ? " cm-hl" : ""}`);
      li.setAttribute("data-el", `${base}~${p.id}`);
      const sw = doc.createElement("span");
      sw.setAttribute("class", `cm-sw ${cls}`);
      sw.setAttribute("aria-hidden", "true");
      li.append(sw, text(doc, "cm-lab", p.label), text(doc, "cm-val", fmt(p.value)));
      legend.appendChild(li);
    }
    svg.appendChild(g);
    ring.appendChild(svg);
    wrap.append(ring, legend);
  }
  figure.textContent = "";
  figure.appendChild(wrap);
  return { findings, css: css.join("\n") };
}
