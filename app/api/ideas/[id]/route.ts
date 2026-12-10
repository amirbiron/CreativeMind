import { NextRequest, NextResponse } from "next/server";
import { logAiError } from "@/lib/ai/model";
import { IDEA_COLUMNS, ideaView } from "@/lib/inspiration/ideas";
import { isFail, isUuid, readBody } from "@/lib/documents/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/**
 * משוב ומדף לרעיון אחד (פיצ'ר ההשראה). הגוף, ושני השדות אופציונליים — נשלח רק מה שהשתנה (field mask, U5):
 * - feedback: "less" ("לא בכיוון"), ‏"more", או null (ביטול). "עוד מהכיוון הזה" עצמו עובר בתור השראה חדש (moreLike), שגם שומר "more".
 * - saved: true (שמירה למדף) או false (הסרה מהמדף).
 * רק של המשתמש (K12). במסד מותר ללקוח לעדכן רק את שני השדות האלה (הרשאה ברמת עמודה). התשובה: הרעיון אחרי העדכון.
 */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const db = await createSupabaseServerClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    const { id } = await ctx.params;
    if (!isUuid(id)) return NextResponse.json({ error: "הרעיון לא נמצא." }, { status: 404 });
    const body = await readBody(req);
    if (isFail(body)) return body.response;
    const patch: Record<string, unknown> = {};
    if ("feedback" in body) {
      if (body.feedback !== null && body.feedback !== "more" && body.feedback !== "less") return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
      patch.feedback = body.feedback;
    }
    if ("saved" in body) {
      if (typeof body.saved !== "boolean") return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
      patch.saved_at = body.saved ? new Date().toISOString() : null;
    }
    if (!Object.keys(patch).length) return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
    const { data, error } = await db.from("ideas").update(patch).eq("id", id).eq("user_id", user.id).select(IDEA_COLUMNS).maybeSingle();
    if (error) throw error;
    const idea = data ? ideaView(data) : null;
    // אין שורה — הרעיון לא של המשתמש או לא קיים, ושום דבר לא עודכן (K11: לא מדווחים הצלחה)
    if (!idea) return NextResponse.json({ error: "הרעיון לא נמצא." }, { status: 404 });
    return NextResponse.json({ idea });
  } catch (err) {
    logAiError("ai", "PATCH /api/ideas/[id]", err);
    return NextResponse.json({ error: "העדכון נכשל. נסו שוב." }, { status: 500 });
  }
}
