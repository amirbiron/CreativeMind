import { APIError } from "openai";

/**
 * מודל הטקסט — המקום היחיד שבו נקבע איך האתר קורא למודל: איזה מודל, ואילו פרמטרים נשלחים. כל נתיבי הטקסט עוברים
 * דרך כאן: מנוע השיחה (lib/ai/chat.ts — משלב 6 דרך responsesRequest), כלי ה-AI של עורך המסמכים, המצגות, לוחות
 * הסיפור, מוח התמונות וסוכני היצירה (textRequest).
 *
 * למה מרכזי: כשהמודל ב-Render הוחלף ל-gpt-6.2-sol, כל נתיב בנה את הבקשה לבד, וחלק מהם שלחו פרמטרים שהמודל
 * החדש לא מקבל. ככה החלפת מודל בעתיד היא שינוי במקום אחד, והבדיקה tests/ai/model.test.ts שומרת שאף נתיב לא
 * שולח את הפרמטרים האלה ישירות.
 *
 * מה לא נשלח, ולמה:
 * - temperature, ‏top_p, ‏logprobs, ‏top_logprobs: מדריך המעבר של OpenAI לדור הזה — "When migrating Chat Completions
 *   requests, omit `temperature`, `top_p`, `logprobs`, and `top_logprobs`." (https://developers.openai.com/api/docs/guides/latest-model)
 * - max_tokens: ב-openai 4.104 הוא מסומן deprecated ו"לא תואם למודלים של חשיבה"; במקומו max_completion_tokens,
 *   שכולל גם את טוקני החשיבה. מקור: node_modules/openai/resources/chat/completions/completions.d.ts.
 *
 * מה כן נשלח:
 * - reasoning_effort: "medium" — ההמלצה במדריך ("Start with `medium` for a new integration."), ובהחלטה שלנו: מתאים
 *   לרוב המצבים, וקבוע בקוד ולא במשתנה סביבה. הערכים שה-SDK מכיר: low, ‏medium, ‏high (ReasoningEffort ב-shared.d.ts).
 * - max_completion_tokens: אורך התשובה שהנתיב צריך, ועוד REASONING_ALLOWANCE_TOKENS (‏25,000) לחשיבה (ראו למטה).
 */

/**
 * ברירת המחדל כש-OPENAI_TEXT_MODEL לא מוגדר. הפרמטרים כאן מותאמים למודל חשיבה (reasoning_effort, בלי temperature),
 * ולכן גם ברירת המחדל היא המודל שהם נכתבו בשבילו, ולא gpt-4o-mini כמו קודם.
 */
export const DEFAULT_TEXT_MODEL = "gpt-6.2-sol";

/**
 * המקום שנשמר לחשיבה, בנוסף לאורך התשובה. החשיבה לא קבועה: המודל מחליט לפי מורכבות הבקשה. מדריך החשיבה של OpenAI:
 * "the models may generate anywhere from a few hundred to tens of thousands of reasoning tokens", ולהתחלה הוא ממליץ
 * "reserving at least 25,000 tokens for reasoning and outputs" (https://developers.openai.com/api/docs/guides/reasoning).
 * לכן 25,000, לפי ההמלצה הזו. התקרה היא הנקודה שבה התשובה נקטעת, ולא הצריכה הרגילה: תקרה בגובה הממוצע הייתה חותכת
 * כל בקשה שצריכה יותר מהרגיל. והיא לא עלות קבועה: משלמים רק על מה שנוצר בפועל (פלט, כולל חשיבה: ‏10$ למיליון טוקנים
 * ב-gpt-6.2-sol). כמה חשיבה נוצרה בפועל מופיע בתשובה ב-usage.completion_tokens_details.reasoning_tokens
 * (CompletionUsage ב-node_modules/openai/resources/completions.d.ts) — אחרי תקופה בפרודקשן אפשר למדוד ולהוריד.
 */
export const REASONING_ALLOWANCE_TOKENS = 25_000;

/** שם המודל: OPENAI_TEXT_MODEL מ-Render, או ברירת המחדל */
export function textModel(): string {
  return process.env.OPENAI_TEXT_MODEL || DEFAULT_TEXT_MODEL;
}

/**
 * הבסיס לכל קריאה ל-chat.completions. answerTokens הוא אורך התשובה שהנתיב צריך (הטקסט שהמשתמש רואה), והתקרה
 * שנשלחת היא התשובה ועוד המקום לחשיבה. אם בכל זאת נוצלה כולה, התשובה חוזרת ריקה או נקטעת (finish_reason
 * "length"), וכל נתיב צריך לטפל בזה.
 */
export function textRequest(answerTokens: number) {
  return {
    model: textModel(),
    reasoning_effort: "medium" as const,
    max_completion_tokens: answerTokens + REASONING_ALLOWANCE_TOKENS,
  };
}

