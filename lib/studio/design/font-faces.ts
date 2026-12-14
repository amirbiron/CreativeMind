import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FontPlan } from "./export-page.ts";
import { DESIGN_FONTS } from "./fonts.ts";

/**
 * כללי @font-face למסמך השקופיות (Presentation Studio V2, שלב 3א) — **בשרת בלבד**. הקבצים נכנסים כ-data: URL של woff2, כי ה-iframe
 * במקור אטום ("null"): טעינה של גופן מהשרת שלנו הייתה דורשת CORS, וה-CSP של המסמך מתיר font-src data: בלבד. התת-קבוצות hebrew
 * ו-latin, עם ה-unicode-range שבקובץ ה-CSS של החבילה עצמה, כדי לא לנחש טווחים. מועבר מהניסוי (src/fonts.mjs, ‏fontFaceCss).
 *
 * כל המשקלים של המשפחה, ולא רק אלה שבשימוש: כותרות (h1–h6) מודגשות בברירת המחדל של הדפדפן, ומשקל חסר הופך ל"הדגשה מזויפת" שמשנה
 * את המדידה. נמדד: שתי משפחות עם כל המשקלים — כ-300KB, כ-400KB אחרי base64.
 *
 * **הנחה:** התהליך רץ מתיקיית הפרויקט, שבה node_modules — כך ב-Render (‏render.yaml: ‏npm run start) וכך בבדיקות. גופן שהקובץ שלו חסר
 * הוא שגיאת תצורה וזורק (הנתיב מחזיר 500), ולא נטען בשקט בלי הגופן.
 */

const FONTSOURCE = join(process.cwd(), "node_modules", "@fontsource");

type Face = { family: string; weight: number; file: string; unicodeRange: string };

// המטמון לכל משפחה: ה-CSS נבנה במשתנה מקומי ונכנס למפה רק כשהוא שלם (K15) — חריגה באמצע לא משאירה ערך חלקי
const cache = new Map<string, string>();

function facesFor(dir: string, weight: number): Face[] {
  const cssPath = join(FONTSOURCE, dir, `${weight}.css`);
  const css = readFileSync(cssPath, "utf8");
  const faces: Face[] = [];
  for (const b of css.split("@font-face").slice(1)) {
    const file = b.match(/url\(\.\/files\/([^)]+?-(hebrew|latin)-\d+-normal\.woff2)\)/);
    if (!file) continue; // latin-ext, ‏math, ‏symbols — לא נטענים
    const range = b.match(/unicode-range:\s*([^;]+);/);
    const fam = b.match(/font-family:\s*'([^']+)'/);
    if (!range || !fam) throw new Error(`${cssPath}: @font-face without unicode-range or font-family`);
    faces.push({ family: fam[1], weight, file: file[1], unicodeRange: range[1].trim() });
  }
  if (!faces.some((f) => f.file.includes("-hebrew-")) || !faces.some((f) => f.file.includes("-latin-"))) {
    throw new Error(`${cssPath}: missing the hebrew or latin subset`);
  }
  return faces;
}

function familyCss(family: string): string {
  const cached = cache.get(family);
  if (cached !== undefined) return cached;
  const font = DESIGN_FONTS.find((f) => f.family === family);
  if (!font) throw new Error(`font outside the list: ${family}`);
  const out: string[] = [];
  for (const w of font.weights) {
    for (const face of facesFor(font.dir, w)) {
      const data = readFileSync(join(FONTSOURCE, font.dir, "files", face.file)).toString("base64");
      // המשפחה מהרשימה הסגורה, וה-unicode-range מהחבילה: אין כאן קלט של משתמש או של המודל
      out.push(`@font-face{font-family:'${face.family}';font-style:normal;font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${data}) format('woff2');unicode-range:${face.unicodeRange};}`);
    }
  }
  const css = out.join("\n");
  cache.set(family, css);
  return css;
}

/** ה-CSS של המשפחות (מהרשימה הסגורה, fonts.ts). משפחה שאינה ברשימה — זריקה */
export function fontFaceCss(families: readonly string[]): string {
  return families.map(familyCss).join("\n");
}

/** הנתיב שבו האפליקציה מגישה את קובצי ה-WOFF (app/presentation-fonts/[dir]/[file]/route.ts) */
export const FONT_ROUTE = "/presentation-fonts";

/**
 * הקבצים להטמעה בייצוא (שלב 4א, export-page.ts): לכל משפחה ולכל משקל — הקישורים לקובצי ה-WOFF של התת-קבוצה העברית והלטינית, אותם
 * קבצים שה-woff2 של התצוגה, בפורמט שהספרייה מפענחת בלי WASM. origin — המקור של האפליקציה, שכבר נבדק (appOrigin ב-assemble.ts).
 * קובץ חסר הוא שגיאת תצורה וזורק, כמו ב-fontFaceCss — ולא מצגת שיוצאת בלי הגופן בשקט
 */
export function exportFontPlan(families: readonly string[], origin: string): FontPlan {
  const plan: FontPlan = {};
  for (const family of families) {
    const font = DESIGN_FONTS.find((f) => f.family === family);
    if (!font) throw new Error(`font outside the list: ${family}`);
    const byWeight: Record<string, string[]> = {};
    for (const w of font.weights) {
      byWeight[String(w)] = facesFor(font.dir, w).map((face) => {
        const file = face.file.replace(/\.woff2$/, ".woff");
        if (!existsSync(join(FONTSOURCE, font.dir, "files", file))) throw new Error(`missing font file: ${font.dir}/${file}`);
        return `${origin}${FONT_ROUTE}/${font.dir}/${file}`;
      });
    }
    plan[family] = byWeight;
  }
  return plan;
}

/**
 * הקובץ שהנתיב מגיש (GET ‏/presentation-fonts/{dir}/{file}), או null — 404. רק משפחה מהרשימה, ורק קובץ WOFF של אחד המשקלים שלה ושל
 * התת-קבוצה העברית או הלטינית. הנתיב לדיסק נבנה מהחלקים שנבדקו ולא מהקלט (K16), כך ש-"../" או שם אחר לא מגיעים לשום קובץ
 */
export function fontFile(dir: unknown, file: unknown): string | null {
  if (typeof dir !== "string" || typeof file !== "string") return null;
  const font = DESIGN_FONTS.find((f) => f.dir === dir);
  const m = /^([a-z0-9-]+)-(hebrew|latin)-(\d{3})-normal\.woff$/.exec(file);
  if (!font || !m || m[1] !== font.dir || !font.weights.includes(Number(m[3]))) return null;
  const path = join(FONTSOURCE, font.dir, "files", `${font.dir}-${m[2]}-${m[3]}-normal.woff`);
  return existsSync(path) ? path : null;
}
