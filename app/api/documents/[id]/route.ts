import { NextRequest, NextResponse } from "next/server";
import {
  DOCUMENT_COLUMNS, fail, isFail, isUuid, parseContent, parseProject, parseTitle, readBody, requireUser,
} from "@/lib/documents/server";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

async function documentId(ctx: Ctx) {
  const { id } = await ctx.params;
  return isUuid(id) ? id : null;
}

export async function GET(_: NextRequest, ctx: Ctx) {
  try {
    const id = await documentId(ctx);
    if (!id) return NextResponse.json({ error: "המסמך לא נמצא." }, { status: 404 });
    const auth = await requireUser();
    if (isFail(auth)) return auth.response;
    const { db, user } = auth;
    const { data, error } = await db.from("documents").select(DOCUMENT_COLUMNS).eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "המסמך לא נמצא." }, { status: 404 });
    return NextResponse.json({ document: data });
  } catch {
    return NextResponse.json({ error: "טעינת המסמך נכשלה." }, { status: 500 });
  }
}

/**
 * שתי פעולות:
 * - `save` — { baseRevision, title, content, versionReason?, snapshotReason? }. נשמר רק אם baseRevision הוא
 *   ה-revision שבמסד, בתוך נעילת שורה (save_document ב-schema.sql). אחרת 409 עם ה-revision העדכני, והעורך מציע
 *   לבחור בין העותקים — שתי לשוניות הן שני כותבים, ושמירה ישנה לא דורסת טקסט חדש.
 *   versionReason: `manual` (שמירת גרסה) או `before_ai` (הטקסט לפני החלפה של AI).
 *   snapshotReason: `before_overwrite` — כשהמשתמש בחר לשמור את העותק שלו אחרי התנגשות, הטקסט שבמסד נשמר כגרסה.
 * - `project` — { projectId } — שיוך לפרויקט, או null לביטול השיוך.
 */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const id = await documentId(ctx);
    if (!id) return NextResponse.json({ error: "המסמך לא נמצא." }, { status: 404 });
    const auth = await requireUser();
    if (isFail(auth)) return auth.response;
    const { db, user } = auth;
    const body = await readBody(req);
    if (isFail(body)) return body.response;

    if (body.action === "project") {
      const projectId = await parseProject(db, user.id, body.projectId);
      if (isFail(projectId)) return projectId.response;
      const { data, error } = await db.from("documents").update({ project_id: projectId }).eq("id", id).eq("user_id", user.id).select("id, project_id").maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ error: "המסמך לא נמצא." }, { status: 404 });
      return NextResponse.json({ projectId: data.project_id });
    }

    if (body.action !== "save") return fail(400, "פעולה לא מוכרת.").response;
    const baseRevision = body.baseRevision;
    if (typeof baseRevision !== "number" || !Number.isInteger(baseRevision) || baseRevision < 1) return fail(400, "גרסת בסיס לא תקינה.").response;
    const title = parseTitle(body.title);
    if (isFail(title)) return title.response;
    const content = parseContent(body.content);
    if (isFail(content)) return content.response;
    const versionReason = body.versionReason ?? null;
    if (versionReason !== null && versionReason !== "manual" && versionReason !== "before_ai") return fail(400, "סוג גרסה לא תקין.").response;
    const snapshotReason = body.snapshotReason ?? null;
    if (snapshotReason !== null && snapshotReason !== "before_overwrite") return fail(400, "סוג גרסה לא תקין.").response;

    const { data, error } = await db.rpc("save_document", {
      p_document_id: id,
      p_base_revision: baseRevision,
      p_title: title,
      p_content: content,
      p_version_reason: versionReason,
      p_snapshot_reason: snapshotReason,
    });
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "המסמך לא נמצא." }, { status: 404 });
    if (data.conflict) {
      return NextResponse.json({ error: "המסמך עודכן במקום אחר.", code: "conflict", revision: data.revision }, { status: 409 });
    }
    return NextResponse.json({ revision: data.revision, updated_at: data.updated_at });
  } catch {
    return NextResponse.json({ error: "השמירה נכשלה. נסו שוב." }, { status: 500 });
  }
}

/** מחיקת מסמך. הגרסאות שלו נמחקות איתו (on delete cascade). */
export async function DELETE(_: NextRequest, ctx: Ctx) {
  try {
    const id = await documentId(ctx);
    if (!id) return NextResponse.json({ error: "המסמך לא נמצא." }, { status: 404 });
    const auth = await requireUser();
    if (isFail(auth)) return auth.response;
    const { db, user } = auth;
    const { data, error } = await db.from("documents").delete().eq("id", id).eq("user_id", user.id).select("id");
    if (error) throw error;
    // delete שלא מצא שורה אינו שגיאה ב-PostgREST — בודקים מה נמחק בפועל
    if (!data || data.length === 0) return NextResponse.json({ error: "המסמך לא נמצא." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "המחיקה נכשלה." }, { status: 500 });
  }
}
