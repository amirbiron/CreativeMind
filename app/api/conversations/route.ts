import { NextResponse } from "next/server";
import { CONVERSATION_LIST_COLUMNS, logChatError } from "@/lib/ai/chat";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * השיחות של עמוד הבית: שיחות של המשתמש שלא שייכות לפרויקט (project_id ריק). שיחות של פרויקט עוברות דרך
 * app/api/workspace/[id]. שני המסלולים משתמשים באותו מנוע שיחה (lib/ai/chat.ts).
 */

/** כמה שיחות מוצגות ברשימה בסרגל הצד */
const LIST_LIMIT = 20;

export async function GET() {
  try {
    const db = await createSupabaseServerClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "יש להתחבר כדי לראות שיחות." }, { status: 401 });
    const { data, error } = await db.from("conversations").select(CONVERSATION_LIST_COLUMNS)
      .eq("user_id", user.id).is("project_id", null)
      .order("updated_at", { ascending: false }).limit(LIST_LIMIT);
    if (error) throw error;
    return NextResponse.json({ conversations: data });
  } catch (err) {
    logChatError("GET /api/conversations", err);
    return NextResponse.json({ error: "טעינת השיחות נכשלה." }, { status: 500 });
  }
}

/** שיחה חדשה, ריקה. הדפדפן יוצר אותה רק כשנשלחת ההודעה הראשונה, כדי שלא יצטברו שיחות ריקות. */
export async function POST() {
  try {
    const db = await createSupabaseServerClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "יש להתחבר כדי לשוחח עם העוזר." }, { status: 401 });
    const { data, error } = await db.from("conversations")
      .insert({ user_id: user.id, project_id: null, title: "שיחה חדשה" })
      .select(CONVERSATION_LIST_COLUMNS).single();
    if (error) throw error;
    return NextResponse.json({ conversation: data });
  } catch (err) {
    logChatError("POST /api/conversations", err);
    return NextResponse.json({ error: "פתיחת השיחה נכשלה." }, { status: 500 });
  }
}
