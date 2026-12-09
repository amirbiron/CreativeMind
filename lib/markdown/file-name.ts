/**
 * שם קובץ בשורה עברית: הסיומת בקצה השמאלי, והשם מבודד מהטקסט שסביבו.
 *
 * הועבר מ-CodeBot (webapp/static/js/utils/file-name.js, commit 09b8055), וההסבר המלא נמצא במסמך
 * "מדריך-תצוגת-Markdown-RTL.md" ב-Ck, סעיף 6. בקצרה:
 *
 * - ב-`מדריך-תצוגת-Markdown-RTL.md` הנקודה יושבת בין שתי אותיות לטיניות, ואלגוריתם הכיווניות מדביק אותה אליהן,
 *   ולכן גם עם `dir="auto"` הסיומת יוצאת באמצע השם. `parts` מפרק שם כזה לשם ולסיומת, והסיומת נכתבת ב-`<bdi>`.
 * - `codeDir` מחליט על הכיוון של קוד בשורה: `rtl` לקוד שנראה כמו שם קובץ (נגמר בסיומת, בלי לוכסן) ויש בו עברית,
 *   ו-`auto` לכל קוד אחר. `dir="auto"` לבדו היה בוחר משמאל לימין בשם שמתחיל באות לטינית, כמו
 *   `pdf-עברי-ל-markdown-אפיון-גרסה-ראשונה.md`, והמילים העבריות היו מתהפכות.
 *
 * "עברית" ו"לטינית" הן טבלאות ולא `\p{Script=…}`, כמו במקור: כך ההחלטה זהה בכל דפדפן, גם כזה שמכיר גרסת יוניקוד
 * אחרת. הטבלאות הועתקו כמו שהן מהמקור (Node 22.23.4, יוניקוד 17.0).
 */

// אותיות הכתב העברי — `(?=\p{L})\p{Script=Hebrew}`
const HEBREW_LETTERS: ReadonlyArray<readonly [number, number]> = [
  [0x05d0, 0x05ea], [0x05ef, 0x05f2], [0xfb1d, 0xfb1d], [0xfb1f, 0xfb28], [0xfb2a, 0xfb36], [0xfb38, 0xfb3c],
  [0xfb3e, 0xfb3e], [0xfb40, 0xfb41], [0xfb43, 0xfb44], [0xfb46, 0xfb4f],
];

// אותיות הכתב הלטיני — `(?=\p{L})\p{Script=Latin}`
const LATIN_LETTERS: ReadonlyArray<readonly [number, number]> = [
  [0x0041, 0x005a], [0x0061, 0x007a], [0x00aa, 0x00aa], [0x00ba, 0x00ba], [0x00c0, 0x00d6], [0x00d8, 0x00f6],
  [0x00f8, 0x02b8], [0x02e0, 0x02e4], [0x1d00, 0x1d25], [0x1d2c, 0x1d5c], [0x1d62, 0x1d65], [0x1d6b, 0x1d77],
  [0x1d79, 0x1dbe], [0x1e00, 0x1eff], [0x2071, 0x2071], [0x207f, 0x207f], [0x2090, 0x209c], [0x212a, 0x212b],
  [0x2132, 0x2132], [0x214e, 0x214e], [0x2183, 0x2184], [0x2c60, 0x2c7f], [0xa722, 0xa787], [0xa78b, 0xa7dc],
  [0xa7f1, 0xa7ff], [0xab30, 0xab5a], [0xab5c, 0xab64], [0xab66, 0xab69], [0xfb00, 0xfb06], [0xff21, 0xff3a],
  [0xff41, 0xff5a], [0x10780, 0x10785], [0x10787, 0x107b0], [0x107b2, 0x107ba], [0x1df00, 0x1df1e],
  [0x1df25, 0x1df2a],
];

// נקודה אחרונה ואחריה סיומת עד סוף הטקסט. `$` בלי הדגל `m` הוא סוף הקלט בלבד.
const EXTENSION_RE = /\.([A-Za-z0-9]{1,10})$/;

