import { readFile } from "node:fs/promises";
import { fontFile } from "@/lib/studio/design/font-faces";

/**
 * קובצי הגופנים לייצוא ל-PowerPoint (Presentation Studio V2, שלב 4א): ה-WOFF של חבילות @fontsource שבתלויות, שהספרייה dom-to-pptx
 * מורידה מתוך מסמך הייצוא ומטמיעה בקובץ (export-page.ts). ציבורי ובלי עוגיות: הבקשה יוצאת מ-iframe במקור אטום ("null"), והקבצים
 * עצמם ציבוריים (רישיון OFL). Access-Control-Allow-Origin: * — הבקשה ממקור אטום היא בקשת CORS. רק קבצים מהרשימה הסגורה (fontFile)
 */
type Ctx = { params: Promise<{ dir: string; file: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { dir, file } = await params;
  const path = fontFile(dir, file);
  if (!path) return new Response("not found", { status: 404 });
  const body = await readFile(path);
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": "font/woff",
      "access-control-allow-origin": "*",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
