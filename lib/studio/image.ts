import { BUDGET_MESSAGES } from "../ai/budget-messages.ts";
import { charCount } from "../documents/limits.ts";

/**
 * בקשת יצירת תמונה — מקום אחד לנתיב (app/api/images) ולמי שבודק אותו: ה-runner של ערכת הבדיקות (scripts/eval-run.ts)
 * בונה מכאן את הבקשה שהנתיב היה שולח, ובודק אותה מול פרופיל הספק. כמו textRequest למודל הטקסט (lib/ai/model.ts):
 * כשמחליפים מודל תמונות, משנים כאן ולא בכל נתיב. עד דצמבר 2026 הנתיב בנה את הבקשה לבד.
 *
 * ההנחיה שנשלחת משלב 5 היא זו שמוח התמונות (Image Prompt Engineer, ‏lib/studio/image-prompt.ts) בונה מהתיאור של המשתמש.
 * עד שלב 5 זו הייתה התיאור ועוד שורה עם הסגנון בעברית (fallbackImagePrompt), וזו עדיין ההנחיה כשהמוח נכשל.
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

/** התוויות של היחסים, כמו שהמשתמש רואה אותן — מקור אחד לעמוד התמונות ולכרטיס האישור של generate_image */
export const IMAGE_RATIO_LABELS: Readonly<Record<ImageRatio, string>> = {
  square: "ריבוע 1:1",
  landscape: "רוחב 3:2",
  portrait: "גובה 2:3",
};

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
/** הכשלים של יצירת תמונה שיש להם הודעה משלהם למשתמש (lib/studio/image-service.ts, ‏createImageAsset) */
/**
 * image_quota — מכסת התמונות (5 ביום); budget — התקציב היומי של המשתמש לפי עלות (שלב 7); global_quota — התקרה של כל
 * המשתמשים יחד; provider_failed — הספק לא החזיר תמונה. בכל הארבעה עוד לא נשמר כלום, ולכן כרטיס הצעה משתחרר (app/api/proposals/[id])
 */
export type ImageFailureCode = "image_quota" | "budget" | "global_quota" | "provider_failed";

/**
 * ההודעה למשתמש לכל קוד כשל — אותה הודעה בסטודיו התמונות ובכרטיס של ה-Copilot. כאן ולא בשירות, כי גם הכרטיס בדפדפן מציג
 * אותה (components/chat/ProposalCard.tsx), גם אחרי טעינה מחדש של השיחה
 */
export const IMAGE_FAILURE_MESSAGES: Readonly<Record<ImageFailureCode, string>> = {
  image_quota: "מכסת התמונות היומית נוצלה או שקיימת יצירה פעילה. נסו שוב מאוחר יותר.",
  budget: BUDGET_MESSAGES.user,
  global_quota: BUDGET_MESSAGES.global,
  provider_failed: "שירות יצירת התמונות לא הצליח להשלים את הבקשה",
};

/**
 * מודל ברירת המחדל, כש-OPENAI_IMAGE_MODEL לא מוגדר. עד דצמבר 2026 זה היה gpt-image-1, ש-OpenAI השביתה ב-23.10.2026
 * (‏GET /v1/models/gpt-image-1 מחזיר shutdown_date ‏"2026-10-23", נבדק 9.12.2026). חייב להיות לו פרופיל ספק (למטה): בלי פרופיל
 * מוח התמונות לא רץ, וכל תמונה נוצרת מהתיאור המקורי (engineeredPrompt ב-lib/studio/image-service.ts) — וזה קרה בפרודקשן כשהמשתנה
 * הוחלף למודל בלי פרופיל. הבדיקה ב-tests/studio/image.test.ts מוודאת שלברירת המחדל יש פרופיל
 */
export const DEFAULT_IMAGE_MODEL = "gpt-image-2.6-sunburst";

export function imageModel(): string {
  return process.env.OPENAI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
}

/**
 * ההנחיה כשמוח התמונות לא החזיר הנחיה תקינה: התיאור של המשתמש ועוד שורה עם הסגנון בעברית — מה שנשלח למחולל עד שלב 5.
 */
export function fallbackImagePrompt(description: string, style: ImageStyle): string {
  return description + "\nסגנון: " + IMAGE_STYLES[style];
}

/** גוף הבקשה ל-images/generations, כמו שהנתיב שולח אותו. ההנחיה כבר כוללת את הסגנון: מהמוח, או מ-fallbackImagePrompt */
export function imageGenerationBody(input: { prompt: string; ratio: ImageRatio }) {
  return {
    model: imageModel(),
    prompt: input.prompt,
    size: IMAGE_SIZES[input.ratio],
    n: 1,
    quality: "medium",
  };
}

