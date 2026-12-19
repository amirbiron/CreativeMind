/**
 * רשימת הגופנים הסגורה (בריף 2.5). כל גופן נבדק ב-scripts/verify_fonts.py: רישיון OFL בקובץ LICENSE, וכל 27 האותיות
 * העבריות וגם ספרות ולטינית בכל משקל שמוגש. התוצאה ב-fonts/verification.json, ורק גופן שעבר נכנס לכאן.
 *
 * הקבצים מגיעים מחבילות @fontsource שב-node_modules של הניסוי (מקומי, מהדיסק). לכל משקל נטענות שתי תת-קבוצות:
 * hebrew ו-latin, עם ה-unicode-range שמוגדר בקובץ ה-CSS של החבילה עצמה, כדי לא לנחש טווחים.
 *
 * "אופי במילה אחת" (character_he) — התיאור שלי לכל גופן, לא נתון מהחבילה. זו הנחה שכתובה כאן במפורש: הוא נכנס להקשר
 * של ה-Art Director כעזר בחירה, ולא כאמת.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FS_DIR = path.join(ROOT, "node_modules", "@fontsource");
const VERIFY = JSON.parse(fs.readFileSync(path.join(ROOT, "fonts", "verification.json"), "utf8"));

const CHARACTER_HE = {
  Heebo: "נקי",
  Rubik: "רך",
  Assistant: "שימושי",
  "Frank Ruhl Libre": "ספרותי",
  "Secular One": "חזק",
  "Suez One": "דרמטי",
  Karantina: "דחוס",
  Bellefair: "אלגנטי",
  "IBM Plex Sans Hebrew": "טכני",
  "Noto Sans Hebrew": "ניטרלי",
  "Noto Serif Hebrew": "רשמי",
  "David Libre": "מסורתי",
  "Miriam Libre": "גאומטרי",
  Alef: "פשוט",
  "Amatic SC": "כתב-יד",
  "Varela Round": "עגול",
};

/** הגופנים שעברו את האימות: שם המשפחה, תיקיית החבילה, המשקלים שמוגשים, והאופי */
export const FONTS = Object.entries(VERIFY)
  .filter(([, v]) => v.included)
  .map(([dir, v]) => ({ family: v.family, dir, weights: v.served_weights, character_he: CHARACTER_HE[v.family] ?? "" }));

export const FONT_FAMILIES = new Set(FONTS.map((f) => f.family));

/** הרשימה כפי שהיא נכנסת להקשר של ה-Art Director */
export function fontListForModel() {
  return FONTS.map((f) => ({ family: f.family, character_he: f.character_he, weights: f.weights }));
}

/**
 * כללי @font-face למשפחה ומשקל: מתוך קובץ ה-CSS של fontsource למשקל הזה, רק התת-קבוצות hebrew ו-latin. מחזיר
 * [{ family, weight, file, unicodeRange }]. אם הקובץ או התת-קבוצה חסרים — זורק, כי גופן בלי קבצים הוא שגיאת תצורה.
 */
function facesFor(fontDir, weight) {
  const cssPath = path.join(FS_DIR, fontDir, `${weight}.css`);
  const css = fs.readFileSync(cssPath, "utf8");
  const blocks = css.split("@font-face").slice(1);
  const faces = [];
  for (const b of blocks) {
    const file = b.match(/url\(\.\/files\/([^)]+?-(hebrew|latin)-\d+-normal\.woff2)\)/);
    if (!file) continue; // latin-ext, math, symbols — לא נטענים
    const range = b.match(/unicode-range:\s*([^;]+);/);
    const fam = b.match(/font-family:\s*'([^']+)'/);
    if (!range || !fam) throw new Error(`${cssPath}: @font-face בלי unicode-range או font-family`);
    faces.push({ family: fam[1], weight, file: file[1], subset: file[2], unicodeRange: range[1].trim() });
  }
  if (!faces.some((f) => f.subset === "hebrew") || !faces.some((f) => f.subset === "latin")) {
    throw new Error(`${cssPath}: חסרה תת-קבוצה hebrew או latin`);
  }
  return faces;
}

/** הקובץ על הדיסק, לפי שם הקובץ שבכלל ה-@font-face */
export function fontFilePath(file) {
  const dir = FONTS.find((f) => file.startsWith(f.dir + "-"))?.dir;
  if (!dir) throw new Error(`קובץ גופן לא מוכר: ${file}`);
  const p = path.join(FS_DIR, dir, "files", file);
  if (!fs.existsSync(p)) throw new Error(`קובץ גופן חסר: ${p}`);
  return p;
}

/** קובץ ה-TTF שהומר מאותו woff2 (scripts/fonts_to_ttf.py), לעמוד הייצוא */
export function ttfFilePath(file) {
  if (!/^[a-z0-9-]+-(hebrew|latin)-\d+-normal\.ttf$/.test(file)) throw new Error(`שם קובץ TTF לא תקין: ${file}`);
  fontFilePath(file.replace(/\.ttf$/, ".woff2")); // שייך לגופן מהרשימה
  const p = path.join(ROOT, "fonts", "ttf", file);
  if (!fs.existsSync(p)) throw new Error(`חסר ${p} — להריץ scripts/fonts_to_ttf.py`);
  return p;
}

/**
 * CSS של @font-face למשפחות שהמצגת משתמשת בהן.
 * mode "data" — הקבצים כ-data: URL של woff2 (לתצוגה ולמדידה, שבהן ה-CSP מתיר font-src data: בלבד).
 * mode "http" — https://assets.local/fonts/<file>.ttf, שה-route של Playwright מגיש מהדיסק (לייצוא בלבד: dom-to-pptx מדלגת על
 * data: URL בזיהוי הגופנים — extractFontUrl, ‏"Skip data URIs for now" — ו-TTF כדי לא להפעיל את מפענח ה-woff2 שלה, ראו pptx.mjs).
 * weights — אופציונלי: { family: [משקלים] } כדי להצהיר רק על המשקלים שבשימוש. ברירת המחדל: כל המשקלים שמוגשים.
 */
export function fontFaceCss(families, mode, weights = null) {
  const out = [];
  for (const family of families) {
    const font = FONTS.find((f) => f.family === family);
    if (!font) throw new Error(`גופן מחוץ לרשימה: ${family}`);
    const ws = weights?.[family]?.length ? font.weights.filter((w) => weights[family].includes(w)) : font.weights;
    for (const w of ws.length ? ws : font.weights) {
      for (const face of facesFor(font.dir, w)) {
        const src =
          mode === "data"
            ? `url(data:font/woff2;base64,${fs.readFileSync(fontFilePath(face.file)).toString("base64")}) format('woff2')`
            : `url(https://assets.local/fonts/${face.file.replace(/\.woff2$/, ".ttf")}) format('truetype')`;
        out.push(
          `@font-face{font-family:'${face.family}';font-style:normal;font-weight:${w};font-display:block;` +
            `src:${src};unicode-range:${face.unicodeRange};}`,
        );
      }
    }
  }
  return out.join("\n");
}
