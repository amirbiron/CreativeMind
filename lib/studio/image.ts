import { charCount } from "../documents/limits.ts";

/**
 * בקשת יצירת תמונה — מקום אחד לנתיב (app/api/images) ולמי שבודק אותו: ה-runner של ערכת הבדיקות (scripts/eval-run.ts)
 * בונה מכאן את הבקשה שהנתיב היה שולח, ובודק אותה מול פרופיל הספק. כמו textRequest למודל הטקסט (lib/ai/model.ts):
 * כשמחליפים מודל תמונות, משנים כאן ולא בכל נתיב. עד דצמבר 2026 הנתיב בנה את הבקשה לבד.
 *
 * ההנחיה שנשלחת היום היא התיאור של המשתמש, ועוד שורה עם הסגנון בעברית — בלי מודל טקסט באמצע. במפרט שכבת
 * האינטליגנציה V2 מוח התמונות (Image Prompt Engineer) יחליף את זה בשלב 5; עד אז זה ה-baseline.
 */

/** הסגנונות שהדף מציע (app/images/page.tsx), והמילה שנכנסת להנחיה */
export const IMAGE_STYLES = {
  natural: "טבעי",
  photo: "צילום מציאותי",
  illustration: "איור",
  minimal: "מינימליסטי",
  watercolor: "צבעי מים",
} as const;
export type ImageStyle = keyof typeof IMAGE_STYLES;

/** יחסי הגובה-רוחב שהדף מציע, והגודל שנשלח לספק */
export const IMAGE_SIZES = {
  square: "1024x1024",
  landscape: "1536x1024",
  portrait: "1024x1536",
} as const;
export type ImageRatio = keyof typeof IMAGE_SIZES;

/** הסגנון מתוך הבקשה; ערך שאינו אחד הסגנונות — natural (כמו קודם) */
export function imageStyle(value: unknown): ImageStyle {
  return typeof value === "string" && Object.hasOwn(IMAGE_STYLES, value) ? (value as ImageStyle) : "natural";
}

/**
 * היחס מתוך הבקשה; ערך שאינו אחד היחסים — square. הבדיקה היא Object.hasOwn על מחרוזת, ולא `IMAGE_SIZES[value] ||`:
 * עם "toString" הביטוי הקודם החזיר פונקציה, ‏JSON.stringify השמיט אותה, והבקשה יצאה בלי גודל בכלל.
 */
export function imageRatio(value: unknown): ImageRatio {
  return typeof value === "string" && Object.hasOwn(IMAGE_SIZES, value) ? (value as ImageRatio) : "square";
}

/** ברירת המחדל כש-OPENAI_IMAGE_MODEL לא מוגדר */
export const DEFAULT_IMAGE_MODEL = "gpt-image-1";

export function imageModel(): string {
  return process.env.OPENAI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
}

/** גוף הבקשה ל-images/generations, כמו שהנתיב שולח אותו */
export function imageGenerationBody(input: { prompt: string; style: ImageStyle; ratio: ImageRatio }) {
  return {
    model: imageModel(),
    prompt: input.prompt + "\nסגנון: " + IMAGE_STYLES[input.style],
    size: IMAGE_SIZES[input.ratio],
    n: 1,
    quality: "medium",
  };
}

/**
 * מה שהספק מקבל, לכל מודל שנבדק מול מקור. הבדיקות של ערכת הבדיקות ("יחס ואורך שהספק תומך בהם" במפרט) נשענות על
 * הפרופיל של המודל שמוגדר. מודל בלי פרופיל כאן לא מקבל ערכים "סבירים": imageProviderProfile מחזירה null, והבדיקה
 * נכשלת עם הסבר — עד שמוסיפים לו פרופיל מדף המודל הרשמי או מקוד ה-SDK. (למשל GPT-Image-2.6 Sunburst, שעליו דובר
 * בדצמבר 2026: אין לו עדיין מקור, ולכן אין לו פרופיל.)
 *
 * gpt-image-1 — מתוך ImageGenerateParams ב-node_modules/openai/resources/images.d.ts (openai 4.104.0):
 * - prompt: "The maximum length is 32000 characters for `gpt-image-1`". המקור לא אומר איך נספרים התווים; כאן נספרות
 *   נקודות קוד (charCount), ובעברית אין הבדל בין השתיים.
 * - size: "Must be one of `1024x1024`, `1536x1024` (landscape), `1024x1536` (portrait), or `auto` (default value)
 *   for `gpt-image-1`".
 */
export type ImageProviderProfile = { sizes: readonly string[]; maxPromptChars: number; source: string };

const IMAGE_PROVIDER_PROFILES: Record<string, ImageProviderProfile> = {
  "gpt-image-1": {
    sizes: ["1024x1024", "1536x1024", "1024x1536", "auto"],
    maxPromptChars: 32_000,
    source: "openai 4.104.0, resources/images.d.ts (ImageGenerateParams)",
  },
};

export function imageProviderProfile(model: string): ImageProviderProfile | null {
  return Object.hasOwn(IMAGE_PROVIDER_PROFILES, model) ? IMAGE_PROVIDER_PROFILES[model] : null;
}

/** אורך ההנחיה כפי שהפרופיל סופר אותו */
export function imagePromptChars(prompt: string): number {
  return charCount(prompt);
}
