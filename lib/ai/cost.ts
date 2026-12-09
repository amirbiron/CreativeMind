import type { AiUsage } from "./model.ts";

/**
 * העלות של קריאה למודל, לפי המחירון ושימוש הטוקנים בפועל (המפרט V2, "עלות ומכסות": "המכסה עוברת ממספר קריאות ליחידות עלות,
 * לפי המחירון ושימוש הטוקנים בפועל"). קוד טהור, בלי מסד ובלי רשת: התקציב (lib/ai/budget.ts) שומר בצד הערכה לפני הקריאה,
 * וסוגר אותה לפי מה שמחושב כאן אחריה.
 *
 * היחידה: מיליונית דולר (micro-USD), מספר שלם. כך התקציב נספר בשלמים במסד ולא בשברים: ‏$1 = ‏1,000,000.
 *
 * המחירון מתוארך, ומקורו הדף הרשמי של OpenAI (developers.openai.com/api/docs/pricing, נקרא 9.12.2026), במחירים של השכבה
 * הרגילה (לא Batch ולא Priority), בדולר למיליון טוקנים. אומדן ולא חשבונית: "אל תציג אומדן כמחיר חיוב ודאי" (מפרט התשתית,
 * סעיף 11). מחיר שמשתנה — משנים כאן, ומעדכנים את התאריך.
 */

export const PRICE_LIST_DATE = "2026-12-09";
export const PRICE_LIST_SOURCE = "https://developers.openai.com/api/docs/pricing";

/**
 * מודל טקסט. כתיבה למטמון ("30m write") — ברירת המחדל של משך השמירה היא 30 דקות ("Supported values are `30m` (the default)
 * and `12h`", ‏prompt_cache_options.ttl ב-API reference של responses/create), ואנחנו לא שולחים ttl. מעל 272K טוקני קלט כל
 * הבקשה מתומחרת לפי השורה של הקשר ארוך.
 */
type TextPrice = { input: number; cached: number; cacheWrite: number; output: number };
type TextModelPrice = TextPrice & { longContextAbove: number; long: TextPrice };

/** מודל תמונות: קלט טקסט (ההנחיה), קלט תמונה, ופלט תמונה */
type ImageModelPrice = { textInput: number; textCached: number; imageInput: number; imageOutput: number };

export const TEXT_PRICES: Readonly<Record<string, TextModelPrice>> = {
  "gpt-6.2-sol": {
    input: 2.0, cached: 0.1, cacheWrite: 2.5, output: 10.0,
    longContextAbove: 272_000,
    long: { input: 4.0, cached: 0.2, cacheWrite: 5.0, output: 15.0 },
  },
};

export const IMAGE_PRICES: Readonly<Record<string, ImageModelPrice>> = {
  "gpt-image-2.6-sunburst": { textInput: 5.0, textCached: 1.25, imageInput: 8.0, imageOutput: 30.0 },
};

/** טוקנים × מחיר למיליון ← מיליוניות דולר. ‏מחיר למיליון טוקנים = מיליוניות דולר לטוקן, ולכן זו מכפלה פשוטה */
const micros = (tokens: number, pricePerMillion: number) => tokens * pricePerMillion;

/**
 * המחיר לפי השם המדויק של המודל שענה. ה-API מחזיר את השם בלי תאריך ("gpt-6.2-sol" בכל הקריאות שנשמרו בריצות של ערכת
 * הבדיקות, 9.12.2026). שם אחר — בלי מחיר: העלות לא ידועה, ההערכה נשארת, וזה נרשם בלוג (settleBudget), במקום לנחש מחיר
 */
function priceFor<T>(table: Readonly<Record<string, T>>, model: string | null): T | null {
  return model && Object.hasOwn(table, model) ? table[model] : null;
}

