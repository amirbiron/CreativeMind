/**
 * זיהוי ויישור RTL לבלוקי קוד עם תוכן בעברית, ועברית בתוך שורת קוד.
 *
 * הועבר מ-CodeBot (webapp/static/js/utils/rtl-code.js, commit 09b8055) בלי שינוי באלגוריתם. ההסבר המלא נמצא
 * במסמך "מדריך-תצוגת-Markdown-RTL.md" ב-Ck, סעיפים 4 ו-5. שלוש הפונקציות שהצינור קורא להן:
 *
 * - `applyRtlIfHebrew` — בלוק בלי שם שפה אמיתי שיותר מ-30% מהאותיות בו עבריות מקבל `direction: rtl`. רצה **לפני**
 *   ההדגשה: highlight.js מוסיף לבלוק בלי שפה את השפה שניחש, ואחרי זה הבלוק כבר נראה כמו בלוק עם שפה.
 * - `wrapInnerFences` — בתוך בלוק עברי, דוגמת קוד עם גדרות משלה נעטפת ב-`dir="ltr"`. רצה **אחרי** ההדגשה, כי
 *   ההדגשה כותבת את תוכן הבלוק מחדש ומוחקת עטיפה שנוספה לפניה.
 * - `isolateHebrewTokens` — בבלוק קוד רגיל, הגוף של הערה או מחרוזת עבריות נעטף ב-`dir="rtl"`. רצה בסוף ההדגשה.
 *
 * כל העטיפות גוזרות מתוך ה-HTML שכבר נצבע (`wrapTextRanges`), ולכן `textContent` נשאר זהה תו בתו, וכפתור
 * ההעתקה מעתיק בדיוק את המקור.
 */

const HEBREW_THRESHOLD = 0.3;

/**
 * כמה אותיות עבריות וכמה אותיות בכלל יש בטקסט. "אות" היא עברית (U+0590–U+05FF) או לטינית (A-Z, a-z).
 * ספרות, רווחים, חיצים וסימני פיסוק מחוץ לטווח העברי לא נספרים, כדי שלא ידללו את היחס.
 */
function letterCounts(text: string | null | undefined): { hebrew: number; letters: number } {
  const s = text == null ? "" : String(text);
  let hebrew = 0;
  let letters = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x0590 && c <= 0x05ff) {
      hebrew++;
      letters++;
    } else if ((c >= 0x0041 && c <= 0x005a) || (c >= 0x0061 && c <= 0x007a)) {
      letters++;
    }
  }
  return { hebrew, letters };
}

// ההחלטה עצמה. התנאי הוא "גדול מ-30%", ולכן השם isHebrewMajority מטעה: היא לא בודקת רוב (סעיף 4 במדריך).
function hebrewShareAboveThreshold(hebrew: number, letters: number): boolean {
  return letters > 0 && hebrew / letters > HEBREW_THRESHOLD;
}

export function isHebrewMajority(text: string | null | undefined): boolean {
  const counts = letterCounts(text);
  return hebrewShareAboveThreshold(counts.hebrew, counts.letters);
}

/**
 * שמות שאינם שפת תכנות אמיתית. בלוק שנושא אחד מהם נחשב "בלי שפה", ולכן הוא עדיין מועמד ליישור לימין.
 * `markdown` ו-`md` כאן כי בלוק Markdown הוא טקסט לקריאה ולא קוד.
 */
export const PLAIN_LANGUAGE_NAMES: readonly string[] = Object.freeze([
  "plaintext", "text", "nohighlight", "none", "txt", "markdown", "md",
]);

// הגבול אחרי השם הוא "אין אחריו אות, סימן צירוף, ספרה או קו תחתון" בכל כתב, ולא `\b`: ב-JavaScript `\b`
// מכיר רק [A-Za-z0-9_], ולכן `mdעברית` היה נחשב `md`. `\p{…}` עובד רק עם הדגל `u`.
const NAME_END = "(?![\\p{L}\\p{M}\\p{N}_])";
const PLAIN_LANGUAGE_PREFIX = PLAIN_LANGUAGE_NAMES.map((n) => n + NAME_END).join("|");

