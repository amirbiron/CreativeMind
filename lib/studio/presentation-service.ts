import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAdmin } from "../ai/admin.ts";
import { reserveBudget, settleBudget, type BudgetRefusal } from "../ai/budget.ts";
import { textCostMicros } from "../ai/cost.ts";
import { aiUsage, logAiUsage, textRequest } from "../ai/model.ts";
import type { ProjectContext } from "../projects/context.ts";
import { documentEntry, projectContext } from "../provenance/build.ts";
import type { ContextManifest } from "../provenance/manifest.ts";
import { deckWarnings } from "./checks.ts";
import { keepOutlineIdsByPosition, outlineFromModel, outlineProblems, type DeckOutline, type DeckOutlineInput } from "./deck-outline.ts";
import { PRESENTATION_ANSWER_TOKENS, presentationMessages, presentationRetryMessages } from "./presentation-prompt.ts";
import { JSON_OBJECT_FORMAT } from "./response-format.ts";

/**
 * יצירת מצגת — מקום אחד לסטודיו המצגות (app/api/presentations) ולשלב המצגת בריצה של תבנית (שלב 7), כדי ששניהם יעברו את
 * אותה מכסה, אותו תקציב, אותו מוח ואותה בדיקה ("השתמש בשירותי הדומיין הקיימים" — Copilot-Master-Specification, סעיף 6). עד
 * שלב 7 הקוד הזה ישב בתוך הנתיב. קוד שרת. לא שומר: הסטודיו מחזיר את המצגת לדפדפן ושומר בלחיצה, והריצה שומרת בעצמה.
 *
 * הסדר: מכסת המצגות (reserve_presentation_generation — 10 ב-24 שעות; אדמין לא עובר דרכה), התקציב היומי, הבריף של הפרויקט,
 * הקריאה ל-Presentation Architect (presentation@4), בדיקת המבנה (outlineProblems), והצמדת מזהים יציבים לשקופיות, לבלוקים ולפריטים
 * (outlineFromModel — מזהה שהמודל החזיר, אם החזיר, לא נשמר). בדיקה בזמן ריצה שנכשלת — מספר שקופיות שונה — היא הערה ליד התוצר, לא שגיאה.
 *
 * **ניסיון חוזר אחד:** כשהתשובה אינה JSON, או שהמבנה לא תקין, המודל מקבל אותה בחזרה עם רשימת הבעיות ומתבקש להחזיר את כל המצגת שוב
 * (presentationRetryMessages). כך בניסוי: אחת משלוש המצגות של שלב 2 נזקקה לניסיון כזה, והוא הצליח. שתי הקריאות נספרות באותה הזמנה
 * של התקציב, והמכסה נספרת פעם אחת — זו מצגת אחת.
 *
 * ערוצי הכשל: מכסה ותקציב חוזרים כ-ok: false עם קוד, כי לכל אחד הודעה משלו למשתמש; תקלה במסד, במודל, או מצגת לא תקינה —
 * נזרקות, כמו שהיו בנתיב. הקלט כבר נבדק אצל הקורא: נושא עד 3,000 תווים, 3–12 שקופיות, קהל עד 300 תווים, ופרויקט של המשתמש או null.
 */

/**
 * source — מסמך מהפרויקט שהמצגת נבנית ממנו (התבנית "מצגת ממסמך"); למודל נשלחים רק הכותרת והתוכן, והמזהה והגרסה — לרשומה
 * ב-manifest (D3). revise — המצגת הנוכחית ורשימת הבעיות של ה-Reviewer (סבב התיקון). שניהם רק מהריצות (lib/runs/execute.ts);
 * הסטודיו לא שולח אותם, והבקשה שלו זהה למה שהייתה (presentationMessages)
 */
export type PresentationInput = {
  topic: string; count: number; audience: string; project: ProjectContext | null;
  source?: { id: string; revision: number; title: string; content: string };
  revise?: { deck: DeckOutlineInput; issues: readonly unknown[] };
};

