import { NextRequest, NextResponse } from "next/server";
import { logChatError } from "@/lib/ai/chat";
import { runInspirationTurn } from "@/lib/inspiration/service";
import { isFail, isUuid, readBody } from "@/lib/documents/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/**
 * "תן לי השראה" בשיחה של עמוד הבית (lib/inspiration/service.ts). הגוף: moment (הטקסט שהיה בתיבה, אופציונלי) ו-moreLike (מזהה
 * רעיון — "עוד מהכיוון הזה", אופציונלי). השיחה צריכה להיות של המשתמש ובלי פרויקט — כמו בנתיב של שיחת הבית. התשובה: ההודעות
 * החדשות (השאלה והתשובה) ושלושת הרעיונות, או שגיאה בעברית.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const db = await createSupabaseServerClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "יש להתחבר כדי לקבל השראה." }, { status: 401 });
    const { id } = await ctx.params;
    if (!isUuid(id)) return NextResponse.json({ error: "השיחה לא נמצאה." }, { status: 404 });
    const { data: conversation, error } = await db.from("conversations").select("id")
      .eq("id", id).eq("user_id", user.id).is("project_id", null).maybeSingle();
    if (error) throw error;
    if (!conversation) return NextResponse.json({ error: "השיחה לא נמצאה." }, { status: 404 });
    const body = await readBody(req);
    if (isFail(body)) return body.response;
    const result = await runInspirationTurn({
      db, userId: user.id, route: "POST /api/conversations/[id]/inspire", conversationId: conversation.id, project: null, body,
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    logChatError("POST /api/conversations/[id]/inspire", err);
    return NextResponse.json({ error: "לא הצלחנו להציע רעיונות. נסו שוב." }, { status: 500 });
  }
}