/**
 * הכתובת של images/generations, מתוך הכתובת שהלקוח של OpenAI עובד מולה (`ai.baseURL`). כך הקריאה למחולל והקריאה למוח
 * התמונות יוצאות לאותו שרת, ו-OPENAI_BASE_URL חל על שתיהן — עד שלב 5 הכתובת של המחולל הייתה קבועה בנתיב, ולכן בדיקות
 * ה-e2e לא יכלו להגיע אליו. החיבור לפי buildURL ב-openai 4.104.0 (core.js): ‏baseURL ואחריו הנתיב, בלי לוכסן כפול.
 * ברירת המחדל של baseURL ב-SDK (index.js): ‏OPENAI_BASE_URL, ואם אין — https://api.openai.com/v1.
 */
export function imageGenerationsUrl(baseURL: string): string {
  return baseURL + (baseURL.endsWith("/") ? "images/generations" : "/images/generations");
}

/**
 * מה שהספק מקבל, לכל מודל שנבדק מול מקור. הבדיקות של ערכת הבדיקות ("יחס ואורך שהספק תומך בהם" במפרט) נשענות על
 * הפרופיל של המודל שמוגדר. מודל בלי פרופיל כאן לא מקבל ערכים "סבירים": imageProviderProfile מחזירה null, והבדיקה
 * נכשלת עם הסבר — עד שמוסיפים לו פרופיל מדף המודל הרשמי או מקוד ה-SDK.
 *
 * gpt-image-2.6-sunburst — מתוך ה-API reference של POST /v1/images/generations
 * (developers.openai.com/api/docs/api-reference/images/create, נקרא 9.12.2026). ה-SDK המותקן (openai 4.104.0) קודם למודל, ולכן הוא
 * לא מקור כאן:
 * - prompt: "The maximum length is 32000 characters." — בתווים, כמו ב-gpt-image-1.
 * - size: "The standard sizes `1024x1024`, `1536x1024`, and `1024x1536` are supported by the GPT image models; `auto` is
 *   supported for models that allow automatic sizing". מידות חופשיות (WIDTHxHEIGHT) מפורטות שם רק ל-gpt-image-2 ול-2.5, לא
 *   ל-2.6 — ולכן לא נכנסות. quality ‏`medium` נתמך ("`high`, `medium` and `low` are supported for the GPT image models").
 * - negativePrompt: ‏false — אין שדה כזה בגוף הבקשה.
 * - נבדק מול ה-API (9.12.2026): הגוף של imageGenerationBody (גודל 1536x1024, ‏quality ‏medium) החזיר 200 עם data[0].b64_json.
 *
 * gpt-image-1 — הושבת (ראו DEFAULT_IMAGE_MODEL). הפרופיל נשאר, כי ריצות שמורות של ערכת הבדיקות נוצרו איתו, ובדיקה מחדש שלהן
 * (‏--recheck) קוראת את הפרופיל של המודל שבבקשה השמורה. מתוך ImageGenerateParams ב-node_modules/openai/resources/images.d.ts
 * (openai 4.104.0):
 * - prompt: "The maximum length is 32000 characters for `gpt-image-1`". המקור לא אומר איך נספרים התווים; כאן נספרות
 *   נקודות קוד (charCount), ובעברית אין הבדל בין השתיים.
 * - size: "Must be one of `1024x1024`, `1536x1024` (landscape), `1024x1536` (portrait), or `auto` (default value)
 *   for `gpt-image-1`".
 * - negativePrompt: ‏false — ב-ImageGenerateParams אין שדה להנחיה שלילית (השדות: prompt, ‏background, ‏model, ‏moderation,
 *   ‏n, ‏output_compression, ‏output_format, ‏quality, ‏response_format, ‏size, ‏style — "only supported for dall-e-3" — ו-user).
 *
 * מוח התמונות מקבל את הפרופיל כנתון (lib/studio/image-prompt.ts) ומשתמש רק במה שכתוב בו. שדה שאין לו מקור — למשל עד כמה
 * המודל טוב בכתיבת טקסט בתוך תמונה — לא נכנס לכאן.
 */
export type ImageProviderProfile = { sizes: readonly string[]; maxPromptChars: number; negativePrompt: boolean; source: string };

const IMAGE_PROVIDER_PROFILES: Record<string, ImageProviderProfile> = {
  "gpt-image-2.6-sunburst": {
    sizes: ["1024x1024", "1536x1024", "1024x1536", "auto"],
    maxPromptChars: 32_000,
    negativePrompt: false,
    source: "developers.openai.com/api/docs/api-reference/images/create (POST /images/generations), 9.12.2026",
  },
  "gpt-image-1": {
    sizes: ["1024x1024", "1536x1024", "1024x1536", "auto"],
    maxPromptChars: 32_000,
    negativePrompt: false,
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