const EXPLICIT_LANGUAGE_RE = new RegExp("\\blanguage-(?!" + PLAIN_LANGUAGE_PREFIX + ")\\S+", "u");
const PLAIN_LANGUAGE_NAME_RE = new RegExp("^(?:" + PLAIN_LANGUAGE_PREFIX + ")", "u");

/**
 * האם שם השפה הגולמי הוא שפה אמיתית. **רגיש לרישיות במכוון**, כמו הביטוי שבודק את המחלקה: `Text` נחשב שפה.
 * ובדיקת תחילית ולא שוויון, כי markdown-it מפיק `language-text,` על גדר כזו, והביטוי רואה שם `text`.
 */
export function hasExplicitLanguageName(name: string | null | undefined): boolean {
  const n = String(name || "").trim();
  if (!n) return false;
  return !PLAIN_LANGUAGE_NAME_RE.test(n);
}

export function hasExplicitLanguage(block: Element): boolean {
  return EXPLICIT_LANGUAGE_RE.test(block.className || "");
}

/**
 * מחיל `direction: rtl` ואת המחלקה `rtl-code` על ה-`pre` של בלוק בלי שפה אמיתית שהעברית בו עוברת את הסף,
 * או מסיר אותם. הכיוון והיישור נכתבים כסגנון inline בשני המקרים. **חייבת לרוץ לפני ההדגשה.**
 */
export function applyRtlIfHebrew(block: HTMLElement): boolean {
  const parent = block.closest("pre");
  if (!parent) return false;

  const isHebrew = !hasExplicitLanguage(block) && isHebrewMajority(block.textContent);

  parent.style.direction = isHebrew ? "rtl" : "ltr";
  parent.style.textAlign = isHebrew ? "right" : "left";

  if (isHebrew) parent.classList.add("rtl-code");
  else parent.classList.remove("rtl-code");

  return isHebrew;
}

// ─── קטעי קוד פנימיים בבלוק עברי ───────────────────────────────────
//
// הכיוון נקבע לפי סוג התוכן ולא לפי האותיות: טקסט ורשימות הולכים עם כיוון הבלוק, ורק קוד הוא משמאל לימין.
// גדר פנימית היא קוד, אלא אם שם השפה שלה אינו מצהיר על קוד והתוכן שלה עובר את הסף — אז היא טקסט, ונשארת עם
// כיוון הבלוק, כולל שורות הגדר שלה. ואותה שאלה בכל רמה.

type FenceOpening = { marker: string; length: number; lang: string };

/**
 * האם השורה פותחת גדר, ובאיזו. הכלל של CommonMark 0.31.2 סעיף 4.5, כפי ש-markdown-it מממש אותו
 * (`fence` ב-dist/markdown-it.mjs — נבדק מול 15.0.3, זהה לכלל ש-CodeBot העתיק מ-14.1.0): שלושה גרשיים או טילדות
 * לפחות, ובגדר של גרשיים השארית אינה מכילה גרש. `lang` הוא המילה הראשונה אחרי `trim()`, כמו ב-renderer.
 * הזחה אינה נבדקת בכוונה: דוגמה שנכתבה בתוך פריט ברשימה מוזחת היא עדיין קוד.
 * סריקה של תווים ולא ביטוי רגולרי, כי ביטוי שמפצל רווחים בתוך עצמו נמדד ב-Markdown-Docs ב-1.6 שניות לשורה.
 */
export function fenceOpening(line: string): FenceOpening | null {
  const s = String(line);
  let i = 0;
  while (i < s.length && (s[i] === " " || s[i] === "\t")) i++;
  const marker = s[i];
  if (marker !== "`" && marker !== "~") return null;
  const start = i;
  while (i < s.length && s[i] === marker) i++;
  if (i - start < 3) return null;
  if (marker === "`" && s.indexOf("`", i) >= 0) return null;
  const info = s.slice(i).trim();
  const gap = info.search(/\s/);
  return { marker, length: i - start, lang: gap < 0 ? info : info.slice(0, gap) };
}

