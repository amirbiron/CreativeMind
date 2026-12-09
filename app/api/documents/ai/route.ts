import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { MAX_AI_INSTRUCTION_CHARS, MAX_AI_TEXT_CHARS, charCount } from "@/lib/documents/limits";
import { fail, isFail, readBody, requireUser } from "@/lib/documents/server";
import { aiUsage, logAiError, logAiUsage, textRequest } from "@/lib/ai/model";
import { BUDGET_MESSAGES, reserveBudget, settleBudget } from "@/lib/ai/budget";
import { textCostMicros } from "@/lib/ai/cost";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DOCUMENT_ACTIONS, customInstruction, documentActionMessages, documentAnswerTokens, isDocumentAction, unwrapFence } from "@/lib/documents/ai-actions";
import { documentWarnings } from "@/lib/documents/ai-checks";
import { briefOrEmpty } from "@/lib/projects/brief-db";
import { briefForModel } from "@/lib/projects/brief";
import { isUuid } from "@/lib/uuid";

export const runtime = "nodejs";

/**
 * כלי ה-AI של עורך המסמכים: פעולה על הטקסט שסומן. התשובה חוזרת לעורך כהצעה בלבד — המשתמש בוחר להחליף, להוסיף
 * אחרי, או לבטל, ולפני החלפה העורך שומר את הטקסט הקודם כגרסה. עובר דרך התקציב היומי (lib/ai/budget.ts), כמו כל
 * נתיבי ה-AI באתר. הוראות המערכת, ההוראות של הפעולות ובניית ההודעה נמצאות ב-lib/documents/ai-actions.ts — אותו מקור
 * שה-runner של ערכת הבדיקות בונה ממנו. כאן: בדיקת הבקשה, המכסה, הקריאה למודל והטיפול בתשובה.
 *
 * משלב 5: כשהמסמך שייך לפרויקט, הבריף שלו נשלח כהקשר (documentBrief), ולצד ההצעה חוזרות הערות מהבדיקות בזמן ריצה
 * (lib/documents/ai-checks.ts) — ההצעה מוצגת גם כשבדיקה נכשלה, וההערה עוזרת למשתמש להחליט.
 */

/**
 * השדות שמולאו בבריף של הפרויקט שהמסמך שייך אליו, או אובייקט ריק. הפרויקט נקרא מהמסמך במסד ולא מהדפדפן: שינוי פרויקט
 * בעמוד נשמר מיד (lib/documents/use-document.ts, setProject), ולכן המסד הוא המקור. הבעלות נבדקת בשאילתה (K12) — מזהה של
 * מסמך שלא שייך למשתמש, או שאינו מזהה תקין, פשוט לא מוסיף בריף: הבריף הוא הקשר, והפעולה עצמה לא תלויה במסמך.
 * **כשל בקריאה לא מפיל את הפעולה:** נרשם בלוג, והפעולה רצה בלי הבריף (כמו briefOrEmpty בשאר הנתיבים).
 */
async function documentBrief(db: SupabaseClient, userId: string, documentId: unknown): Promise<Record<string, string>> {
  if (!isUuid(documentId)) return {};
  const onError = (err: unknown) => logAiError("brief", "POST /api/documents/ai", err);
  try {
    const { data, error } = await db.from("documents").select("project_id").eq("id", documentId).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    const projectId = (data as { project_id?: unknown } | null)?.project_id;
    if (typeof projectId !== "string") return {};
    return briefForModel(await briefOrEmpty(db, userId, projectId, onError));
  } catch (err) {
    onError(err);
    return {};
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if (isFail(auth)) return auth.response;
    const { db, user } = auth;
    const body = await readBody(req);
    if (isFail(body)) return body.response;

    const action = typeof body.action === "string" ? body.action : "";
    const text = typeof body.text === "string" ? body.text : "";
    if (!text.trim()) return fail(400, "סמנו בעורך את הטקסט שעליו תרצו לעבוד.").response;
    if (charCount(text) > MAX_AI_TEXT_CHARS) {
      return fail(413, `הקטע המסומן ארוך מדי לפעולת AI (עד ${MAX_AI_TEXT_CHARS.toLocaleString("he-IL")} תווים). סמנו חלק קטן יותר.`, { code: "text_too_long" }).response;
    }

    let instruction: string;
    if (action === "custom") {
      const custom = typeof body.instruction === "string" ? body.instruction.trim() : "";
      if (!custom) return fail(400, "כתבו מה לעשות עם הטקסט המסומן.").response;
      if (charCount(custom) > MAX_AI_INSTRUCTION_CHARS) {
        return fail(413, `הבקשה ארוכה מדי (עד ${MAX_AI_INSTRUCTION_CHARS} תווים).`, { code: "instruction_too_long" }).response;
      }
      instruction = customInstruction(custom);
    } else if (isDocumentAction(action)) {
      instruction = DOCUMENT_ACTIONS[action];
    } else {
      return fail(400, "פעולה לא מוכרת.").response;
    }

    if (!process.env.OPENAI_API_KEY) return fail(503, "מנוע ה-AI עדיין לא הוגדר.").response;
    const reserved = await reserveBudget(db, user.id, "document");
    if (!reserved.ok) return fail(429, BUDGET_MESSAGES[reserved.reason]).response;

    const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const messages = documentActionMessages({ instruction, text, title: body.title, before: body.before, after: body.after, brief: await documentBrief(db, user.id, body.documentId) });
    // העלות של הקריאה; אם היא נכשלת — לא ידועה, וההערכה נשארת (settleBudget)
    let cost: number | null = null;
    let result: OpenAI.Chat.Completions.ChatCompletion;
    try {
      // בלי temperature: gpt-6.2-sol לא מקבל אותו (lib/ai/model.ts). עד עכשיו "תיקון" נשלח ב-0.2 והשאר ב-0.6
      result = await ai.chat.completions.create({ ...textRequest(documentAnswerTokens(action)), messages });
      logAiUsage("POST /api/documents/ai", result);
      cost = textCostMicros(aiUsage(result));
    } finally {
      await settleBudget(db, reserved.ticket, cost, "POST /api/documents/ai");
    }
    const choice = result.choices[0];
    const answer = choice?.message?.content;
    if (!answer || !answer.trim()) throw new Error("empty response");
    // תשובה שנקטעה באמצע (נגמרה תקרת האורך, שכוללת גם את החשיבה) היא לא הצעה שאפשר להחליף בה טקסט
    if (choice.finish_reason === "length") return fail(502, "התשובה של ה-AI נקטעה באמצע. נסו לסמן קטע קצר יותר.").response;
    const suggestion = unwrapFence(answer, text);
    // בדיקה שנכשלת היא הערה ליד ההצעה, לא שגיאה. לבקשה חופשית אין בדיקות: המשתמש יכול לבקש כל שינוי
    return NextResponse.json({ suggestion, warnings: isDocumentAction(action) ? documentWarnings(action, text, suggestion) : [] });
  } catch (err) {
    logAiError("ai", "POST /api/documents/ai", err);
    return NextResponse.json({ error: "פעולת ה-AI נכשלה. נסו שוב." }, { status: 500 });
  }
}
