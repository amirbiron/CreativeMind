import { createHash } from "node:crypto";
import { canonicalJson } from "../provenance/manifest.ts";
import type { OutlineSlide } from "./deck-outline.ts";

/**
 * טביעת האצבע של התוכן של שקופית (Presentation Studio V2): sha256 של ה-JSON הקנוני של הכותרת, הבלוקים (כולל המזהים שבהם) והערות
 * המרצה. העיצוב של שקופית נשמר עם טביעת האצבע של התוכן שהוא נבנה עליו (העמודה design), וכך יודעים מתי העיצוב כבר לא תואם לתוכן
 * — עריכת תוכן מעצבת מחדש את השקופית — ומתי תיקון של העיצוב שמר על התוכן (החלטה 2: "התוכן נשמר").
 *
 * **ההנחיה החזותית (visual_brief) ומזהה השקופית לא נכללים**, כמו בניסוי (src/content.mjs, ‏slideContentHash): ההנחיה היא הוראה למעצב
 * ולא תוכן שמוצג, והמזהה הוא זהות ולא תוכן. JSON קנוני — מפתחות ממוינים — כדי שאותו תוכן ייתן אותו hash בלי קשר לסדר שבו האובייקט
 * נבנה (canonicalJson, ‏lib/provenance/manifest.ts). בשרת בלבד: node:crypto
 */
export function slideContentHash(slide: Pick<OutlineSlide, "title" | "blocks" | "notes">): string {
  return createHash("sha256").update(canonicalJson({ title: slide.title, blocks: slide.blocks, notes: slide.notes })).digest("hex");
}