/** האם השורה יכולה לסגור גדר: שורה שכולה אותו תו, ואחריו רק רווחים או טאבים. */
function closingRun(line: string): { marker: string; length: number } | null {
  const s = String(line);
  let i = 0;
  while (i < s.length && (s[i] === " " || s[i] === "\t")) i++;
  const marker = s[i];
  if (marker !== "`" && marker !== "~") return null;
  const start = i;
  while (i < s.length && s[i] === marker) i++;
  const length = i - start;
  while (i < s.length && (s[i] === " " || s[i] === "\t")) i++;
  return i === s.length ? { marker, length } : null;
}

type Fence = {
  open: number;
  close: number;
  last: number;
  length: number;
  parent: Fence | null;
  depth: number;
  code: boolean;
  text?: boolean;
};

// המקום של הגדר הראשונה שאורכה לכל היותר `length`. האורכים ב-candidates יורדים ממש, ולכן חיפוש בינארי.
function firstClosable(candidates: Fence[], length: number): number {
  let lo = 0;
  let hi = candidates.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candidates[mid].length <= length) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

export type FencePart = { ltr: boolean; from: number; to: number };

/**
 * מחלקת את הטקסט של בלוק לקטעים רציפים של שורות. קטע `ltr` הוא דוגמת קוד — מהגדר הפותחת עד הסוגרת, כולל שתיהן,
 * או עד הסוף כשהגדר לא נסגרה. מעבר אחד על השורות עם מחסנית של הגדרות הפתוחות, ולכן ליניארי, כי התצוגה החיה
 * מרנדרת מחדש בכל הקלדה.
 */
export function innerFences(text: string | null | undefined): FencePart[] {
  const lines = String(text == null ? "" : text).split("\n");
  const n = lines.length;
  const hebrewBefore = [0];
  const lettersBefore = [0];
  for (let k = 0; k < n; k++) {
    const counts = letterCounts(lines[k]);
    hebrewBefore.push(hebrewBefore[k] + counts.hebrew);
    lettersBefore.push(lettersBefore[k] + counts.letters);
  }

  const fences: Fence[] = [];
  const open: Fence[] = [];
  const closable: Record<string, Fence[]> = { "`": [], "~": [] };
  for (let i = 0; i < n; i++) {
    if (open.length) {
      const run = closingRun(lines[i]);
      const candidates = run ? closable[run.marker] : null;
      const at = candidates && run ? firstClosable(candidates, run.length) : 0;
      if (candidates && at < candidates.length) {
        const closed = candidates[at];
        for (let k = open.length - 1; k > closed.depth; k--) open[k].last = i - 1;
        closed.close = i;
        closed.last = i;
        open.length = closed.depth;
        for (const m of ["`", "~"]) {
          const list = closable[m];
          while (list.length && list[list.length - 1].depth >= closed.depth) list.pop();
        }
        continue;
      }
    }
    const parent = open.length ? open[open.length - 1] : null;
    if (parent && parent.code) continue;
    const opening = fenceOpening(lines[i]);
    if (!opening) continue;
    const fence: Fence = {
      open: i, close: -1, last: n - 1, length: opening.length, parent, depth: open.length,
      code: hasExplicitLanguageName(opening.lang),
    };
    fences.push(fence);
    open.push(fence);
    const same = closable[opening.marker];
    if (!same.length || opening.length < same[same.length - 1].length) same.push(fence);
  }

  // ההחלטה לפי סדר הפתיחה — הורה לפני ילדיו. גדר שההורה שלה הוא קוד כבר בתוך קטע ltr.
  const parts: FencePart[] = [];
  let from = 0;
  const take = (ltr: boolean, a: number, b: number) => {
    if (b > a) parts.push({ ltr, from: a, to: b });
  };
  for (const f of fences) {
    if (f.parent && !f.parent.text) continue;
    const contentEnd = f.close >= 0 ? f.close : f.last + 1;
    f.text = !f.code && hebrewShareAboveThreshold(
      hebrewBefore[contentEnd] - hebrewBefore[f.open + 1],
      lettersBefore[contentEnd] - lettersBefore[f.open + 1],
    );
    if (f.text) continue;
    take(false, from, f.open);
    take(true, f.open, f.last + 1);
    from = f.last + 1;
  }
  take(false, from, n);
  return parts;
}

