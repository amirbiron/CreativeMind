/**
 * הוראות המערכת לכל תפקיד: שכבות Base ו-Voice (הועתקו מילה במילה מ-lib/prompts/layers, גרסה 1), ואחריהן כרטיס התפקיד
 * מ-deck-role-cards-v2.md. הסדר כמו בפרודקשן (lib/prompts/roles.ts): השכבות קודם, הכרטיס אחריהן.
 * איזו שכבה לאיזה תפקיד — לפי הטבלה בפרודקשן: Art Director ו-Slide Designer כותבים טקסט עברי שאנשים קוראים (‏_he) ←
 * Base + Voice, כמו visual-language ו-presentation. ה-Critic דומה ל-quality-reviewer ← Base בלבד. (הנחה שלי; כתובה גם ב-CHANGES.md)
 *
 * השינויים בכרטיס ה-Slide Designer נעשים כאן כהחלפות מפורשות על הטקסט המקורי, וכל החלפה חייבת להופיע בו בדיוק פעם אחת —
 * כך כל שינוי גלוי ונבדק. הכרטיסים המוכנים נכתבים ל-cards/generated/ לתיעוד.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "cards");
const read = (f) => fs.readFileSync(path.join(DIR, f), "utf8").replace(/\s+$/, "");
const BASE = read("base.txt");
const VOICE = read("voice.txt");

function replaceOnce(text, from, to, label) {
  const n = text.split(from).length - 1;
  if (n !== 1) throw new Error(`card change "${label}": expected exactly 1 occurrence, found ${n}`);
  return text.replace(from, () => to);
}

/** שינוי משותף לכל הזרועות (דגש 2 של אמיר): CSS לשקופית בנפרד, וגיליון משותף נעול בסבב תיקון */
const COMMON = [
  {
    label: "fix mode: shared stylesheet locked",
    from: "Return only the changed slides (and the stylesheet if you changed it).",
    to: "Return only the changed slides. The shared stylesheet is locked in fix mode: put every style change for a slide in that slide's own css (code scopes it to that slide, so it cannot affect any other slide). A changed shared css is ignored.",
  },
];

const OUTPUT_HTML = `## Output
JSON only:
{ "css": string,
  "slides": [{ "id": "{slideId}", "html": string, "css": string, "intent_he": string }] }
css (top level): the shared stylesheet for the whole deck. slides[].css: styles for that slide only; code scopes every selector in it to that slide.
intent_he: one Hebrew sentence describing the composition idea of the slide.`;

const C_CHANGES = [
  ...COMMON,
  {
    label: "output: per-slide css",
    from: `## Output
JSON only:
{ "css": string,
  "slides": [{ "id": "{slideId}", "html": string, "intent_he": string }] }
intent_he: one Hebrew sentence describing the composition idea of the slide.`,
    to: OUTPUT_HTML,
  },
];

// זרוע A — HTML חופשי: הטקסט האמיתי בתוך הקוד, בלי binding ובלי מזהים (בריף 1). נשאר רק מה שמשותף לכל הזרועות:
// נכסים ותרשימים מצוירים בקוד (אותם נכסים לכולם; SVG בלי <text>), ובלי URLs.
const A_DIALECT = `## HTML dialect (mandatory)
- One <section class="slide" data-slide="{slideId}" dir="rtl"> per slide, designed at 1920×1080.
- Write the slide's real text directly in your HTML, exactly as it appears in the content: the title, every block field and every item. Do not rewrite, shorten, translate or add words. Every piece of content must appear on its slide.
- Images: <img data-asset="{slot}" data-focus="x,y"> with x,y in 0–1. Never a URL.
- Charts: <figure data-chart="{blockId}" data-spec='{"type":"bar|column|line|donut","highlight":["{pointId}",...],"labels":"direct|axis","sort":"desc|none"}'></figure>. Code draws the chart (bars and labels) inside the figure from the data; you size and place the figure. Write the data block's takeaway, source and unit yourself as text.
- Decorative graphics: inline <svg> with shapes and paths only — no <text>, no <foreignObject>, no links.
- Styling: one shared stylesheet for the deck, built on the direction tokens (var(--...)). Per-slide classes are fine. No style attributes, no <script>, no event handlers, no external URLs, no @import, no position: fixed. Font families only from the tokens.
- Export-safe CSS (preferred): solid colors, linear gradients, borders, border-radius, opacity, absolute / flex / grid layout, rotate / scale transforms, box-shadow, polygon clip-path on images.
- Web-only CSS (sparingly; becomes a flattened background in PowerPoint): blend modes, filters, masks, backdrop-filter, complex clip-paths. Never put text inside a web-only effect.
- Code isolates Latin and numeric runs inside Hebrew text automatically. Do not try to handle bidi in your markup.`;

