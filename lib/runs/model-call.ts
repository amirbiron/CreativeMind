import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reserveBudget, settleBudget, type BudgetKind, type BudgetRefusal } from "../ai/budget.ts";
import { textCostMicros } from "../ai/cost.ts";
import { aiUsage, logAiUsage, textRequest } from "../ai/model.ts";
import { JSON_OBJECT_FORMAT } from "../studio/response-format.ts";

/**
 * קריאה אחת למודל הטקסט שמחזירה JSON — מקום אחד ל-Director (lib/runs/director.ts) ולשלבי הריצה שאינם מצגת או תמונה (שמות,
 * ביקורת — lib/runs/execute.ts), כדי שכולם יעברו את אותו סדר: התקציב היומי לפני הקריאה (reserveBudget; אדמין לא נספר), הקריאה
 * במצב JSON (‏JSON_OBJECT_FORMAT, כמו המצגות), שורת השימוש בלוג, והסגירה של התקציב לפי העלות בפועל — גם כשהקריאה נזרקה (finally).
 * קוד שרת.
 *
 * ערוצי הכשל: תקציב — ok: false עם הסיבה (לכל אחת הודעה משלה); תקלה במודל — נזרקת. התוכן עצמו לא נבדק כאן: כל קורא בודק את
 * הצורה שהוא מצפה לה (parseDirectorReply, ‏parseNames, ‏parseReview), כולל finishReason "length" — תשובה שנחתכה.
 */

export type JsonCallResult =
  | { ok: true; content: string | null; finishReason: string | null; cost: number | null }
  | { ok: false; reason: BudgetRefusal };

export async function callJsonModel(
  db: SupabaseClient, userId: string,
  input: { kind: BudgetKind; answerTokens: number; messages: { role: "system" | "user"; content: string }[]; route: string },
): Promise<JsonCallResult> {
  const reserved = await reserveBudget(db, userId, input.kind);
  if (!reserved.ok) return { ok: false, reason: reserved.reason };
  const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  let cost: number | null = null;
  try {
    const completion = await ai.chat.completions.create({
      ...textRequest(input.answerTokens),
      response_format: JSON_OBJECT_FORMAT,
      messages: input.messages,
    });
    logAiUsage(input.route, completion);
    cost = textCostMicros(aiUsage(completion));
    const choice = completion.choices[0];
    return { ok: true, content: choice?.message?.content ?? null, finishReason: choice?.finish_reason ?? null, cost };
  } finally {
    await settleBudget(db, reserved.ticket, cost, input.route);
  }
}