type TextRange = { start: number; end: number };

/** טווחי התווים של הקטעים ה-ltr בטקסט. הקטע נושא בסופו את ירידת השורה שאחרי הגדר הסוגרת. */
export function innerFenceRanges(text: string | null | undefined): TextRange[] {
  const s = String(text == null ? "" : text);
  const lineStarts = [0];
  for (let k = 0; k < s.length; k++) {
    if (s.charCodeAt(k) === 10) lineStarts.push(k + 1);
  }
  const ranges: TextRange[] = [];
  for (const part of innerFences(s)) {
    if (!part.ltr) continue;
    ranges.push({
      start: lineStarts[part.from],
      end: part.to < lineStarts.length ? lineStarts[part.to] : s.length,
    });
  }
  return ranges;
}

// אורך הטקסט של צומת, כפי שהוא נספר ב-textContent של ההורה. הערת HTML אינה טקסט.
function textLength(node: Node): number {
  if (node.nodeType === 3) return (node as Text).data.length;
  if (node.nodeType === 1) return (node.textContent ?? "").length;
  return 0;
}

/**
 * מפצלת צומת לחלקים לפי `cuts` — מיקומים בטקסט שלו, ממוינים, ממש בתוכו. אלמנט משוכפל בלי ילדיו לכל חלק,
 * והילדים מתחלקים בין השכפולים, כך שטוקן צבוע שהגבול עובר בתוכו הופך לשני אלמנטים עם אותה מחלקה.
 */
function splitNode(node: Node, cuts: number[]): Node[] {
  if (!cuts.length) return [node];
  const doc = node.ownerDocument as Document;
  const parts: Node[] = [];
  if (node.nodeType === 3) {
    const data = (node as Text).data;
    let from = 0;
    for (const cut of cuts) {
      parts.push(doc.createTextNode(data.slice(from, cut)));
      from = cut;
    }
    parts.push(doc.createTextNode(data.slice(from)));
    return parts;
  }
  for (let i = 0; i <= cuts.length; i++) parts.push(node.cloneNode(false));
  let seen = 0;
  let k = 0;
  for (const child of Array.from(node.childNodes)) {
    const len = textLength(child);
    while (k < cuts.length && cuts[k] <= seen) k++;
    const inner: number[] = [];
    for (let j = k; j < cuts.length && cuts[j] < seen + len; j++) inner.push(cuts[j] - seen);
    const segment = k;
    splitNode(child, inner).forEach((part, n) => parts[segment + n].appendChild(part));
    seen += len;
  }
  return parts;
}

/**
 * עוטפת כל טווח (במיקומי התווים של `textContent` של `root`, ממוינים ולא חופפים) באלמנט ש-`makeWrapper` מחזיר,
 * כילד ישיר של `root`. גוזרת מתוך ה-HTML שכבר נצבע ולא צובעת מחדש. ליניארית, במעבר אחד.
 */
function wrapTextRanges(root: Element, ranges: TextRange[], makeWrapper: () => Element): number {
  if (!ranges.length) return 0;
  const cuts: number[] = [];
  for (const r of ranges) cuts.push(r.start, r.end);
  const pieces: { node: Node; start: number; end: number }[] = [];
  let seen = 0;
  let k = 0;
  for (const child of Array.from(root.childNodes)) {
    const len = textLength(child);
    while (k < cuts.length && cuts[k] <= seen) k++;
    const inner: number[] = [];
    for (let j = k; j < cuts.length && cuts[j] < seen + len; j++) inner.push(cuts[j] - seen);
    const bounds = [seen, ...inner.map((c) => seen + c), seen + len];
    splitNode(child, inner).forEach((part, n) => {
      pieces.push({ node: part, start: bounds[n], end: bounds[n + 1] });
    });
    seen += len;
  }
  const frag = (root.ownerDocument as Document).createDocumentFragment();
  const wrappers: Element[] = [];
  let r = 0;
  for (const p of pieces) {
    while (r < ranges.length && ranges[r].end <= p.start) r++;
    const range = ranges[r];
    // חלק באורך אפס נכנס רק כשהוא ממש בפנים, כמו שהוא לא נכנס לקטע כשהוא יושב בדיוק על הגבול
    const inside = range && (p.end > p.start
      ? range.start <= p.start && p.end <= range.end
      : range.start < p.start && p.start < range.end);
    if (inside) {
      if (!wrappers[r]) {
        wrappers[r] = makeWrapper();
        frag.appendChild(wrappers[r]);
      }
      wrappers[r].appendChild(p.node);
    } else {
      frag.appendChild(p.node);
    }
  }
  while (root.firstChild) root.removeChild(root.firstChild);
  root.appendChild(frag);
  return wrappers.filter(Boolean).length;
}

