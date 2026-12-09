import { NextRequest, NextResponse } from "next/server";
import { logAiError } from "@/lib/ai/model";
import { isFail, isUuid, readBody } from "@/lib/documents/server";
import { parseBrief } from "@/lib/projects/brief";
import { loadProjectBrief, saveProjectBrief } from "@/lib/projects/brief-db";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * בריף הפרויקט (המפרט V2, "בריף הפרויקט"). ‏GET מחזיר את הבריף והגרסה; ‏PUT שומר את כל השדות יחד, עם הגרסה שנטענה.
 * אם הבריף נשמר בינתיים בלשונית אחרת, השמירה נדחית ב-409 עם הגרסה העדכנית — היא לא דורסת. פרויקט שאינו של המשתמש,
 * מחוק או לא קיים: 404, בלי להבדיל בין המקרים. ההגדרות (שדות, תקרה, בדיקה) ב-lib/projects/brief.ts.
 */

type Ctx = { params: Promise<{ id: string }> };

async function user() {
  const db = await createSupabaseServerClient();
  const { data: { user } } = await db.auth.getUser();
  return { db, user };
}

const log = (where: string, err: unknown) => logAiError("brief", where, err);

export async function GET(_: NextRequest, ctx: Ctx) {
  try {
    const { db, user: u } = await user();
    if (!u) return NextResponse.json({ error: "יש להתחבר כדי לראות את הבריף." }, { status: 401 });
    const stored = await loadProjectBrief(db, u.id, (await ctx.params).id);
    if (!stored) return NextResponse.json({ error: "הפרויקט לא נמצא." }, { status: 404 });
    return NextResponse.json({ brief: stored.brief, version: stored.version });
  } catch (err) {
    log("GET /api/projects/[id]/brief", err);
    return NextResponse.json({ error: "טעינת הבריף נכשלה." }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  try {
    const { db, user: u } = await user();
    if (!u) return NextResponse.json({ error: "יש להתחבר כדי לשמור את הבריף." }, { status: 401 });
    const body = await readBody(req);
    if (isFail(body)) return body.response;
    const version = body.version;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
      return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
    }
    const parsed = parseBrief(body.brief);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 });
    // הבעלות ופרויקט שאינו מחוק נבדקים בתוך save_project_brief (auth.uid()); כאן רק שהמזהה הוא UUID, כדי שמזהה שבור
    // יחזיר 404 ולא שגיאת מסד
    const { id } = await ctx.params;
    if (!isUuid(id)) return NextResponse.json({ error: "הפרויקט לא נמצא." }, { status: 404 });
    const result = await saveProjectBrief(db, id, version, parsed.brief);
    if (result.kind === "not_found") return NextResponse.json({ error: "הפרויקט לא נמצא." }, { status: 404 });
    if (result.kind === "conflict") {
      return NextResponse.json({ error: "הבריף השתנה בלשונית אחרת. טענו אותו מחדש לפני השמירה.", version: result.version }, { status: 409 });
    }
    return NextResponse.json({ brief: parsed.brief, version: result.version });
  } catch (err) {
    log("PUT /api/projects/[id]/brief", err);
    return NextResponse.json({ error: "שמירת הבריף נכשלה." }, { status: 500 });
  }
}
