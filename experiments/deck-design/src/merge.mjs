/**
 * מיזוג התוכן לתוך העיצוב (בריף 2.2). בזרוע C: ‏data-bind, ‏data-repeat, ‏data-asset, ‏data-chart. בזרוע A: רק נכסים,
 * תרשימים ובידוד דו-כיווני לטקסט שהמודל כתב (הטקסט כבר בקוד). כל טקסט מהתוכן נכנס ב-textContent בלבד (דרך fillText).
 *
 * מזהים יציבים בשכפול (דגש 4 של אמיר): כל עותק של תבנית data-repeat מקבל את מזהה הפריט שלו כסיומת לכל data-el שבתוכו
 * ("step" ← "step~i_ab12cd"). המזהה נגזר מהפריט ולא מהמיקום, ולכן הזזת פריטים לא משנה את המזהה של אף אלמנט, ושני עותקים
 * לא יכולים לקבל אותו מזהה (מזהי הפריטים ייחודיים במצגת — assignIds).
 */
import { renderChart } from "./chart.mjs";
import { fillText, textFragment } from "./bidi.mjs";
import { domWindow } from "./sanitize.mjs";

const doc = domWindow.document;

/** השדות שאפשר לקשור לכל סוג פריט, ואילו מהם אופציונליים (חסר ← האלמנט מוסתר, בלי ממצא) */
const ITEM_FIELDS = {
  "points-item": { fields: ["text"], optional: [] },
  column: { fields: ["label"], optional: [] },
  "comparison-item": { fields: ["text"], optional: [] },
  step: { fields: ["label", "detail"], optional: ["detail"] },
  series: { fields: ["label"], optional: [] },
  point: { fields: ["label", "value"], optional: [] },
};
const BLOCK_FIELDS = {
  statement: { fields: ["text"], optional: [] },
  quote: { fields: ["text", "attribution"], optional: [] },
  stat: { fields: ["value", "label", "context", "source"], optional: ["context"] },
  comparison: { fields: ["verdict"], optional: ["verdict"] },
  data: { fields: ["takeaway", "source", "unit"], optional: [] },
  points: { fields: [], optional: [] },
  process: { fields: [], optional: [] },
};

function indexSlide(slide) {
  const blocks = new Map();
  const items = new Map();
  const put = (it, kind) => items.set(it.id, { item: it, kind });
  for (const b of slide.blocks) {
    blocks.set(b.id, b);
    if (b.type === "points") b.items.forEach((it) => put(it, "points-item"));
    if (b.type === "comparison") b.columns.forEach((c) => { put(c, "column"); c.items.forEach((it) => put(it, "comparison-item")); });
    if (b.type === "process") b.steps.forEach((s) => put(s, "step"));
    if (b.type === "data") b.series.forEach((se) => { put(se, "series"); se.points.forEach((p) => put(p, "point")); });
  }
  return { blocks, items };
}

/** הרשימה ש-data-repeat עובר עליה: { kind, list } או null */
function repeatSource(key, block, context) {
  if (key === "@items") return context?.kind === "column" ? { kind: "comparison-item", list: context.item.items } : null;
  if (!block) return null;
  if (block.type === "points") return { kind: "points-item", list: block.items };
  if (block.type === "process") return { kind: "step", list: block.steps };
  if (block.type === "comparison") return { kind: "column", list: block.columns };
  if (block.type === "data") return { kind: "point", list: block.series[0].points };
  return null;
}

function suffixIds(el, suffix) {
  for (const n of [el, ...el.querySelectorAll("[data-el]")]) {
    if (n.hasAttribute("data-el")) n.setAttribute("data-el", `${n.getAttribute("data-el")}~${suffix}`);
  }
}

/** האלמנטים בתת-העץ של root שאין ביניהם לבין root מכל data-repeat (root עצמו לא נחשב) */
function directDescendants(root, selector) {
  return [...root.querySelectorAll(selector)].filter((el) => {
    for (let p = el.parentElement; p && p !== root; p = p.parentElement) if (p.hasAttribute("data-repeat")) return false;
    return true;
  });
}

/**
 * ממזג שקופית אחת. html — ה-HTML של השקופית אחרי ניקוי (sanitizeHtml, ‏stage "model"). מחזיר
 * { html, extraCss, findings }: ה-HTML הממוזג (עדיין צריך ניקוי final), CSS שהקוד שלנו מייצר (מיקוד תמונה), וממצאים.
 * arm — "C" (מעוגן) או "A" (חופשי). assets — slot ← { dataUrl }. notes — להוסיף הערות מרצה לייצוא.
 */