/**
 * עוטפת כל קטע קוד פנימי של בלוק עברי ב-`<span class="rtl-code-ltr" dir="ltr">`, ומחזירה כמה קטעים נעטפו.
 * **חייבת לרוץ אחרי ההדגשה.** ההחלטה אם הבלוק עברי נקראת מהמחלקה `rtl-code` ש-`applyRtlIfHebrew` שמה.
 * לא עוטפת פעמיים.
 */
export function wrapInnerFences(block: Element): number {
  const pre = block.closest ? block.closest("pre") : null;
  if (!pre || !pre.classList.contains("rtl-code")) return 0;
  if (block.querySelector(".rtl-code-ltr")) return 0;
  const doc = block.ownerDocument;
  return wrapTextRanges(block, innerFenceRanges(block.textContent), () => {
    const wrapper = doc.createElement("span");
    wrapper.className = "rtl-code-ltr";
    wrapper.setAttribute("dir", "ltr");
    return wrapper;
  });
}

// ─── הערות ומחרוזות עבריות בתוך שורת קוד ───────────────────────────
//
// כל שורה בבלוק קוד היא פסקה משמאל לימין, ולכן הערה כמו `// הצורה המינימלית של צומת hast שהתוסף צריך` מתפרקת
// לשני קטעים עבריים בסדר הקריאה ההפוך. הגוף של ההערה או המחרוזת נעטף ב-`<span dir="rtl">`, והדפדפן מבודד אותו
// בלי שורת CSS. ההזחה, סימני ההערה והשלד של המחרוזת (תחילית וגרשיים) נשארים בחוץ.

type CommentOpener = { text: string; repeats?: boolean; word?: boolean };

const COMMENT_OPENERS: CommentOpener[] = [
  { text: "//", repeats: true },
  { text: "#", repeats: true },
  { text: "--" },
  { text: "/*", repeats: true },
  { text: "*" },
  { text: "<!--" },
  { text: '"""' },
  { text: "'''" },
  { text: ";", repeats: true },
  { text: "%", repeats: true },
  { text: "!", repeats: true },
  { text: "'" },
  { text: "REM", word: true },
];
const COMMENT_CLOSERS = ["*/", "-->", '"""', "'''"];