/**
 * cost — העלות של הקריאה במיליוניות דולר, כשהיא ידועה (לשורת השלב בריצה; התקציב כבר נסגר כאן). manifest — מה שנשלח למודל כהקשר
 * (D3): הבריף, ובמצגת ממסמך גם המסמך. הסטודיו מחזיר אותו לדפדפן, שמחזיר אותו בשמירה; הריצה שומרת אותו עם המצגת
 */
export type PresentationResult =
  | { ok: true; deck: DeckOutline; warnings: string[]; cost: number | null; manifest: ContextManifest }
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

  // הפרויקט עם הבריף, כנתון בהודעת המשתמש, ורשומת הבריף ל-manifest — מאותה קריאה (projectContext). כשל בקריאת הבריף נרשם בלוג,
  // והמצגת נוצרת בלעדיו ובלי רשומה
  const { project, entries } = await projectContext(db, userId, input.project, route);
  const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const messages = presentationMessages({
    topic: input.topic, count: input.count, audience: input.audience, project,
    ...(input.source ? { source_document: { title: input.source.title, content: input.source.content } } : {}),
    ...(input.revise ? { revise: input.revise } : {}),
  });
  // העלות של שתי הקריאות יחד. null — לא ידועה: קריאה שנכשלה באמצע משאירה את ההזמנה בהערכה (settleBudget), כמו קודם
  let cost: number | null = null;
  let read: { parsed: unknown; problems: string[] };
  try {
    const first = await callArchitect(ai, messages, route);
    cost = first.cost;
    read = readOutline(first.content);
    if (read.problems.length) {
      // בלי תוכן בלוג (K7): רק הנתיבים וסוג הבעיה
      console.error(`[presentations] ${route}: מבנה לא תקין בניסיון הראשון (${read.problems.length} בעיות), מנסים שוב: ${read.problems.slice(0, 5).join("; ")}`);
      const before = cost;
      cost = null;
      const second = await callArchitect(ai, presentationRetryMessages(messages, first.content ?? "", read.problems), route);
      cost = before === null || second.cost === null ? null : before + second.cost;
      read = readOutline(second.content);
    }
  } finally {
    await settleBudget(db, reserved.ticket, cost, route);
  }
  if (read.problems.length) throw new Error(`invalid deck: ${read.problems.slice(0, 5).join("; ")}`);
  // המזהים — מהשרת, לא מהמודל (D1): outlineFromModel מחליפה גם מזהה שהמודל החזיר. בסבב תיקון השקופיות שומרות את המזהים שלהן לפי
  // מקום, כשמספרן לא השתנה
  const fresh = outlineFromModel(read.parsed as DeckOutlineInput);
  const deck = input.revise ? keepOutlineIdsByPosition(input.revise.deck, fresh) : fresh;
  const manifest: ContextManifest = { v: 1, entries: input.source ? [...entries, documentEntry(input.source)] : entries };
  return { ok: true, deck, warnings: deckWarnings(deck, input.count), cost, manifest };
}

/** קריאה אחת ל-Presentation Architect: התשובה (או null), והעלות שלה במיליוניות דולר (או null כשלא ידועה) */
async function callArchitect(ai: OpenAI, messages: OpenAI.Chat.ChatCompletionMessageParam[], route: string): Promise<{ content: string | null; cost: number | null }> {
  const result = await ai.chat.completions.create({ ...textRequest(PRESENTATION_ANSWER_TOKENS), response_format: JSON_OBJECT_FORMAT, messages });
  logAiUsage(route, result);
  return { content: result.choices[0]?.message?.content ?? null, cost: textCostMicros(aiUsage(result)) };
}

/** התשובה ← התוכן והבעיות בו. תשובה שאינה JSON היא בעיה אחת, כדי שגם היא תקבל ניסיון חוזר */
function readOutline(content: string | null): { parsed: unknown; problems: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content || "");
  } catch {
    return { parsed: null, problems: ["response: not valid JSON"] };
  }
  return { parsed, problems: outlineProblems(parsed) };
}