/**
 * העלות של קריאה למודל טקסט, במיליוניות דולר (מעוגלת למעלה), או null כשאי אפשר לחשב: מודל שאין לו מחיר, או שימוש חסר.
 * null הוא לא אפס — התקציב משאיר אז את ההערכה שנשמרה בצד (נכשל סגור, ולא "חינם").
 *
 * הפירוק של הקלט: טוקני מטמון (cached_tokens) וטוקנים שנכתבו למטמון (cache_write_tokens) הם חלק מטוקני הקלט, לא תוספת להם.
 * נמדד על 65 קריאות אמיתיות ב-Responses API (evals/runs/2026-12-09-stage6-*): בכולן מטמון + כתיבה ≤ קלט, למשל קלט 2,963
 * שמתוכם כתיבה 2,960. ולכן קלט רגיל = קלט − מטמון − כתיבה. ב-chat.completions אין דיווח על כתיבה (null), וכל מה שלא
 * מהמטמון נספר כקלט רגיל — מעט פחות מהעלות האמיתית כשנכתב מטמון.
 *
 * טוקני חשיבה הם חלק מטוקני הפלט (completion_tokens / output_tokens כוללים אותם), ומתומחרים כפלט.
 */
export function textCostMicros(usage: AiUsage): number | null {
  const price = priceFor(TEXT_PRICES, usage.model);
  if (!price || usage.prompt_tokens === null || usage.completion_tokens === null) return null;
  const cached = usage.cached_tokens ?? 0;
  const written = usage.cache_write_tokens ?? 0;
  const plain = usage.prompt_tokens - cached - written;
  // שימוש שלא מסתדר (מטמון וכתיבה יותר מהקלט) — לא מנחשים פירוק
  if (plain < 0) return null;
  const p = usage.prompt_tokens > price.longContextAbove ? price.long : price;
  return Math.ceil(micros(plain, p.input) + micros(cached, p.cached) + micros(written, p.cacheWrite) + micros(usage.completion_tokens, p.output));
}

/**
 * השימוש של תשובה מ-images/generations. לפי ה-API reference של images/create ("usage" עם input_tokens_details ו-
 * output_tokens_details, שכל אחד מפרט text_tokens ו-image_tokens); נבדק מול המודל (9.12.2026):
 * ‏{"input_tokens":19,"input_tokens_details":{"image_tokens":0,"text_tokens":19},"output_tokens":1132,
 * "output_tokens_details":{"image_tokens":1132,"text_tokens":0}}.
 */
export type ImageUsage = { model: string | null; textInput: number; imageInput: number; output: number };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

const tokens = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/** השימוש מתוך התשובה של המחולל, או null כשהוא חסר או לא בצורה הצפויה (U3) */
export function imageUsage(model: string, response: unknown): ImageUsage | null {
  const usage = isRecord(response) && isRecord(response.usage) ? response.usage : null;
  if (!usage) return null;
  const input = tokens(usage.input_tokens);
  const output = tokens(usage.output_tokens);
  if (input === null || output === null) return null;
  const details = isRecord(usage.input_tokens_details) ? usage.input_tokens_details : {};
  const imageInput = tokens(details.image_tokens) ?? 0;
  const textInput = tokens(details.text_tokens) ?? input - imageInput;
  if (textInput < 0) return null;
  return { model: isRecord(response) && typeof response.model === "string" ? response.model : model, textInput, imageInput, output };
}

/**
 * העלות של תמונה, במיליוניות דולר (מעוגלת למעלה), או null כשאין מחיר למודל. כל טוקני הפלט מתומחרים כפלט תמונה: זה מה
 * שהמחולל מחזיר (בבדיקה — 0 טוקני טקסט בפלט), ובדף המחירים אין מחיר נפרד לפלט טקסט של מודל תמונות
 */
export function imageCostMicros(usage: ImageUsage): number | null {
  const price = priceFor(IMAGE_PRICES, usage.model);
  if (!price) return null;
  return Math.ceil(micros(usage.textInput, price.textInput) + micros(usage.imageInput, price.imageInput) + micros(usage.output, price.imageOutput));
}

/** סכום של עלויות; אם אחת מהן לא ידועה — הסכום לא ידוע (null), ולא סכום חלקי שנראה כמו מדידה */
export function sumCosts(costs: readonly (number | null)[]): number | null {
  let total = 0;
  for (const c of costs) {
    if (c === null) return null;
    total += c;
  }
  return total;
}