/**
 * הבסיס לכל קריאה ל-responses.create — ה-API של העוזרים משלב 6. אותה מדיניות של textRequest, בשמות של ה-API הזה:
 * אותו מודל, חשיבה medium (‏reasoning.effort), ותקרה של התשובה ועוד המקום לחשיבה (‏max_output_tokens, שכולל גם את
 * טוקני החשיבה — ResponseCreateParamsBase ב-node_modules/openai/resources/responses/responses.d.ts, openai 4.104.0).
 *
 * למה API אחר לעוזרים: הם צריכים כלים (שלב 6), ו-gpt-6.2-sol לא מקבל כלים ב-chat.completions. נבדק מול המודל האמיתי
 * (9.12.2026): עם reasoning_effort — ‏400 "Function tools with reasoning_effort are not supported for gpt-6.2-sol in
 * /v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'none'"; ועם 'none' — ‏400
 * "Supported values are: 'low', 'medium', 'high', and 'xhigh'". ב-responses.create אותה בקשה עם כלים עובדת. הסטודיו
 * והעורך, שלא צריכים כלים, נשארים ב-chat.completions (textRequest).
 *
 * store: false — שהתשובות לא יישמרו אצל OpenAI לשליפה מאוחרת. ב-Responses ברירת המחדל היא לשמור ("Whether to store the
 * generated model response for later retrieval via API", ‏ResponseCreateParamsBase.store), וב-chat.completions לא שמרנו —
 * כך שבלי הדגל המעבר היה משנה את מדיניות השמירה בשקט. ההיסטוריה נשלחת בכל קריאה, כמו קודם, ולכן אין צורך בשמירה שם.
 */
export function responsesRequest(answerTokens: number) {
  return {
    model: textModel(),
    reasoning: { effort: "medium" as const },
    max_output_tokens: answerTokens + REASONING_ALLOWANCE_TOKENS,
    store: false,
  };
}

/**
 * שורת לוג אחת על השימוש בטוקנים של קריאה למודל. בלי תוכן ההודעות: רק הנתיב, המודל שענה, והמספרים.
 *
 * למה: בשלב 7 המכסה עוברת ממספר קריאות ליחידות עלות, וכדי לקבוע יחידה ותקציב צריך נתונים אמיתיים. וגם
 * REASONING_ALLOWANCE_TOKENS (למעלה) נקבע לפי המלצה ולא לפי מדידה: ‏reasoning_tokens כאן הוא מה שיראה אם אפשר
 * להוריד אותו. נרשם רק ללוג של השרת; שמירה במסד שייכת לשלב 7, כשיוחלט איך נראית יחידת העלות.
 *
 * השדות לפי CompletionUsage ב-openai 4.104 (node_modules/openai/resources/completions.d.ts): ‏`usage` עצמו אופציונלי
 * ב-ChatCompletion, וגם `completion_tokens_details` ו-`reasoning_tokens` שבתוכו. ‏`cached_tokens`
 * (‏`prompt_tokens_details.cached_tokens`) נרשם גם הוא: טוקני קלט מהמטמון מתומחרים אחרת, ולכן יחידת עלות צריכה אותם,
 * ובשלב 3 הוא יראה אם החלק הקבוע של הפרומפט באמת נשמר במטמון. שדה שחסר או שאינו מספר נרשם כ-null, ולא כ-0,
 * כדי שלא ייראה כמו מדידה.
 *
 * נקרא אחרי כל קריאה למודל שחזרה, גם כשהתשובה ריקה או לא תקינה — גם עליהן משלמים. הבדיקה tests/ai/model.test.ts
 * שומרת שכל קובץ שקורא למודל קורא גם לפונקציה הזו. לא זורקת: לוג לא יפיל נתיב.
 *
 * מקבלת גם תשובה של responses.create (העוזרים, משלב 6) — ונרשמת באותם שדות, כדי שהנתונים לשלב 7 יהיו באותה צורה מכל
 * הנתיבים (aiUsage).
 */
export function logAiUsage(route: string, completion: unknown) {
  console.info("[ai-usage]", JSON.stringify({ route, ...aiUsage(completion) }));
}

export type AiUsage = {
  model: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  reasoning_tokens: number | null;
  cached_tokens: number | null;
  /**
   * טוקני קלט שנכתבו למטמון (Responses API, משלב 6). הם מתומחרים אחרת — "cache writes cost 1.25× the standard, uncached
   * input-token rate" (מדריך ה-prompt caching של OpenAI) — ולכן יחידת עלות בשלב 7 צריכה אותם. ב-chat.completions אין שדה
   * כזה: null. השדה לא מופיע בטיפוסים של openai 4.104.0, אבל ה-API מחזיר אותו (נבדק מול המודל, 9.12.2026)
   */
  cache_write_tokens: number | null;
  finish_reason: string | null;
};

