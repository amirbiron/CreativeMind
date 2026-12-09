import type { MarkdownProfile } from "./renderer.ts";
import { getMarkdownRenderer } from "./renderer.ts";

/**
 * ניתוח Markdown לבדיקות הדטרמיניסטיות — של ערכת הבדיקות (lib/evals/checks.ts) ושל הבדיקות בזמן ריצה, שמוסיפות הערה
 * לתוצר (lib/ai/output-checks.ts). עד שלב 5 הקובץ ישב ב-lib/evals; הוא עבר לכאן כדי ששני הצדדים ישתמשו באותו קוד.
 * הפירוק נעשה עם אותו מופע של markdown-it שהאתר מרנדר בו
 * (lib/markdown/renderer.ts): ‏`chat` לתשובות העוזרים, ‏`document` לפעולות העורך. כך "רשימה", "כותרת" ו"בלוק קוד"
 * הם מה שהמשתמש רואה בפועל, ולא מה שביטוי רגולרי מנחש.
 *
 * מבנה הטוקנים לפי markdown-it 15.0.3 (node_modules/markdown-it/dist/markdown-it.mjs): ל-Token יש type, ‏tag, ‏nesting,
 * ‏map, ‏level, ‏markup, ‏info, ‏content ו-children. רשימות: bullet_list_open / ordered_list_open ו-list_item_open.
 */

export type MdToken = {
  type: string;
  tag: string;
  nesting: number;
  level: number;
  map: [number, number] | null;
  markup: string;
  info: string;
  content: string;
  children: MdToken[] | null;
  attrs: [string, string][] | null;
};

export type ParsedMarkdown = { source: string; lines: string[]; tokens: MdToken[] };

/**
 * מפרק טקסט לטוקנים. השורות מנורמלות כמו ב-markdown-it עצמו (כלל normalize: ‏\r\n ו-\r הופכים ל-\n), כדי שמספרי
 * השורות ב-token.map יתאימו ל-lines.
 */
export function parseMarkdown(text: string, profile: MarkdownProfile): ParsedMarkdown {
  const source = text.replace(/\r\n?/g, "\n");
  const tokens = getMarkdownRenderer(profile).parse(source, {}) as unknown as MdToken[];
  return { source, lines: source.split("\n"), tokens };
}

/**
 * הטקסט הרגיל של התשובה, בלי קוד: הטקסט של כל בלוק (פסקה, כותרת, פריט, תא) שורה אחר שורה, בלי קוד בשורה, בלי בלוקי
 * קוד, ובלי הטקסט של כתובת שהפכה לקישור בעצמה (linkify / ‏<url>) — אחרת סימן שאלה בתוך כתובת היה נספר כשאלה.
 * קישור עם טקסט ([טקסט](כתובת)) נשאר: הטקסט שלו הוא חלק מהתשובה, והכתובת ממילא לא בטקסט.
 *
 * הערה: האתר מרנדר עם typographer, שמחליף מירכאות ומקפים בטקסט. לבדיקות של מחרוזות מדויקות (שמות, מספרים, ביטויים
 * אסורים) משתמשים בטקסט הגולמי, ולא בזה.
 */
export function proseText(md: ParsedMarkdown, opts: { outsideLists?: boolean } = {}): string {
  const blocks: string[] = [];
  // עומק של פריט רשימה ושל טבלה: עם outsideLists, טקסט בתוכם הוא חלק מהתוצר (שם, סלוגן, שורה בטבלה) ולא פנייה למשתמש
  let containerDepth = 0;
  for (const token of md.tokens) {
    if (token.type === "list_item_open" || token.type === "table_open") containerDepth++;
    else if (token.type === "list_item_close" || token.type === "table_close") containerDepth--;
    if (token.type !== "inline" || !token.children) continue;
    if (opts.outsideLists && containerDepth > 0) continue;
    let out = "";
    let autolinkDepth = 0;
    for (const child of token.children) {
      if (child.type === "link_open" && (child.markup === "linkify" || child.markup === "autolink")) autolinkDepth++;
      else if (child.type === "link_close" && autolinkDepth > 0) autolinkDepth--;
      else if (autolinkDepth > 0) continue;
      else if (child.type === "text") out += child.content;
      else if (child.type === "softbreak" || child.type === "hardbreak") out += "\n";
    }
    blocks.push(out);
  }
  return blocks.join("\n");
}

/** כל הרשימות ברמה העליונה (לא רשימה בתוך פריט), ומספר הפריטים בכל אחת, לפי הסדר */
export function topLevelListSizes(md: ParsedMarkdown): number[] {
  const sizes: number[] = [];
  let depth = 0;
  for (const token of md.tokens) {
    if (token.type === "bullet_list_open" || token.type === "ordered_list_open") {
      depth++;
      if (depth === 1) sizes.push(0);
    } else if (token.type === "bullet_list_close" || token.type === "ordered_list_close") {
      depth--;
    } else if (token.type === "list_item_open" && depth === 1) {
      sizes[sizes.length - 1]++;
    }
  }
  return sizes;
}

