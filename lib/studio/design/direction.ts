import { createHash } from "node:crypto";
import { canonicalJson } from "../../provenance/manifest.ts";
import { FONT_FAMILIES } from "./fonts.ts";
import { sanitizeTokens } from "./sanitize.ts";
import type { Direction } from "./types.ts";

/**
 * הכיוון האמנותי שה-Art Director מחזיר (Presentation Studio V2, שלב 2ב; הסכמה ב-"## Output" של הכרטיס, art-director-prompt.ts) — הבדיקה
 * שלו לפני שהוא נשמר או נשלח ל-Slide Designer. **בשרת בלבד** (sanitize.ts צריך jsdom).
 *
 * הבדיקה קפדנית רק במה שהקוד נשען עליו: הטוקנים (עוברים את sanitizeTokens — הם נכנסים כ-CSS), הפלטה (צבעים בפורמט hex, בשביל
 * בדיקות הניגודיות של שלב 3), שני הגופנים (מהרשימה הסגורה), והשם והקונספט (מה שהמשתמש רואה). שאר השדות — הנימוק, החלופות, המוטיב,
 * טווח הקומפוזיציות — הם הנחיה למעצב, ונשמרים כמו שהם, תחת תקרת אורך לכל הכיוון.
 */

export type { Direction } from "./types.ts";

/** תקרת האורך של הכיוון כולו, כ-JSON. התשובה הארוכה ביותר של ה-Art Director בניסוי: 2,087 טוקנים (בית הקפה); בערך פי 4 */
export const MAX_DIRECTION_CHARS = 30_000;

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const REQUIRED_COLORS = ["background", "text", "text_muted", "accent"] as const;
const OPTIONAL_COLORS = ["surface", "secondary"] as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max;

/**
 * בודקת כיוון אמנותי (מהמודל, או מהדפדפן כשהוא שולח אותו בחזרה לשלב העיצוב ובשמירה). מחזירה את הכיוון עם הטוקנים אחרי ניקוי, או
 * את הבעיות. warnings — טוקנים שנדחו בניקוי (הכיוון עדיין שמיש בלעדיהם)
 */
export function validateDirection(raw: unknown): { ok: true; direction: Direction; warnings: string[] } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  if (!isRecord(raw)) return { ok: false, problems: ["direction: expected an object"] };
  let size: number;
  try { size = JSON.stringify(raw).length; } catch { return { ok: false, problems: ["direction: not serializable"] }; }
  if (size > MAX_DIRECTION_CHARS) problems.push(`direction: ${size} characters, at most ${MAX_DIRECTION_CHARS}`);
  if (!text(raw.name_he, 200)) problems.push("name_he: expected a short text");
  if (!text(raw.concept_he, 1000)) problems.push("concept_he: expected a text");
  const palette = isRecord(raw.palette) ? raw.palette : null;
  if (!palette) problems.push("palette: expected an object");
  else {
    for (const k of REQUIRED_COLORS) if (typeof palette[k] !== "string" || !HEX.test(palette[k] as string)) problems.push(`palette.${k}: expected a hex color`);
    for (const k of OPTIONAL_COLORS) if (palette[k] !== undefined && (typeof palette[k] !== "string" || !HEX.test(palette[k] as string))) problems.push(`palette.${k}: expected a hex color`);
  }
  const type = isRecord(raw.type) ? raw.type : null;
  if (!type) problems.push("type: expected an object");
  else {
    for (const k of ["display_font", "text_font"] as const) {
      // טיפוס לפני חברות (U3): ערך שאינו מחרוזת לא נבדק מול הרשימה
      if (typeof type[k] !== "string" || !FONT_FAMILIES.has(type[k] as string)) problems.push(`type.${k}: expected a font from the allowed list`);
    }
  }
  const tokens = sanitizeTokens(raw.tokens);
  if (!Object.keys(tokens.tokens).length) problems.push("tokens: expected at least one valid token");
  if (problems.length) return { ok: false, problems };
  const warnings = tokens.violations.length ? [`ה-Art Director כתב ${tokens.violations.length} טוקנים שלא עברו את הבדיקה, והם הוסרו.`] : [];
  return { ok: true, direction: { ...(raw as Direction), tokens: tokens.tokens }, warnings };
}

/**
 * יחס הניגודיות בין שני צבעי hex (‏#rgb או ‎#rrggbb), לפי ההגדרה של WCAG 2.2: הבהירות היחסית של כל צבע, ו-(L1 + 0.05) / (L2 + 0.05).
 * מקור: https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio ו-#dfn-relative-luminance (סף הליניאריזציה 0.04045). מועבר מהניסוי
 * (src/directions.mjs, ‏contrast). ערך שאינו hex — null, ולא מספר שנראה תקין
 */
export function contrastRatio(a: unknown, b: unknown): number | null {
  const x = luminance(a);
  const y = luminance(b);
  return x === null || y === null ? null : (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function luminance(hex: unknown): number | null {
  if (typeof hex !== "string" || !HEX.test(hex)) return null;
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join("") : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** טביעת האצבע של הכיוון (sha256 של ה-JSON הקנוני): נשמרת עם העיצוב, כדי שיהיה אפשר להוציא את הכיוון לתוצר נפרד (Connected Architecture, תרחיש 10) */
export function directionHash(direction: Direction): string {
  return createHash("sha256").update(canonicalJson(direction)).digest("hex");
}