/**
 * השימוש בטוקנים של תשובה, כמו שהוא נרשם בשורת [ai-usage] — בלי הנתיב. מיוצא בשביל מי שצריך את המספרים ולא רק את
 * השורה בלוג: ה-runner של ערכת הבדיקות (scripts/eval-run.ts) שומר אותם בתוצאות של כל ריצה. מקום אחד לפענוח, כדי ששתי
 * הדרכים יקראו את usage באותה צורה.
 */
export function aiUsage(completion: unknown): AiUsage {
  const c = isRecord(completion) ? completion : {};
  if (c.object === "response") return responseUsage(c);
  const usage = isRecord(c.usage) ? c.usage : {};
  const completionDetails = isRecord(usage.completion_tokens_details) ? usage.completion_tokens_details : {};
  const promptDetails = isRecord(usage.prompt_tokens_details) ? usage.prompt_tokens_details : {};
  const choices = Array.isArray(c.choices) ? c.choices : [];
  const first = isRecord(choices[0]) ? choices[0] : {};
  return {
    model: typeof c.model === "string" ? c.model : null,
    prompt_tokens: count(usage.prompt_tokens),
    completion_tokens: count(usage.completion_tokens),
    reasoning_tokens: count(completionDetails.reasoning_tokens),
    cached_tokens: count(promptDetails.cached_tokens),
    cache_write_tokens: null,
    finish_reason: typeof first.finish_reason === "string" ? first.finish_reason : null,
  };
}

/**
 * השימוש של תשובה מ-responses.create, באותם שדות של chat.completions. לפי Response ו-ResponseUsage ב-openai 4.104.0
 * (node_modules/openai/resources/responses/responses.d.ts):
 * - input_tokens / output_tokens ← prompt_tokens / completion_tokens; ‏output_tokens_details.reasoning_tokens ו-
 *   input_tokens_details.cached_tokens — כמו ב-chat.completions.
 * - finish_reason: ב-Responses אין שדה כזה, ולכן הוא נגזר מהסטטוס, באותם ערכים: ‏completed ← "stop", או "tool_calls" כשיש
 *   בפלט קריאה לכלי; ‏incomplete ← הסיבה ב-incomplete_details ("max_output_tokens" ← "length", כמו ב-chat.completions);
 *   כל סטטוס אחר נרשם כמו שהוא (למשל "failed"). בלי סטטוס — null.
 */
function responseUsage(r: Record<string, unknown>): AiUsage {
  const usage = isRecord(r.usage) ? r.usage : {};
  const outputDetails = isRecord(usage.output_tokens_details) ? usage.output_tokens_details : {};
  const inputDetails = isRecord(usage.input_tokens_details) ? usage.input_tokens_details : {};
  return {
    model: typeof r.model === "string" ? r.model : null,
    prompt_tokens: count(usage.input_tokens),
    completion_tokens: count(usage.output_tokens),
    reasoning_tokens: count(outputDetails.reasoning_tokens),
    cached_tokens: count(inputDetails.cached_tokens),
    cache_write_tokens: count(inputDetails.cache_write_tokens),
    finish_reason: responseFinishReason(r),
  };
}

/** finish_reason במונחים של chat.completions, מסטטוס של תשובת Responses (ההסבר ב-responseUsage) */
export function responseFinishReason(r: Record<string, unknown>): string | null {
  if (r.status === "completed") {
    const output = Array.isArray(r.output) ? r.output : [];
    return output.some((item) => isRecord(item) && item.type === "function_call") ? "tool_calls" : "stop";
  }
  if (r.status === "incomplete") {
    const reason = isRecord(r.incomplete_details) ? r.incomplete_details.reason : undefined;
    return reason === "max_output_tokens" ? "length" : typeof reason === "string" ? reason : "incomplete";
  }
  return typeof r.status === "string" ? r.status : null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** מספר טוקנים: מספר שלם סופי ולא שלילי, אחרת null */
function count(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

/**
 * רושם תקלה של AI בלוג של השרת, בלי תוכן ההודעות. בלי זה כל כישלון נבלע בהודעה כללית למשתמש ולא נשאר ממנו כלום.
 * tag הוא הקידומת בלוג — למשל "chat" נרשם כ-[chat].
 */
export function logAiError(tag: string, where: string, err: unknown) {
  if (err instanceof APIError) {
    console.error(`[${tag}] ${where}: OpenAI ${err.status ?? "-"} ${err.code ?? ""} ${err.message}`);
  } else if (typeof err === "object" && err !== null && "message" in err) {
    const e = err as { message: unknown; code?: unknown };
    console.error(`[${tag}] ${where}:`, String(e.message), e.code ? `(${String(e.code)})` : "");
  } else {
    console.error(`[${tag}] ${where}:`, err);
  }
}
