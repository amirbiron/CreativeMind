import { NextRequest, NextResponse } from "next/server";
import { logAiError } from "@/lib/ai/model";
import { isFail, readBody } from "@/lib/documents/server";
import { CREATIVE_PROFILE_MAX, loadCreativeProfile, parseCreativeProfile, saveCreativeProfile } from "@/lib/profile/creative";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * הפרופיל היצירתי בהגדרות (lib/profile/creative.ts): GET — הטקסט והגרסה; PUT {text, baseVersion} — שמירה רק אם baseVersion
 * היא הגרסה העדכנית. שמירה מעותק ישן (לשונית אחרת) לא דורסת: 409 עם הגרסה הנוכחית, והטקסט של המשתמש נשאר בטופס.
 * מחיקה — שמירה של טקסט ריק. טקסט ארוך מהתקרה נדחה (413), לא נחתך.
 */
export async function GET() {
  try {
    const db = await createSupabaseServerClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    return NextResponse.json(await loadCreativeProfile(db, user.id));
  } catch (err) {
    logAiError("account", "GET /api/account/creative-profile", err);
    return NextResponse.json({ error: "טעינת הפרופיל היצירתי נכשלה." }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const db = await createSupabaseServerClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    const body = await readBody(req);
    if (isFail(body)) return body.response;
    const base = body.baseVersion;
    if (typeof base !== "number" || !Number.isInteger(base) || base < 0) return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
    if (typeof body.text !== "string") return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
    const text = parseCreativeProfile(body.text);
    if (text === undefined) return NextResponse.json({ error: `הטקסט ארוך מדי (עד ${CREATIVE_PROFILE_MAX.toLocaleString("he-IL")} תווים).` }, { status: 413 });
    const saved = await saveCreativeProfile(db, base, text);
    if (saved.kind === "conflict") {
      return NextResponse.json({ error: "הפרופיל עודכן בינתיים בלשונית אחרת. הטקסט שלך נשאר כאן — אפשר לטעון את הגרסה העדכנית ולהשוות.", version: saved.version }, { status: 409 });
    }
    return NextResponse.json({ text, version: saved.version });
  } catch (err) {
    logAiError("account", "PUT /api/account/creative-profile", err);
    return NextResponse.json({ error: "השמירה נכשלה. נסו שוב." }, { status: 500 });
  }
}
