import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { MAX_AI_INSTRUCTION_CHARS, MAX_AI_TEXT_CHARS, charCount } from "@/lib/documents/limits";
import { fail, isFail, readBody, requireUser } from "@/lib/documents/server";
import { logAiError, logAiUsage, textRequest } from "@/lib/ai/model";

export const runtime = "nodejs";

/**
 * כלי ה-AI של עורך המסמכים: פעולה על הטקסט שסומן. התשובה חוזרת לעורך כהצעה בלבד — המשתמש בוחר להחליף, להוסיף
 * אחרי, או לבטל, ולפני החלפה העורך שומר את הטקסט הקודם כגרסה. עובר דרך המכסה הכללית (reserve_global_ai), כמו כל
 * נתיבי ה-AI באתר.
 */

const ACTIONS: Record<string, string> = {
  improve:
    "שפר את הניסוח של הקטע: משפטים ברורים וזורמים יותר, מילים מדויקות יותר, וחיבורים טבעיים בין המשפטים. " +
    "המשמעות, הטון והמידע נשארים כמו שהם — לא מוסיפים רעיונות ולא משמיטים פרטים.",
  shorten:
    "קצר את הקטע לכמחצית מאורכו. שמור על כל המידע החשוב, על המבנה (כותרות, רשימות) ועל הטון, והורד חזרות, " +
    "מילות קישור מיותרות ופירוט שלא מוסיף.",
  expand:
    "הרחב את הקטע: פרט את הרעיונות שכבר נמצאים בו, והוסף הסבר או דוגמה במקום שבו זה עוזר לקורא להבין. " +
    "אל תמציא עובדות, מספרים או מקורות שלא נמצאים בטקסט, ואל תוסיף נושאים חדשים.",
  fix:
    "תקן רק שגיאות: כתיב, דקדוק, פיסוק ורווחים. ניסוח שאינו שגוי נשאר בדיוק כמו שהוא, גם אם אפשר היה לכתוב אותו אחרת.",
};

const SYSTEM_PROMPT =
  "אתה עורך טקסט בתוך עורך מסמכי Markdown בעברית, באפליקציה CreativeMind. המשתמש כותב מסמך, סימן בו קטע, " +
  "וביקש פעולה על הקטע הזה בלבד. מה שתחזיר יוצג לו כהצעה, ואם יאשר — יחליף את הקטע המסומן במסמך, כמו שהוא.\n\n" +
  "לכן התשובה היא הקטע החדש בלבד: בלי פתיח כמו \"הנה הגרסה המשופרת\", בלי הסבר על מה ששינית, בלי מירכאות סביב " +
  "התשובה ובלי בלוק קוד שעוטף אותה. אם הקטע המקורי מתחיל בכותרת או ברשימה, גם התשובה מתחילה כך.\n\n" +
  "שמור על תחביר ה-Markdown של הקטע: כותרות, רשימות, רשימות משימות, הדגשות, קישורים, טבלאות ובלוקי קוד. " +
  "שמור גם על השפה: טקסט בעברית נשאר בעברית, ומונחים טכניים, שמות קבצים, פקודות וקוד נשארים כמו שהם — " +
  "קוד לא משנים, אלא אם הבקשה היא לתקן אותו.\n\n" +
  "לפעמים תקבל גם את שם המסמך ואת הטקסט שלפני הקטע ואחריו. הם שם רק כדי שהסגנון והמונחים שלך יתאימו למסמך — " +
  "אל תחזיר אותם, ואל תערוך אותם.";

function clip(value: unknown, max: number): string {
  // הקשר בלבד (לפני ואחרי הבחירה): קיצור כאן אינו אובדן תוכן — המסמך עצמו לא נשלח ולא משתנה
  return typeof value === "string" ? Array.from(value).slice(-max).join("") : "";
}

/** המודל התבקש לא לעטוף בבלוק קוד; אם עטף בכל זאת, והקטע המקורי לא היה בלוק קוד — מסירים את העטיפה החיצונית */
function unwrapFence(answer: string, original: string): string {
  const trimmed = answer.trim();
  if (original.trimStart().startsWith("```")) return trimmed;
  const m = /^```(?:markdown|md)?[ \t]*\n([\s\S]*?)\n```$/.exec(trimmed);
  return m ? m[1] : trimmed;
}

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
      instruction = "הבקשה של המשתמש, במילים שלו: " + custom;
    } else if (Object.prototype.hasOwnProperty.call(ACTIONS, action)) {
      instruction = ACTIONS[action];
    } else {
      return fail(400, "פעולה לא מוכרת.").response;
    }

    if (!process.env.OPENAI_API_KEY) return fail(503, "מנוע ה-AI עדיין לא הוגדר.").response;
    const { data: allowed, error: quotaError } = await db.rpc("reserve_global_ai");
    if (quotaError) throw quotaError;
    if (!allowed) return fail(429, "מכסת השימוש היומית ב-AI נוצלה. נסו שוב מחר.").response;

    const title = clip(body.title, 200);
    const before = clip(body.before, 1500);
    const after = typeof body.after === "string" ? Array.from(body.after).slice(0, 1500).join("") : "";
    const userMessage = [
      "הפעולה: " + instruction,
      title ? "שם המסמך: " + title : "",
      before ? "הטקסט שלפני הקטע (להקשר בלבד):\n<before>\n" + before + "\n</before>" : "",
      "הקטע המסומן — זה הטקסט שעליו עובדים:\n<selection>\n" + text + "\n</selection>",
      after ? "הטקסט שאחרי הקטע (להקשר בלבד):\n<after>\n" + after + "\n</after>" : "",
    ].filter(Boolean).join("\n\n");

    const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    // בלי temperature: gpt-6.2-sol לא מקבל אותו (lib/ai/model.ts). עד עכשיו "תיקון" נשלח ב-0.2 והשאר ב-0.6
    const result = await ai.chat.completions.create({
      ...textRequest(action === "expand" ? 3500 : 2500),
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userMessage },
      ],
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
