import { NextRequest, NextResponse } from "next/server";
import { CONVERSATION_LIST_COLUMNS, loadMessages, logChatError, runChatTurn } from "@/lib/ai/chat";
import { isFail, isUuid, readBody } from "@/lib/documents/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadOwnedProject } from "@/lib/projects/context";
import { projectSystemPrompt } from "@/lib/ai/assistants";

export const runtime = "nodejs";

/**
 * סביבת העבודה של פרויקט: רשימת השיחות של הפרויקט, פתיחה וטעינה של שיחה, ושליחת הודעה. השליחה עוברת דרך מנוע
 * השיחה המשותף (lib/ai/chat.ts) — אותו מנוע של העוזר בעמוד הבית. הוראות המערכת (השכבות המשותפות, כרטיס התפקיד, ושם,
 * תיאור ומזהה הפרויקט) נבנות ב-lib/ai/assistants.ts.
 */

type Ctx = { params: Promise<{ id: string }> };

async function context(ctx: Ctx) {
  const db = await createSupabaseServerClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { id } = await ctx.params;
  // הבעלות (user_id, ולא מחוק) והמזהה נבדקים ב-loadOwnedProject — אותה פונקציה של המצגות ולוחות הסיפור
  const project = await loadOwnedProject(db, user.id, id);
  return project ? { db, user, project } : null;
}

export async function GET(_: NextRequest, ctx: Ctx) {
  try {
    const c = await context(ctx);
    if (!c) return NextResponse.json({ error: "אין גישה לפרויקט" }, { status: 403 });
    // לפי הפעילות האחרונה: updated_at מתעדכן בטריגר במסד בכל הודעה חדשה
    const { data, error } = await c.db.from("conversations").select(CONVERSATION_LIST_COLUMNS)
      .eq("project_id", c.project.id).eq("user_id", c.user.id).order("updated_at", { ascending: false });
    if (error) throw error;
    return NextResponse.json({ project: c.project, conversations: data });
  } catch (err) {
    logChatError("GET /api/workspace/[id]", err);
    return NextResponse.json({ error: "טעינת הפרויקט נכשלה" }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const c = await context(ctx);
    if (!c) return NextResponse.json({ error: "אין גישה לפרויקט" }, { status: 403 });
    const body = await readBody(req);
    if (isFail(body)) return body.response;
    const { db, user, project } = c;

    if (body.action === "new") {
      const { data, error } = await db.from("conversations")
        .insert({ user_id: user.id, project_id: project.id, title: "שיחה חדשה" })
        .select(CONVERSATION_LIST_COLUMNS).single();
      if (error) throw error;
      return NextResponse.json({ conversation: data });
    }

    if (!isUuid(body.conversationId)) return NextResponse.json({ error: "השיחה לא נמצאה" }, { status: 404 });
    const { data: conv, error: convError } = await db.from("conversations").select("id")
      .eq("id", body.conversationId).eq("project_id", project.id).eq("user_id", user.id).maybeSingle();
    if (convError) throw convError;
    if (!conv) return NextResponse.json({ error: "השיחה לא נמצאה" }, { status: 404 });

    if (body.action === "load") return NextResponse.json({ messages: await loadMessages(db, conv.id) });
    if (body.action !== "send") return NextResponse.json({ error: "בקשה לא תקינה" }, { status: 400 });

    const result = await runChatTurn({
      route: "POST /api/workspace/[id]",
      db,
      conversationId: conv.id,
      prompt: body.prompt,
      system: projectSystemPrompt(project).text,
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    logChatError("POST /api/workspace/[id]", err);
    return NextResponse.json({ error: "הפעולה נכשלה. נסו שוב." }, { status: 500 });
  }
}
