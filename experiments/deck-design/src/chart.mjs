/**
 * תרשים מנתוני block מסוג data (בריף 2.7): הקוד שלנו מצייר, לא המודל. העמודות הן SVG (צורות בלבד), והתוויות הן טקסט
 * HTML — כך שהן עוברות את הבידוד הדו-כיווני, משתמשות בגופני הטוקנים, ונשארות טקסט ניתן לעריכה בייצוא.
 * בלי style attributes: הגאומטריה כולה בתכונות SVG (viewBox ו-preserveAspectRatio="none"), והמראה ב-CHART_CSS שלמטה.
 * spec: { type: "bar" | "column", highlight: [pointId...], labels: "direct" | "axis", sort: "desc" | "none" }.
 * צבע הדגשה רק על העמודה, לא על הטקסט: טקסט קטן בצבע ה-accent נכשל בניגודיות (נמדד: 3.96 בבדיקת עשן), וזה פגם של הרנדרר
 * שלנו ולא של העיצוב.
 * line ו-donut מהכרטיס לא נתמכים ב-Spike (הבריף: "מספיקים bar ו-column") — הם מצוירים כ-column ונרשמים כממצא.
 */
import { fillText } from "./bidi.mjs";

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
.cm-track svg{position:absolute;inset:0;width:100%;height:100%;display:block;overflow:visible}
.cm-track rect{fill:var(--c-muted)}
.cm-hl .cm-track rect{fill:var(--c-accent)}
.cm-hl .cm-val{font-weight:800}
.cm-chart.cm-axis.cm-column{border-bottom:2px solid var(--c-muted)}
`;

function fmt(v) {
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
}

/**
 * ממלא את ה-figure בתרשים. מחזיר רשימת ממצאים (למשל סוג לא נתמך, נקודת highlight שלא קיימת). הנתונים כבר עברו Zod
 * (value מספר סופי), ולכן אין כאן בדיקת טיפוסים חוזרת.
 */
export function renderChart(doc, figure, block, spec) {
  const findings = [];
  const series = block.series[0];
  if (block.series.length > 1) findings.push("only the first series is drawn in the spike");
  let type = spec?.type === "bar" ? "bar" : "column";
  if (spec?.type && !["bar", "column"].includes(spec.type)) findings.push(`chart type ${spec.type} not supported, drawn as column`);
  const hl = new Set(Array.isArray(spec?.highlight) ? spec.highlight.map(String) : []);
  for (const id of hl) if (!series.points.some((p) => p.id === id)) findings.push(`highlight id ${id} not found`);
  let points = [...series.points];
  if (spec?.sort === "desc") points.sort((a, b) => b.value - a.value);
  const max = Math.max(...points.map((p) => p.value), 0) || 1;

  const wrap = doc.createElement("div");
  wrap.setAttribute("class", `cm-chart cm-${type}${spec?.labels === "axis" ? " cm-axis" : ""}`);
  wrap.setAttribute("data-el", `${figure.getAttribute("data-el")}~chart`);
  for (const p of points) {
    const cell = doc.createElement("div");
    cell.setAttribute("class", `${type === "column" ? "cm-col" : "cm-row"}${hl.has(p.id) ? " cm-hl" : ""}`);
    cell.setAttribute("data-el", `${figure.getAttribute("data-el")}~${p.id}`);
    const val = doc.createElement("div");
    val.setAttribute("class", "cm-val");
    val.setAttribute("data-cm", "chart-text");
    fillText(doc, val, fmt(p.value));
    const lab = doc.createElement("div");
    lab.setAttribute("class", "cm-lab");
    lab.setAttribute("data-cm", "chart-text");
    fillText(doc, lab, p.label);
    const track = doc.createElement("div");
    track.setAttribute("class", "cm-track");
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    const rect = doc.createElementNS(SVG_NS, "rect");
    const frac = Math.max(0, p.value) / max;
    if (type === "column") {
      rect.setAttribute("x", "10"); rect.setAttribute("width", "80");
      rect.setAttribute("y", String(100 - frac * 100)); rect.setAttribute("height", String(frac * 100));
    } else {
      // RTL: העמודה גדלה מימין לשמאל
      rect.setAttribute("y", "0"); rect.setAttribute("height", "100");
      rect.setAttribute("x", String(100 - frac * 100)); rect.setAttribute("width", String(frac * 100));
    }
    svg.appendChild(rect);
    track.appendChild(svg);
    if (type === "column") cell.append(val, track, lab);
    else cell.append(lab, track, val);
    wrap.appendChild(cell);
  }
  figure.textContent = "";
  figure.appendChild(wrap);
  return findings;
}
