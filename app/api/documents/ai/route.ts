import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { MAX_AI_INSTRUCTION_CHARS, MAX_AI_TEXT_CHARS, charCount } from "@/lib/documents/limits";
import { fail, isFail, readBody, requireUser } from "@/lib/documents/server";
import { logAiError, logAiUsage, textRequest } from "@/lib/ai/model";
import { DOCUMENT_ACTIONS, customInstruction, documentActionMessages, documentAnswerTokens, isDocumentAction, unwrapFence } from "@/lib/documents/ai-actions";

export const runtime = "nodejs";

/**
 * כלי ה-AI של עורך המסמכים: פעולה על הטקסט שסומן. התשובה חוזרת לעורך כהצעה בלבד — המשתמש בוחר להחליף, להוסיף
 * אחרי, או לבטל, ולפני החלפה העורך שומר את הטקסט הקודם כגרסה. עובר דרך המכסה הכללית (reserve_global_ai), כמו כל
 * נתיבי ה-AI באתר. הוראות המערכת, ההוראות של הפעולות ובניית ההודעה נמצאות ב-lib/documents/ai-actions.ts — אותו מקור
 * שה-runner של ערכת הבדיקות בונה ממנו. כאן: בדיקת הבקשה, המכסה, הקריאה למודל והטיפול בתשובה.
 */

export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if (isFail(auth)) return auth.response;
    const { db } = auth;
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
    const { data: allowed, error: quotaError } = await db.rpc("reserve_global_ai");
    if (quotaError) throw quotaError;
    if (!allowed) return fail(429, "מכסת השימוש היומית ב-AI נוצלה. נסו שוב מחר.").response;

    const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    // בלי temperature: gpt-6.2-sol לא מקבל אותו (lib/ai/model.ts). עד עכשיו "תיקון" נשלח ב-0.2 והשאר ב-0.6
    const result = await ai.chat.completions.create({
      ...textRequest(documentAnswerTokens(action)),
      messages: documentActionMessages({ instruction, text, title: body.title, before: body.before, after: body.after }),
    });
    logAiUsage("POST /api/documents/ai", result);
    const choice = result.choices[0];
    const answer = choice?.message?.content;
    if (!answer || !answer.trim()) throw new Error("empty response");
    // תשובה שנקטעה באמצע (נגמרה תקרת האורך, שכוללת גם את החשיבה) היא לא הצעה שאפשר להחליף בה טקסט
    if (choice.finish_reason === "length") return fail(502, "התשובה של ה-AI נקטעה באמצע. נסו לסמן קטע קצר יותר.").response;
    return NextResponse.json({ suggestion: unwrapFence(answer, text) });
  } catch (err) {
    logAiError("ai", "POST /api/documents/ai", err);
    return NextResponse.json({ error: "פעולת ה-AI נכשלה. נסו שוב." }, { status: 500 });
  }
}