// זרוע B — Scene Graph (בריף 1): רשימת אלמנטים עם x, y, w, h ב-px, ‏z, ‏rotation, סגנון טקסט, צבע, והפניות לתוכן ולנכסים
const B_DIALECT = `## Scene graph format (mandatory)
- Each slide is a list of elements placed in px on a 1920×1080 canvas. Origin is the top-left corner and x grows to the right (RTL is about reading order and text direction, not coordinates: the reading path still starts top-right).
- Every element: { "id": unique within the slide, "kind": "text" | "shape" | "image" | "chart", "x", "y", "w", "h" (px), "z" (integer stacking order), "rotation" (degrees, optional) }.
- text: { "ref", "style": { "font": "display" | "text", "size" (px), "weight", "color" (a token name, e.g. "--c-text"), "align": "right" | "center" | "left", "line_height" (unitless) }, "fit": { "min": px } or "fixed" }.
  - No literal text. "ref" says where the words come from: "title" | "{blockId}" (a statement) | "{blockId}.{field}" (quote.text, quote.attribution, stat.value, stat.label, stat.context, stat.source, comparison.verdict, data.takeaway, data.source) | "{itemId}.text" | "{itemId}.label" | "{itemId}.detail" | "{pointId}.label" | "{pointId}.value".
  - There is no repeat: place every item explicitly by its id. Adding, removing or reordering items will then require a redesign.
  - The text wraps inside w and must fit inside h at its size. fit.min is the smallest acceptable size for that role (titles ≥ 44, body ≥ 24, captions ≥ 18); code shrinks the text down to it if needed.
- shape: { "shape": "rect" | "ellipse" | "line", "fill": token name or "none", "stroke": token name (optional), "stroke_width" (px), "radius" (px), "opacity" (0–1) }. A line runs from (x, y) to (x + w, y + h).
- image: { "asset": "{slot}", "focus": [x, y] in 0–1, "opacity" (optional) }. Never a URL.
- chart: { "block": "{blockId}", "spec": { "type": "bar" | "column" | "line" | "donut", "highlight": ["{pointId}", ...], "labels": "direct" | "axis", "sort": "desc" | "none" } }. Code draws the chart inside the box from the data.
- Colors only as token names from the direction. Fonts only "display" or "text".
- Code isolates Latin and numeric runs inside Hebrew text automatically.`;

const B_OUTPUT = `## Output
JSON only:
{ "slides": [{ "id": "{slideId}", "background": token name, "elements": [ ... ], "intent_he": string }] }
intent_he: one Hebrew sentence describing the composition idea of the slide.`;

const ORIGINAL_DIALECT_START = "## Anchored HTML dialect (mandatory)";
const ORIGINAL_DIALECT_END = "\n\n## Hebrew typography";

function swapDialect(card, replacement) {
  const a = card.indexOf(ORIGINAL_DIALECT_START);
  const b = card.indexOf(ORIGINAL_DIALECT_END);
  if (a < 0 || b < 0 || b < a) throw new Error("dialect section not found in the Slide Designer card");
  return card.slice(0, a) + replacement + card.slice(b);
}

const A_CHANGES = [
  ...COMMON,
  { label: "failure modes: literal text is the format in A", from: "- Literal text in HTML, unbound text, URLs.", to: "- Changing the content's wording; leaving content out; URLs." },
  { label: "fix mode: no data-el in A", from: "Keep the data-el ids of elements you keep. ", to: "" },
  C_CHANGES[1],
];
const B_CHANGES = [
  ...COMMON.map((c) => ({ ...c, to: c.to.replace("put every style change for a slide in that slide's own css (code scopes it to that slide, so it cannot affect any other slide). A changed shared css is ignored.", "there is none in this format; every change lives in the slide's elements.") })),
  { label: "failure modes: B", from: "- Literal text in HTML, unbound text, URLs.", to: "- Literal text, refs that do not exist, URLs." },
  { label: "fix mode: element ids in B", from: "Keep the data-el ids of elements you keep.", to: "Keep the ids of elements you keep." },
  { label: "hebrew typography: balance is applied by code in B", from: "- Titles: use text-wrap: balance; avoid a single word alone on the last line.", to: "- Titles: code balances title lines; size the title box so that no single word sits alone on the last line." },
  {
    label: "output: scene graph",
    from: `## Output
JSON only:
{ "css": string,
  "slides": [{ "id": "{slideId}", "html": string, "intent_he": string }] }
intent_he: one Hebrew sentence describing the composition idea of the slide.`,
    to: B_OUTPUT,
  },
];

/** כרטיס ה-Slide Designer לזרוע */
export function slideDesignerCard(arm) {
  let card = read("slide-designer.txt");
  if (arm === "A") card = swapDialect(card, A_DIALECT);
  if (arm === "B") card = swapDialect(card, B_DIALECT);
  const changes = arm === "A" ? A_CHANGES : arm === "B" ? B_CHANGES : C_CHANGES;
  for (const c of changes) card = replaceOnce(card, c.from, c.to, `${arm}: ${c.label}`);
  return card;
}

export function systemFor(role, arm = "C") {
  if (role === "art-director") return [BASE, VOICE, read("art-director.txt")].join("\n\n");
  if (role === "slide-designer") return [BASE, VOICE, slideDesignerCard(arm)].join("\n\n");
  if (role === "visual-critic") return [BASE, read("visual-critic.txt")].join("\n\n");
  throw new Error(`unknown role ${role}`);
}

/** כותב את הכרטיסים המוכנים לתיעוד */
export function writeGeneratedCards() {
  const out = path.join(DIR, "generated");
  fs.mkdirSync(out, { recursive: true });
  for (const arm of ["A", "B", "C"]) fs.writeFileSync(path.join(out, `slide-designer.${arm}.txt`), slideDesignerCard(arm) + "\n");
}
