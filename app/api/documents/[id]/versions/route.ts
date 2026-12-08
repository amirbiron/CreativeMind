import { NextRequest, NextResponse } from "next/server";
import {
  VERSION_LIST_COLUMNS, fail, isFail, isUuid, parseContent, parseTitle, readBody, requireUser,
} from "@/lib/documents/server";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** רשימת הגרסאות של מסמך (בלי התוכן), או גרסה אחת עם התוכן שלה: ?versionId=<id> */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return NextResponse.json({ error: "המסמך לא נמצא." }, { status: 404 });
    const auth = await requireUser();
    if (isFail(auth)) return auth.response;
    const { db, user } = auth;

    const versionId = req.nextUrl.searchParams.get("versionId");
    if (versionId !== null) {
      if (!isUuid(versionId)) return NextResponse.json({ error: "הגרסה לא נמצאה." }, { status: 404 });
      const { data, error } = await db.from("document_versions").select(VERSION_LIST_COLUMNS + ", content")
        .eq("id", versionId).eq("document_id", id).eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ error: "הגרסה לא נמצאה." }, { status: 404 });
      return NextResponse.json({ version: data });
    }

    const { data, error } = await db.from("document_versions").select(VERSION_LIST_COLUMNS)
      .eq("document_id", id).eq("user_id", user.id)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
    if (error) throw error;
    return NextResponse.json({ versions: data ?? [] });
  } catch {
    return NextResponse.json({ error: "טעינת הגרסאות נכשלה." }, { status: 500 });
  }
}

/**
 * - `restore` — { versionId, baseRevision, title, content }: הטקסט הנוכחי של העורך נשמר קודם כגרסה ('before_restore'),
 *   ואז הגרסה הופכת למסמך — בטרנזקציה אחת (restore_document_version ב-schema.sql).
 * - `snapshot` — { title, content }: שמירת העותק המקומי כגרסה ('conflict_copy'), בלי לגעת במסמך. משמש כשהמשתמש
 *   בוחר לטעון את הגרסה מהשרת אחרי התנגשות, כדי שמה שהקליד לא ילך לאיבוד.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return NextResponse.json({ error: "המסמך לא נמצא." }, { status: 404 });
    const auth = await requireUser();
    if (isFail(auth)) return auth.response;
    const { db, user } = auth;
    const body = await readBody(req);
    if (isFail(body)) return body.response;

    const title = parseTitle(body.title);
    if (isFail(title)) return title.response;
    const content = parseContent(body.content);
    if (isFail(content)) return content.response;

    if (body.action === "snapshot") {
      const { data, error } = await db.from("document_versions")
        .insert({ document_id: id, user_id: user.id, title, content, reason: "conflict_copy" })
        .select(VERSION_LIST_COLUMNS).single();
      // מסמך שאינו של המשתמש נחסם במדיניות ההוספה (RLS), ומגיע לכאן כשגיאה
      if (error) return NextResponse.json({ error: "שמירת העותק נכשלה." }, { status: 404 });
      return NextResponse.json({ version: data }, { status: 201 });
    }

    if (body.action !== "restore") return fail(400, "פעולה לא מוכרת.").response;
    if (!isUuid(body.versionId)) return NextResponse.json({ error: "הגרסה לא נמצאה." }, { status: 404 });
    const baseRevision = body.baseRevision;
    if (typeof baseRevision !== "number" || !Number.isInteger(baseRevision) || baseRevision < 1) return fail(400, "גרסת בסיס לא תקינה.").response;

    const { data, error } = await db.rpc("restore_document_version", {
      p_document_id: id,
      p_version_id: body.versionId,
      p_base_revision: baseRevision,
      p_title: title,
      p_content: content,
    });
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "הגרסה לא נמצאה." }, { status: 404 });
    if (data.conflict) {
      return NextResponse.json({ error: "המסמך עודכן במקום אחר.", code: "conflict", revision: data.revision }, { status: 409 });
    }
    return NextResponse.json({ revision: data.revision, updated_at: data.updated_at, title: data.title, content: data.content });
  } catch {
    return NextResponse.json({ error: "שחזור הגרסה נכשל." }, { status: 500 });
  }
}