export function headingCount(md: ParsedMarkdown): number {
  return md.tokens.filter((t) => t.type === "heading_open").length;
}

/**
 * בלוקי קוד מגודרים שלא נסגרו. ב-markdown-it בלוק כזה לא מסומן בטוקן: הוא פשוט נמשך עד סוף המיכל שלו, ו-map[1] הוא
 * השורה שאחרי התוכן (בכלל fence: ‏`state.line = nextLine + (haveEndMarker ? 1 : 0)`). לכן בלוק נחשב סגור כשהשורה
 * האחרונה בטווח שלו היא שורת סגירה: אותו תו (` או ~), לפחות באורך הפתיחה, ובלי שום דבר אחריו — אותו תנאי שהספרייה
 * בודקת. סימני ציטוט (>) ורווחים בתחילת השורה מוסרים לפני הבדיקה, כדי שגם בלוק בתוך ציטוט או פריט ייבדק.
 *
 * מקרה שלא נתפס (נדיר מאוד): שורת תוכן שנראית כמו סגירה אבל מוזחת בארבעה רווחים או יותר מעבר לבלוק.
 */
export function unclosedFences(md: ParsedMarkdown): number {
  let unclosed = 0;
  for (const token of md.tokens) {
    if (token.type !== "fence" || !token.map) continue;
    const [start, end] = token.map;
    const last = end - 1;
    const marker = token.markup[0];
    const line = (md.lines[last] ?? "").replace(/^[\s>]*/, "");
    const closing = last > start && line.length >= token.markup.length
      && [...line.trimEnd()].every((ch) => ch === marker)
      && line.trimEnd().length >= token.markup.length;
    if (!closing) unclosed++;
  }
  return unclosed;
}

/** תווי כיווניות (LRM, ‏RLM, ‏embedding, ‏override, ‏isolate) — אסורים בתוך קוד (מדריך העברית, 5.2–5.3 בספריית הפרומפטים) */
const BIDI_CONTROLS = /[‎‏‪-‮⁦-⁩]/;

/** כמה קטעי קוד (בלוקים וקוד בשורה) מכילים תו כיווניות */
export function bidiInCode(md: ParsedMarkdown): number {
  let n = 0;
  for (const token of md.tokens) {
    if ((token.type === "fence" || token.type === "code_block") && BIDI_CONTROLS.test(token.content)) n++;
    for (const child of token.children ?? []) {
      if (child.type === "code_inline" && BIDI_CONTROLS.test(child.content)) n++;
    }
  }
  return n;
}

/**
 * הקוד והקישורים של טקסט: תוכן כל בלוק קוד (עם שורת השפה), כל קוד בשורה, וכל כתובת של קישור (href אחרי הנרמול של
 * markdown-it, כך ששני הצדדים מושווים באותה צורה). משמש לבדיקה שפעולת עורך לא שינתה קוד או קישור.
 */
export function codeAndLinks(md: ParsedMarkdown): string[] {
  const items: string[] = [];
  for (const token of md.tokens) {
    if (token.type === "fence" || token.type === "code_block") items.push(`קוד:${token.info.trim()}\n${token.content}`);
    for (const child of token.children ?? []) {
      if (child.type === "code_inline") items.push(`קוד בשורה:${child.content}`);
      if (child.type === "link_open") {
        const href = child.attrs?.find(([name]) => name === "href")?.[1];
        if (href) items.push(`קישור:${href}`);
      }
    }
  }
  return items;
}

/**
 * השלד של הטקסט: הבלוקים ברמה העליונה, לפי הסדר, בלי פסקאות ובלי מספר הפריטים ברשימה — כותרת והרמה שלה, רשימה
 * והסוג שלה, טבלה, בלוק קוד, ציטוט, קו מפריד ומיכל. פעולה כמו "קיצור" יכולה לאחד פסקאות או לצמצם פריטים, אבל לא
 * להפוך רשימה לפסקה או להוריד כותרת (לפי ההוראה שלה: "שמור על המבנה (כותרות, רשימות)").
 */
export function blockOutline(md: ParsedMarkdown): string[] {
  const outline: string[] = [];
  for (const token of md.tokens) {
    if (token.level !== 0 || token.nesting === -1) continue;
    if (token.type === "heading_open") outline.push(token.tag);
    else if (token.type === "bullet_list_open") outline.push("רשימה");
    else if (token.type === "ordered_list_open") outline.push("רשימה ממוספרת");
    else if (token.type === "table_open") outline.push("טבלה");
    else if (token.type === "fence" || token.type === "code_block") outline.push("בלוק קוד");
    else if (token.type === "blockquote_open") outline.push("ציטוט");
    else if (token.type === "hr") outline.push("קו מפריד");
    else if (token.type.startsWith("container_") && token.nesting === 1) outline.push(token.type);
  }
  return outline;
}
