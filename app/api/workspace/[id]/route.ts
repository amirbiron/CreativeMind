import { NextRequest, NextResponse } from "next/server";
import { CONVERSATION_LIST_COLUMNS, loadMessages, logChatError, runChatTurn } from "@/lib/ai/chat";
import { isFail, isUuid, readBody } from "@/lib/documents/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadOwnedProject } from "@/lib/projects/context";
import { projectSystemPrompt } from "@/lib/ai/assistants";
import { copilotContext } from "@/lib/ai/context";
import { workProfile } from "@/lib/ai/work-profiles";
import { storedBriefOrNull } from "@/lib/projects/brief-db";
import { EMPTY_BRIEF } from "@/lib/projects/brief";
import { loadProposalsForMessages, recentActionsOrEmpty } from "@/lib/ai/tools/proposals";
import { loadAddressForm } from "@/lib/profile/address";
import { chosenIdeaId, loadChosenIdea, loadIdeasForMessages, runInspirationTurn } from "@/lib/inspiration/service";

export const runtime = "nodejs";

/**
 * סביבת העבודה של פרויקט: רשימת השיחות של הפרויקט, פתיחה וטעינה של שיחה, ושליחת הודעה. השליחה עוברת דרך מנוע
 * השיחה המשותף (lib/ai/chat.ts) — אותו מנוע של העוזר בעמוד הבית. הוראות המערכת (השכבות, כרטיס ה-Copilot והפרופיל)
 * נבנות ב-lib/ai/assistants.ts, והפרויקט עם הבריף וצורת הפנייה נשלחים בהודעת ההקשר (lib/ai/context.ts).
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

    if (body.action === "load") {
      // ההצעות של ההודעות שמוצגות — הכרטיסים מוצגים מתחת להודעת העוזר שהציעה אותן (lib/ai/tools/proposals.ts)
      // והרעיונות של ההשראה — שלושה כרטיסים מתחת להודעה שהציגה אותם (lib/inspiration/service.ts)
      const messages = await loadMessages(db, conv.id);
      const assistantIds = messages.filter((m) => m.role === "assistant").map((m) => String(m.id));
      const [proposals, ideas] = await Promise.all([
        loadProposalsForMessages(db, user.id, conv.id, assistantIds),
        loadIdeasForMessages(db, user.id, assistantIds),
      ]);
      return NextResponse.json({ messages, proposals, ideas });
    }
    if (body.action === "inspire") {
      // "תן לי השראה" בשיחה של הפרויקט: הפרויקט — אחרי בדיקת הבעלות שלמעלה, והשיחה — של הפרויקט ושל המשתמש
      const result = await runInspirationTurn({ db, userId: user.id, route: "POST /api/workspace/[id] (inspire)", conversationId: conv.id, project, body });
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body.action !== "send") return NextResponse.json({ error: "בקשה לא תקינה" }, { status: 400 });
    // "בוא נתחיל" (lib/inspiration/service.ts): הרעיון נטען מהמסד ונשלח כנתון — בשיחה של פרויקט, רק רעיון מאותו פרויקט
    const ideaId = chosenIdeaId(body.ideaId);
    if (ideaId === "invalid") return NextResponse.json({ error: "בקשה לא תקינה" }, { status: 400 });

    const [addressForm, stored, recentActions, chosenIdea] = await Promise.all([
      loadAddressForm(db, user.id, (err) => logChatError("address_form", err)),
      // הבריף עם הגרסה: הצעה לעדכן אותו נקשרת לגרסה שהעוזר ראה כאן (lib/ai/tools/gateway.ts)
      storedBriefOrNull(db, user.id, project.id, (err) => logChatError("project brief", err)),
      recentActionsOrEmpty(db, user.id, conv.id, (err) => logChatError("recent actions", err)),
      ideaId ? loadChosenIdea(db, user.id, ideaId, { project }) : Promise.resolve(null),
    ]);
    if (ideaId && !chosenIdea) return NextResponse.json({ error: "הרעיון לא נמצא." }, { status: 404 });
    const result = await runChatTurn({
      route: "POST /api/workspace/[id]",
      db,
      userId: user.id,
      conversationId: conv.id,
      prompt: body.prompt,
      system: projectSystemPrompt(workProfile(body.profile)).text,
      context: copilotContext({
        addressForm,
        project: { title: project.title, description: project.description, brief: stored?.brief ?? EMPTY_BRIEF },
        tools: "project",
        recentActions,
        chosenIdea,
      }),
      // ניתוק של הדפדפן מבטל את הקריאה למודל גם לפני שהזרם התחיל (lib/ai/chat.ts)
      requestSignal: req.signal,
      tools: { userId: user.id, projectId: project.id, scope: "project", briefVersion: stored?.version ?? null },
    });
    // תשובה בזמן אמת (Response עם זרם), או שגיאה שקרתה לפני שהתחילה (JSON)
    return result instanceof Response ? result : NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    logChatError("POST /api/workspace/[id]", err);
    return NextResponse.json({ error: "הפעולה נכשלה. נסו שוב." }, { status: 500 });
  }
}
