import { NextRequest, NextResponse } from "next/server";
import { loadMessages, logChatError, runChatTurn } from "@/lib/ai/chat";
import { homeSystemPrompt, homeTask } from "@/lib/ai/assistants";
import { copilotContext } from "@/lib/ai/context";
import { loadProposalsForMessages, recentActionsOrEmpty } from "@/lib/ai/tools/proposals";
import { chosenIdeaId, loadChosenIdea, loadIdeasForMessages } from "@/lib/inspiration/service";
import { workProfile } from "@/lib/ai/work-profiles";
import { loadAddressForm } from "@/lib/profile/address";
import { isFail, isUuid, readBody } from "@/lib/documents/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** שיחה של עמוד הבית ששייכת למשתמש — או null (לא קיימת, של מישהו אחר, או שייכת לפרויקט) */
async function homeConversation(ctx: Ctx) {
  const db = await createSupabaseServerClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { db, user: null, conversation: null, status: 401 as const };
  const { id } = await ctx.params;
  if (!isUuid(id)) return { db, user, conversation: null, status: 404 as const };
  const { data, error } = await db.from("conversations").select("id")
    .eq("id", id).eq("user_id", user.id).is("project_id", null).maybeSingle();
  if (error) throw error;
  return { db, user, conversation: data, status: data ? (200 as const) : (404 as const) };
}

function denied(status: 401 | 404) {
  return NextResponse.json({ error: status === 401 ? "יש להתחבר כדי לשוחח עם העוזר." : "השיחה לא נמצאה." }, { status });
}

export async function GET(_: NextRequest, ctx: Ctx) {
  try {
    const { db, user, conversation, status } = await homeConversation(ctx);
    if (!conversation || !user) return denied(status as 401 | 404);
    // ההצעות של ההודעות שמוצגות — הכרטיסים מוצגים מתחת להודעת העוזר שהציעה אותן (lib/ai/tools/proposals.ts)
    // והרעיונות של ההשראה — שלושה כרטיסים מתחת להודעה שהציגה אותם (lib/inspiration/service.ts)
    const messages = await loadMessages(db, conversation.id);
    const assistantIds = messages.filter((m) => m.role === "assistant").map((m) => String(m.id));
    const [proposals, ideas] = await Promise.all([
      loadProposalsForMessages(db, user.id, conversation.id, assistantIds),
      loadIdeasForMessages(db, user.id, assistantIds),
    ]);
    return NextResponse.json({ messages, proposals, ideas });
  } catch (err) {
    logChatError("GET /api/conversations/[id]", err);
    return NextResponse.json({ error: "טעינת השיחה נכשלה." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const { db, user, conversation, status } = await homeConversation(ctx);
    if (!conversation || !user) return denied(status as 401 | 404);
    const body = await readBody(req);
    if (isFail(body)) return body.response;
    // "בוא נתחיל" (lib/inspiration/service.ts): הרעיון נטען מהמסד ונשלח כנתון; בעמוד הבית — מכל מקום, כי המדף פותח את הבית גם לרעיון מפרויקט
    const ideaId = chosenIdeaId(body.ideaId);
    if (ideaId === "invalid") return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
    const [addressForm, recentActions, chosenIdea] = await Promise.all([
      loadAddressForm(db, user.id, (err) => logChatError("address_form", err)),
      recentActionsOrEmpty(db, user.id, conversation.id, (err) => logChatError("recent actions", err)),
      ideaId ? loadChosenIdea(db, user.id, ideaId, "any") : Promise.resolve(null),
    ]);
    if (ideaId && !chosenIdea) return NextResponse.json({ error: "הרעיון לא נמצא." }, { status: 404 });
    const result = await runChatTurn({
      route: "POST /api/conversations/[id]",
      db,
      userId: user.id,
      conversationId: conversation.id,
      prompt: body.prompt,
      // הוראות המערכת לפי הכלי והפרופיל שנבחרו, והקשר בלי פרויקט (lib/ai — אותו מקור שה-runner של ערכת הבדיקות בונה ממנו)
      system: homeSystemPrompt(homeTask(body.task), workProfile(body.profile)).text,
      context: copilotContext({ addressForm, project: null, tools: "home", recentActions, chosenIdea }),
      // ניתוק של הדפדפן מבטל את הקריאה למודל גם לפני שהזרם התחיל (lib/ai/chat.ts)
      requestSignal: req.signal,
      // הכלים של עמוד הבית: בלי פרויקט, ולכן בלי update_brief (lib/ai/tools/definitions.ts)
      tools: { userId: user.id, projectId: null, scope: "home", briefVersion: null },
    });
    // תשובה בזמן אמת (Response עם זרם), או שגיאה שקרתה לפני שהתחילה (JSON)
    return result instanceof Response ? result : NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    logChatError("POST /api/conversations/[id]", err);
    return NextResponse.json({ error: "הפעולה נכשלה. נסו שוב." }, { status: 500 });
  }
}