// שלד המחרוזת: בפתיחה — תחילית צמודה וגרש, ובסגירה — הגרש ו-`#` של Rust. רק בשורה הראשונה ובאחרונה של הטוקן.
const STRING_OPEN = /^[A-Za-z0-9@$#]*(?:"""|'''|"|'|`)/;
const STRING_CLOSE = /(?:"""|'''|"|'|`)#*$/;
// מחרוזת raw של C ו-C++: `R"tag(` … `)tag"`, וה-tag חלק מהשלד
const CPP_RAW_OPEN = /^(?:u8?|U|L)?R"([^()\\ ]{0,16})\(/;

function isSpace(ch: string): boolean {
  return /\s/.test(ch);
}

// אורך סימן הפתיחה של הערה ב-line[at], או אפס
function commentOpenerLength(line: string, at: number): number {
  for (const opener of COMMENT_OPENERS) {
    let len = opener.text.length;
    const found = opener.word
      ? line.slice(at, at + len).toUpperCase() === opener.text && isSpace(line.charAt(at + len))
      : line.slice(at, at + len) === opener.text;
    if (!found) continue;
    if (opener.repeats) {
      const last = opener.text.charAt(len - 1);
      while (line.charAt(at + len) === last) len++;
    }
    return len;
  }
  return 0;
}

/** הגוף של שורה בטוקן: בלי הרווחים בשני הקצוות, ובהערה גם בלי סימן הפתיחה והסגירה. סריקה ליניארית. */
function lineBody(line: string, isComment: boolean): TextRange {
  let start = 0;
  let end = line.length;
  while (start < end && isSpace(line.charAt(start))) start++;
  if (isComment) {
    start += commentOpenerLength(line, start);
    while (start < end && isSpace(line.charAt(start))) start++;
  }
  while (end > start && isSpace(line.charAt(end - 1))) end--;
  if (isComment) {
    for (const closer of COMMENT_CLOSERS) {
      if (end - closer.length >= start && line.slice(end - closer.length, end) === closer) {
        end -= closer.length;
        break;
      }
    }
    while (end > start && isSpace(line.charAt(end - 1))) end--;
  }
  return { start, end };
}

const HEBREW_TOKENS = ".hljs-comment, .hljs-string";

/**
 * טווחי הגוף שצריך לעטוף בטקסט של טוקן אחד, לכל שורה. שורה נעטפת כשהגוף שלה עובר את הסף **ויש בו יותר ממילה
 * אחת**: עטיפה של מילה בודדת הייתה הופכת את הסדר של מילים עבריות צמודות שכל אחת מהן טוקן משלה (ערך YAML).
 */
export function hebrewTokenRanges(text: string | null | undefined, isString: boolean): TextRange[] {
  const lines = String(text == null ? "" : text).split("\n");
  const ranges: TextRange[] = [];
  let offset = 0;
  let rawCloser: string | null = null;
  lines.forEach((line, i) => {
    const lineStart = offset;
    offset += line.length + 1;
    let lead = 0;
    let rest = line;
    if (isString) {
      if (i === 0) {
        const raw = CPP_RAW_OPEN.exec(rest);
        const open = raw || STRING_OPEN.exec(rest);
        if (raw) rawCloser = ")" + raw[1] + '"';
        if (open) {
          lead = open[0].length;
          rest = rest.slice(lead);
        }
      }
      if (i === lines.length - 1) {
        if (rawCloser) {
          if (rest.slice(-rawCloser.length) === rawCloser) rest = rest.slice(0, rest.length - rawCloser.length);
        } else {
          const close = STRING_CLOSE.exec(rest);
          if (close) rest = rest.slice(0, close.index);
        }
      }
    }
    const span = lineBody(rest, !isString);
    const body = rest.slice(span.start, span.end);
    if (!body || !/\s/.test(body) || !isHebrewMajority(body)) return;
    const start = lineStart + lead + span.start;
    ranges.push({ start, end: start + body.length });
  });
  return ranges;
}

/**
 * עוטפת ב-`<span dir="rtl">` את הגוף של כל הערה ומחרוזת עבריות בבלוק קוד שכבר נצבע. בלוק `pre.rtl-code` מדולג
 * (הוא כבר כולו מימין לשמאל), ורק הטוקן החיצוני נבדק. בטוחה להרצה חוזרת.
 */
export function isolateHebrewTokens(block: Element): number {
  if (!block || !block.querySelectorAll) return 0;
  if (block.closest && block.closest("pre.rtl-code")) return 0;
  const doc = block.ownerDocument;
  const makeWrapper = () => {
    const wrapper = doc.createElement("span");
    wrapper.setAttribute("dir", "rtl");
    return wrapper;
  };
  let count = 0;
  for (const token of Array.from(block.querySelectorAll(HEBREW_TOKENS))) {
    const outer = token.parentElement && token.parentElement.closest(HEBREW_TOKENS);
    if (outer && block.contains(outer)) continue;
    if (token.querySelector('span[dir="rtl"]')) continue;
    const ranges = hebrewTokenRanges(token.textContent, token.classList.contains("hljs-string"));
    count += wrapTextRanges(token, ranges, makeWrapper);
  }
  return count;
}
