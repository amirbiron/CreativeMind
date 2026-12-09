import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAdmin } from "../ai/admin.ts";
import { reserveBudget, settleBudget, type BudgetRefusal } from "../ai/budget.ts";
import { textCostMicros } from "../ai/cost.ts";
import { aiUsage, logAiError, logAiUsage, textRequest } from "../ai/model.ts";
import { briefOrEmpty } from "../projects/brief-db.ts";
import { projectForModel, type ProjectContext } from "../projects/context.ts";
import { deckWarnings } from "./checks.ts";
import { deckFromModel, isDeck, keepSlideIdsByPosition, type Deck, type DeckInput } from "./presentation.ts";
import { PRESENTATION_ANSWER_TOKENS, presentationMessages } from "./presentation-prompt.ts";
import { JSON_OBJECT_FORMAT } from "./response-format.ts";

/**
 * יצירת מצגת — מקום אחד לסטודיו המצגות (app/api/presentations) ולשלב המצגת בריצה של תבנית (שלב 7), כדי ששניהם יעברו את
 * אותה מכסה, אותו תקציב, אותו מוח ואותה בדיקה ("השתמש בשירותי הדומיין הקיימים" — Copilot-Master-Specification, סעיף 6). עד
 * שלב 7 הקוד הזה ישב בתוך הנתיב. קוד שרת. לא שומר: הסטודיו מחזיר את המצגת לדפדפן ושומר בלחיצה, והריצה שומרת בעצמה.
 *
 * הסדר: מכסת המצגות (reserve_presentation_generation — 10 ב-24 שעות; אדמין לא עובר דרכה), התקציב היומי, הבריף של הפרויקט,
 * הקריאה למודל, בדיקת המבנה (isDeck), והצמדת מזהה יציב לכל שקופית (deckFromModel — מזהה שהמודל החזיר, אם החזיר, לא נשמר). בדיקה בזמן ריצה שנכשלת — מספר שקופיות שונה — היא הערה ליד התוצר, לא שגיאה.
 *
 * ערוצי הכשל: מכסה ותקציב חוזרים כ-ok: false עם קוד, כי לכל אחד הודעה משלו למשתמש; תקלה במסד, במודל, או מצגת לא תקינה —
 * נזרקות, כמו שהיו בנתיב. הקלט כבר נבדק אצל הקורא: נושא עד 3,000 תווים, 3–12 שקופיות, קהל עד 300 תווים, ופרויקט של המשתמש או null.
 */

/**
 * source — מסמך מהפרויקט שהמצגת נבנית ממנו (התבנית "מצגת ממסמך"); revise — המצגת הנוכחית ורשימת הבעיות של ה-Reviewer (סבב
 * התיקון). שניהם רק מהריצות (lib/runs/execute.ts); הסטודיו לא שולח אותם, והבקשה שלו זהה למה שהייתה (presentationMessages)
 */
export type PresentationInput = {
  topic: string; count: number; audience: string; project: ProjectContext | null;
  source?: { title: string; content: string };
  revise?: { deck: DeckInput; issues: readonly unknown[] };
};

/** cost — העלות של הקריאה במיליוניות דולר, כשהיא ידועה (לשורת השלב בריצה; התקציב כבר נסגר כאן) */
export type PresentationResult =
  | { ok: true; deck: Deck; warnings: string[]; cost: number | null }
  | { ok: false; code: "presentation_quota" | BudgetRefusal };

/** route — שם הקורא, לשורות הלוג (למשל "POST /api/presentations" או "run deck") */
export async function generatePresentation(db: SupabaseClient, userId: string, input: PresentationInput, route: string): Promise<PresentationResult> {
  if (!isAdmin(userId)) {
    const { data: allowed, error } = await db.rpc("reserve_presentation_generation");
    if (error) throw error;
    if (!allowed) return { ok: false, code: "presentation_quota" };
  }
  const reserved = await reserveBudget(db, userId, "presentation");
  if (!reserved.ok) return { ok: false, code: reserved.reason };

  // הפרויקט עם הבריף, כנתון בהודעת המשתמש; כשל בקריאת הבריף נרשם בלוג, והמצגת נוצרת בלעדיו (briefOrEmpty)
  const project = input.project && projectForModel(input.project, await briefOrEmpty(db, userId, input.project.id, (err) => logAiError("brief", route, err)));
  const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  let cost: number | null = null;
  let content: string | null | undefined;
  try {
    const result = await ai.chat.completions.create({
      ...textRequest(PRESENTATION_ANSWER_TOKENS),
      response_format: JSON_OBJECT_FORMAT,
      messages: presentationMessages({
        topic: input.topic, count: input.count, audience: input.audience, project,
        ...(input.source ? { source_document: input.source } : {}),
        ...(input.revise ? { revise: input.revise } : {}),
      }),
    });
    logAiUsage(route, result);
    cost = textCostMicros(aiUsage(result));
    content = result.choices[0]?.message?.content;
  } finally {
    await settleBudget(db, reserved.ticket, cost, route);
  }
  const parsed: unknown = JSON.parse(content || "{}");
  if (!isDeck(parsed)) throw new Error("invalid deck");
  // המזהים — מהשרת, לא מהמודל (D1): deckFromModel מחליפה גם מזהה שהמודל החזיר. בסבב תיקון השקופיות שומרות את המזהים שלהן לפי
  // מקום, כשמספרן לא השתנה
  const fresh = deckFromModel(parsed);
  const deck = input.revise ? keepSlideIdsByPosition(input.revise.deck, fresh) : fresh;
  return { ok: true, deck, warnings: deckWarnings(deck, input.count), cost };
}
