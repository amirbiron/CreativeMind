import { NextRequest, NextResponse } from "next/server";
import { loadMessages, logChatError, runChatTurn } from "@/lib/ai/chat";
import { isFail, isUuid, readBody } from "@/lib/documents/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/**
 * הוראות המערכת של העוזר בעמוד הבית, לפי הכלי שנבחר — כמו שהיו בנתיב הקודם (‏/api/ai/chat). ה-temperature של 0.8
 * שהיה שם לא נשלח יותר: gpt-6.2-sol לא מקבל אותו (ההסבר והמקור ב-lib/ai/chat.ts).
 */
const BASE_PROMPT = "אתה CreativeMind AI. השב בעברית. ";
const TASK_PROMPTS: Record<string, string> = {
  writing: "התמקד בכתיבה",
  ideas: "התמקד בסיעור מוחות",
  chat: "סייע ביצירה",
};

/** שיחה של עמוד הבית ששייכת למשתמש — או null (לא קיימת, של מישהו אחר, או שייכת לפרויקט) */
async function homeConversation(ctx: Ctx) {
  const db = await createSupabaseServerClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { db, conversation: null, status: 401 as const };
  const { id } = await ctx.params;
  if (!isUuid(id)) return { db, conversation: null, status: 404 as const };
  const { data, error } = await db.from("conversations").select("id")
    .eq("id", id).eq("user_id", user.id).is("project_id", null).maybeSingle();
  if (error) throw error;
  return { db, conversation: data, status: data ? (200 as const) : (404 as const) };
}

function denied(status: 401 | 404) {
  return NextResponse.json({ error: status === 401 ? "יש להתחבר כדי לשוחח עם העוזר." : "השיחה לא נמצאה." }, { status });
}

export async function GET(_: NextRequest, ctx: Ctx) {
  try {
    const { db, conversation, status } = await homeConversation(ctx);
    if (!conversation) return denied(status as 401 | 404);
    return NextResponse.json({ messages: await loadMessages(db, conversation.id) });
  } catch (err) {
    logChatError("GET /api/conversations/[id]", err);
    return NextResponse.json({ error: "טעינת השיחה נכשלה." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const { db, conversation, status } = await homeConversation(ctx);
    if (!conversation) return denied(status as 401 | 404);
    const body = await readBody(req);
    if (isFail(body)) return body.response;
    // Object.hasOwn ולא in: ‏"toString" in {} הוא true, ואז היה נכנס להוראות טקסט של פונקציה
    const task = typeof body.task === "string" && Object.hasOwn(TASK_PROMPTS, body.task) ? body.task : "chat";
    const result = await runChatTurn({
      route: "POST /api/conversations/[id]",
      db,
      conversationId: conversation.id,
      prompt: body.prompt,
      system: BASE_PROMPT + TASK_PROMPTS[task],
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    logChatError("POST /api/conversations/[id]", err);
    return NextResponse.json({ error: "הפעולה נכשלה. נסו שוב." }, { status: 500 });
  }
}
