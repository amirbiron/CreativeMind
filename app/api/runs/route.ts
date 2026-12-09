import { NextRequest, NextResponse } from "next/server";
import { logAiError } from "@/lib/ai/model";
import { isUuid } from "@/lib/documents/server";
import { TEMPLATE_LABELS } from "@/lib/runs/plan";
import { RUN_STATUSES, type RunListItem, type RunStatusView } from "@/lib/runs/view";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * הריצות של המשתמש (שלב 7): GET ?projectId=<id> — של פרויקט אחד, לרשימה בעמוד הפרויקט; בלי projectId — מכל הפרויקטים, לעמוד
 * תבניות העבודה (app/workflows). רק של המשתמש (K12; ה-RLS אוכף גם הוא), החדשות קודם, עם שובר שוויון לפי id (U4), עד RUNS_LIST_LIMIT.
 * שדות מפורשים בלבד (RunListItem, K6).
 */

/** עשרים — הרבה מעבר למה שפרויקט מריץ היום; הרשימה מציגה את האחרונות, ואת הישנות אפשר לפתוח מהשיחה שבה נוצרו */
const RUNS_LIST_LIMIT = 20;

export async function GET(req: NextRequest) {
  try {
    const db = await createSupabaseServerClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    const projectId = req.nextUrl.searchParams.get("projectId");
    if (projectId !== null && !isUuid(projectId)) return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
    let query = db.from("workflow_runs").select("id, project_id, template, plan, status, created_at").eq("user_id", user.id);
    if (projectId) query = query.eq("project_id", projectId);
    const { data, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(RUNS_LIST_LIMIT);
    if (error) throw error;
    const runs: RunListItem[] = (data ?? []).map((row) => {
      const r = row as { id: unknown; project_id: unknown; template: unknown; plan: unknown; status: unknown; created_at: unknown };
      const plan = typeof r.plan === "object" && r.plan !== null ? (r.plan as { goal?: unknown }) : {};
      return {
        id: String(r.id),
        projectId: String(r.project_id),
        templateLabel: r.template === "deck_from_document" ? TEMPLATE_LABELS.deck_from_document : TEMPLATE_LABELS.launch,
        goal: typeof plan.goal === "string" ? plan.goal : "",
        status: (RUN_STATUSES as readonly string[]).includes(String(r.status)) ? (r.status as RunStatusView) : "failed",
        createdAt: String(r.created_at),
      };
    });
    return NextResponse.json({ runs });
  } catch (err) {
    logAiError("runs", "GET /api/runs", err);
    return NextResponse.json({ error: "טעינת הריצות נכשלה." }, { status: 500 });
  }
}