export function mergeSlide({ html, slide, assets, arm, notes = false }) {
  const findings = [];
  const extraCss = [];
  const add = (check, msg) => findings.push({ check, msg });
  const host = doc.createElement("div");
  host.innerHTML = html; // כבר עבר DOMPurify; נבנה ב-jsdom בלבד, לא בדפדפן
  const sections = host.querySelectorAll("section");
  if (sections.length !== 1) add("dialect", `expected 1 <section>, got ${sections.length}`);
  const section = sections[0] ?? host.appendChild(doc.createElement("section"));
  if (section.getAttribute("data-slide") !== slide.id) {
    add("dialect", `data-slide=${section.getAttribute("data-slide")} (expected ${slide.id})`);
    section.setAttribute("data-slide", slide.id);
  }
  section.setAttribute("dir", "rtl");
  const cls = (section.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
  if (!cls.includes("slide")) section.setAttribute("class", ["slide", ...cls].join(" "));
  const { blocks, items } = indexSlide(slide);

  const hide = (el) => { el.textContent = ""; el.setAttribute("hidden", ""); };
  const bindValue = (el, value) => { fillText(doc, el, typeof value === "number" ? String(value) : value); el.setAttribute("data-cm", "bound"); };

  function bindField(el, item, kind, field, label) {
    const spec = ITEM_FIELDS[kind];
    if (!spec.fields.includes(field)) { add("missing-binding", `${label} (${kind} has no "${field}")`); hide(el); el.setAttribute("data-cm", "missing"); return; }
    const v = item[field];
    if (v === undefined || v === "") { hide(el); return; }
    bindValue(el, v);
  }

  /** מרחיב container אחד של data-repeat, ואחר כך את המקוננים בכל עותק */
  function expand(c, context) {
    const key = c.getAttribute("data-repeat");
    const src = repeatSource(key, blocks.get(key), context);
    if (!src) { add("missing-binding", `data-repeat="${key}"`); hide(c); return; }
    const tpls = [...c.children];
    if (tpls.length !== 1) add("dialect", `data-repeat="${key}" has ${tpls.length} children (expected exactly 1 template)`);
    const tpl = tpls[0];
    tpls.forEach((t) => t.remove());
    if (!tpl) return;
    for (const item of src.list) {
      const clone = tpl.cloneNode(true);
      suffixIds(clone, item.id);
      const bound = [clone, ...directDescendants(clone, "[data-bind]")].filter((el) => (el.getAttribute("data-bind") ?? "").startsWith("@"));
      for (const el of bound) bindField(el, item, src.kind, el.getAttribute("data-bind").slice(1), el.getAttribute("data-bind"));
      const nested = clone.hasAttribute("data-repeat") ? [clone] : directDescendants(clone, "[data-repeat]");
      for (const inner of nested) expand(inner, { item, kind: src.kind });
      c.appendChild(clone);
    }
  }

  function resolve(b) {
    if (b === "title") return { value: slide.title };
    const parts = b.split(".");
    if (parts.length > 2) return { missing: true };
    const [id, field] = parts;
    if (blocks.has(id)) {
      const block = blocks.get(id);
      const spec = BLOCK_FIELDS[block.type];
      const f = field ?? (block.type === "statement" ? "text" : null);
      if (!f || !spec.fields.includes(f)) return { missing: true };
      return block[f] === undefined ? { absent: true } : { value: String(block[f]) };
    }
    if (items.has(id)) {
      const { item, kind } = items.get(id);
      const f = field ?? ITEM_FIELDS[kind].fields[0];
      if (!ITEM_FIELDS[kind].fields.includes(f)) return { missing: true };
      return item[f] === undefined ? { absent: true } : { value: String(item[f]) };
    }
    return { missing: true };
  }

  if (arm === "C") {
    // טקסט מילולי מחוץ ל-bindings (רק ב-C) — נבדק לפני שהתוכן נכנס
    const walker = doc.createTreeWalker(section, domWindow.NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeValue.trim()) add("literal-text", JSON.stringify(n.nodeValue.trim().slice(0, 40)));
    }
    // data-el חסר או כפול (לפני השכפול — אחריו הסיומות מבטיחות ייחוד)
    const seen = new Map();
    for (const el of section.querySelectorAll("*")) {
      const tag = el.tagName.toLowerCase();
      if (tag === "br" || (el.closest("svg") && tag !== "svg")) continue;
      const id = el.getAttribute("data-el");
      if (!id) { add("dialect", `<${tag}> without data-el`); continue; }
      seen.set(id, (seen.get(id) ?? 0) + 1);
    }
    for (const [id, n] of seen) if (n > 1) add("dialect", `data-el "${id}" used ${n} times`);

    for (const c of directDescendants(section, "[data-repeat]")) expand(c, null);

    for (const el of directDescendants(section, "[data-bind]")) {
      const b = el.getAttribute("data-bind");
      if (b.startsWith("@")) { add("missing-binding", `${b} outside data-repeat`); hide(el); continue; }
      const r = resolve(b);
      if (r.missing) { add("missing-binding", `data-bind="${b}"`); hide(el); el.setAttribute("data-cm", "missing"); }
      else if (r.absent) hide(el);
      else bindValue(el, r.value);
    }
    // אחרי המיזוג: כל data-el חייב להיות ייחודי בשקופית (כולל העותקים)
    const after = new Map();
    for (const el of section.querySelectorAll("[data-el]")) after.set(el.getAttribute("data-el"), (after.get(el.getAttribute("data-el")) ?? 0) + 1);
    for (const [id, n] of after) if (n > 1 && (seen.get(id) ?? 0) < 2) add("dialect", `after merge, data-el "${id}" appears ${n} times`);
    // כל טקסט חייב data-fit (כרטיס ה-Slide Designer)
    for (const el of section.querySelectorAll("[data-bind]")) {
      if (el.hasAttribute("hidden")) continue;
      const fit = el.getAttribute("data-fit");
      if (!fit) add("dialect", `data-fit missing on ${el.getAttribute("data-el")}`);
      else if (!/^(fixed|shrink:\d{1,3})$/.test(fit)) add("dialect", `bad data-fit "${fit}" on ${el.getAttribute("data-el")}`);
    }
  }

  // נכסים (כל הזרועות)
  for (const img of section.querySelectorAll("img")) {
    const slot = img.getAttribute("data-asset");
    if (!slot || !assets?.[slot]) { add("missing-binding", `img data-asset="${slot}"`); img.setAttribute("hidden", ""); continue; }
    img.setAttribute("src", assets[slot].dataUrl);
    img.setAttribute("alt", "");
    const focus = (img.getAttribute("data-focus") ?? "0.5,0.5").split(",").map(Number);
    const [fx, fy] = focus.length === 2 && focus.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ? focus : [0.5, 0.5];
    const elId = img.getAttribute("data-el");
    if (elId && /^[A-Za-z0-9_~-]+$/.test(elId)) {
      extraCss.push(`section[data-slide="${slide.id}"] img[data-el="${elId}"]{object-fit:cover;object-position:${(fx * 100).toFixed(1)}% ${(fy * 100).toFixed(1)}%}`);
    }
  }

  // תרשימים (כל הזרועות)
  for (const fig of section.querySelectorAll("[data-chart]")) {
    const block = blocks.get(fig.getAttribute("data-chart"));
    if (!block || block.type !== "data") { add("missing-binding", `data-chart="${fig.getAttribute("data-chart")}"`); fig.setAttribute("hidden", ""); continue; }
    let spec = {};
    try {
      const parsed = JSON.parse(fig.getAttribute("data-spec") ?? "{}");
      spec = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      add("dialect", "data-spec is not valid JSON");
    }
    // ה-data-el נכנס לסלקטור ב-CSS שהקוד מייצר (מיקום תוויות): רק תווים בטוחים, אחרת מזהה שלנו — כמו בתמונות למעלה
    if (!/^[A-Za-z0-9_~-]+$/.test(fig.getAttribute("data-el") ?? "")) fig.setAttribute("data-el", `chart-${block.id}`);
    const chart = renderChart(doc, fig, block, spec, `section[data-slide="${slide.id}"]`);
    for (const f of chart.findings) add("chart", f);
    if (chart.css) extraCss.push(chart.css);
  }

  // A: הטקסט כבר בקוד; מבודדים קטעים לטיניים/מספריים בכל צומת טקסט שהמודל כתב (מחוץ ל-SVG ולתרשים)
  if (arm === "A") {
    const walker = doc.createTreeWalker(section, domWindow.NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue.trim() && !n.parentElement.closest("svg,bdi,[data-cm]")) nodes.push(n);
    // כל צומת טקסט מוחלף בעטיפה אחת (ראו textFragment) — לא בכמה צמתים, כדי לא לפרק טקסט בתוך flex/grid
    for (const n of nodes) n.replaceWith(textFragment(doc, n.nodeValue));
  }

  if (notes && slide.notes) {
    const n = doc.createElement("div");
    n.setAttribute("data-pptx-notes", "");
    n.setAttribute("hidden", "");
    n.textContent = slide.notes;
    section.appendChild(n);
  }
  return { html: section.outerHTML, extraCss: extraCss.join("\n"), findings };
}