function inRanges(ranges: ReadonlyArray<readonly [number, number]>, codePoint: number): boolean {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (codePoint < ranges[mid][0]) hi = mid - 1;
    else if (codePoint > ranges[mid][1]) lo = mid + 1;
    else return true;
  }
  return false;
}

/** האם יש בטקסט אות עברית. עובר לפי נקודות קוד, כמו המקור. */
export function hasHebrew(text: string | null | undefined): boolean {
  for (const ch of Array.from(text ?? "")) {
    if (inRanges(HEBREW_LETTERS, ch.codePointAt(0) ?? 0)) return true;
  }
  return false;
}

/** האם יש בטקסט אות לטינית — לפי אותה טבלה שמשמשת את `fileNameParts`, כדי שההחלטה תהיה זהה בכל דפדפן. */
export function hasLatin(text: string | null | undefined): boolean {
  for (const ch of Array.from(text ?? "")) {
    if (inRanges(LATIN_LETTERS, ch.codePointAt(0) ?? 0)) return true;
  }
  return false;
}

/**
 * כמה אותיות עבריות וכמה לטיניות יש בטקסט — לפי אותן טבלאות. משמש את ערכת הבדיקות של ה-AI (lib/evals) כדי לקבוע
 * באיזו שפה נכתבה תשובה, בלי טבלת טווחים שנייה שתתיישן בנפרד.
 */
export function countLetters(text: string | null | undefined): { hebrew: number; latin: number } {
  let hebrew = 0;
  let latin = 0;
  for (const ch of Array.from(text ?? "")) {
    const cp = ch.codePointAt(0) ?? 0;
    if (inRanges(HEBREW_LETTERS, cp)) hebrew++;
    else if (inRanges(LATIN_LETTERS, cp)) latin++;
  }
  return { hebrew, latin };
}

/** הכיוון של קוד בשורה: `rtl` לשם קובץ עם עברית, `auto` לכל קוד אחר. */
export function codeDir(text: string | null | undefined): "rtl" | "auto" {
  const s = text ?? "";
  if (/[/\\]/.test(s) || !EXTENSION_RE.test(s)) return "auto";
  return hasHebrew(s) ? "rtl" : "auto";
}

export type FileNameParts = { stem: string; extension: string };

/**
 * השם והסיומת של שם קובץ שהדפדפן היה מציג עם הסיומת באמצע, או `null`.
 * מפרקים רק כשיש בשם עברית, ובקטע שבין האות העברית האחרונה לנקודה יש אות לטינית ואין נקודה. נתיב לא מפורק.
 */
export function fileNameParts(name: string | null | undefined): FileNameParts | null {
  const s = name ?? "";
  if (/[/\\]/.test(s)) return null;
  const m = EXTENSION_RE.exec(s);
  if (!m) return null;
  const stem = s.slice(0, m.index);
  const chars = Array.from(stem);
  let lastHebrew = -1;
  for (let i = chars.length - 1; i >= 0; i--) {
    if (inRanges(HEBREW_LETTERS, chars[i].codePointAt(0) ?? 0)) {
      lastHebrew = i;
      break;
    }
  }
  if (lastHebrew < 0) return null;
  let hasLatin = false;
  for (let j = lastHebrew + 1; j < chars.length; j++) {
    if (chars[j] === ".") return null;
    if (inRanges(LATIN_LETTERS, chars[j].codePointAt(0) ?? 0)) hasLatin = true;
  }
  if (!hasLatin) return null;
  return { stem, extension: m[1] };
}

/**
 * הכיוון של שם קובץ בממשק (מחוץ ל-Markdown): `rtl` לשם עם עברית ו-`auto` לשם בלי.
 * בממשק אין צורך בבדיקת הסיומת של `codeDir`, כי מה שמוצג שם הוא תמיד שם קובץ (מדריך ה-RTL, סעיף 6).
 */
export function fileNameDir(name: string | null | undefined): "rtl" | "auto" {
  return hasHebrew(name) ? "rtl" : "auto";
}
