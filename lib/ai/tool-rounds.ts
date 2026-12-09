import type OpenAI from "openai";

/**
 * הסבבים של תור עם כלים (שלב 6) — מקום אחד למנוע השיחה (lib/ai/chat.ts, בזרם) ול-runner של ערכת הבדיקות
 * (scripts/eval-run.ts, בלי זרם), כדי שהבדיקות ימדדו בדיוק את מה שהנתיבים עושים: אותה תקרת סבבים, אותו tool_choice בסבב
 * האחרון, אותו קלט שחוזר למודל ואותו מפריד בין הטקסט של סבב לסבב.
 *
 * כל סבב: קריאה למודל (call — מי שקורא מחליט איך: זרם או לא, ומה עושים עם הטקסט בדרך). אם המודל קרא לכלים, וזה לא הסבב
 * האחרון — כל קריאה עוברת ל-handle, שמחזיר את התוצאה למודל (בפרודקשן: שער הכלים, lib/ai/tools/gateway.ts; ב-runner:
 * אותה בדיקה, בלי מסד), והקלט של הסבב הבא הוא הקלט הקודם + מה שהמודל עשה + התוצאות. בלי קריאות — התור נגמר.
 */

/**
 * כמה סבבים מותרים בתור אחד, כולל הסבב שבו המודל עונה. **הנחה שלי:** 3 — מספיק ל-Playbook ואחריו הצעה, או לשתי הצעות
 * ואז תשובה; תקרה נמוכה שומרת על הזמן ועל העלות של תור (כל סבב הוא קריאה נוספת למודל). בסבב השלישי tool_choice הוא "none"
 * (toolChoiceFor), כך שתור לא נגמר בקריאה לכלי בלי תשובה.
 */
export const MAX_TOOL_ROUNDS = 3;

/** מפריד בין טקסט של סבב אחד לטקסט של הסבב הבא — אותו מפריד בזרם, בשמירה וב-runner, כדי שמה שנשמר הוא מה שהוצג */
export const ROUND_SEPARATOR = "\n\n";

/** בסבב האחרון המודל חייב לענות בטקסט: tool_choice "none" (ToolChoiceOptions ב-openai 4.104.0, resources/responses) */
export function toolChoiceFor(round: number): { tool_choice: "none" } | Record<string, never> {
  return round >= MAX_TOOL_ROUNDS ? { tool_choice: "none" } : {};
}

export type FunctionCall = { call_id: string; name: string; arguments: string };

/** מה שסבב החזיר: הטקסט שהמודל כתב בו, והתשובה הסופית (Response, עם output ו-usage). null — הזרם נקטע לפני הסוף */
export type RoundResult = { text: string; response: Record<string, unknown> | null; finishReason: string | null; model: string | null };

function outputItems(response: Record<string, unknown> | null): Record<string, unknown>[] {
  const output = response && Array.isArray(response.output) ? response.output : [];
  return output.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
}

const isCall = (i: Record<string, unknown>) =>
  i.type === "function_call" && typeof i.call_id === "string" && typeof i.name === "string" && typeof i.arguments === "string";

/** הקריאות לכלים מתוך התשובה הסופית של סבב (Response.output, פריטים מסוג function_call) */
export function functionCalls(response: Record<string, unknown> | null): FunctionCall[] {
  return outputItems(response).filter(isCall).map((i) => ({ call_id: String(i.call_id), name: String(i.name), arguments: String(i.arguments) }));
}

/**
 * מה שחוזר למודל מהסבב הקודם, לפני תוצאות הכלים: הקריאות לכלים, והטקסט שכתב באותו סבב. בלי מזהי הפריטים ובלי פריטי
 * reasoning — התשובה לא נשמרת לשליפה מאוחרת (store: false, ‏responsesRequest ב-lib/ai/model.ts), ולכן הקלט לא יכול להפנות
 * לפריט שמור. סבב מלא כזה (function_call בלי reasoning, ואחריו function_call_output) נבדק מול המודל האמיתי ב-9.12.2026 והחזיר
 * תשובה תקינה.
 */
export function replayItems(response: Record<string, unknown> | null): OpenAI.Responses.ResponseInputItem[] {
  return outputItems(response).flatMap((i): OpenAI.Responses.ResponseInputItem[] => {
    if (isCall(i)) return [{ type: "function_call", call_id: String(i.call_id), name: String(i.name), arguments: String(i.arguments) }];
    if (i.type === "message" && i.role === "assistant" && Array.isArray(i.content)) {
      const text = i.content.map((c) => (typeof c === "object" && c !== null && (c as Record<string, unknown>).type === "output_text" ? String((c as Record<string, unknown>).text ?? "") : "")).join("");
      return text ? [{ role: "assistant", content: text }] : [];
    }
    return [];
  });
}

/**
 * מריץ את הסבבים. call מקבל את הקלט, מספר הסבב, והאם כבר נכתב טקסט בסבב קודם (למפריד בזרם); null ממנו — עצירה (הדפדפן
 * ביטל), ואז גם התוצאה null. withTools — האם נשלחו כלים בכלל: בלעדיהם קריאה לכלי לא מטופלת. התוצאה: כל הטקסט, מחובר
 * במפריד, והסבב האחרון — שלפיו נקבע אם התשובה הסתיימה (finishReason).
 */
export async function runToolRounds(opts: {
  input: OpenAI.Responses.ResponseInput;
  withTools: boolean;
  call: (input: OpenAI.Responses.ResponseInput, info: { round: number; hasText: boolean }) => Promise<RoundResult | null>;
  handle: (call: FunctionCall) => Promise<string>;
}): Promise<{ text: string; last: RoundResult; rounds: number } | null> {
  let input = opts.input;
  let text = "";
  for (let round = 1; ; round++) {
    const result = await opts.call(input, { round, hasText: text !== "" });
    if (!result) return null;
    if (result.text) text += (text ? ROUND_SEPARATOR : "") + result.text;
    const calls = functionCalls(result.response);
    if (!calls.length || !opts.withTools || round >= MAX_TOOL_ROUNDS) return { text, last: result, rounds: round };
    const outputs: OpenAI.Responses.ResponseInputItem[] = [];
    // ברצף ולא במקביל: הצעות נוצרות בסדר שהמודל קרא להן, וכך גם הכרטיסים מופיעים
    for (const call of calls) outputs.push({ type: "function_call_output", call_id: call.call_id, output: await opts.handle(call) });
    input = [...input, ...replayItems(result.response), ...outputs];
  }
}
