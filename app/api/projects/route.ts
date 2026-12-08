import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return NextResponse.json({ error: "יש להתחבר כדי לצפות בפרויקטים." }, { status: 401 });

    const { data, error } = await supabase
      .from("projects")
      .select("id, title, description, project_type, status, created_at, updated_at")
      .eq("user_id", user.id).neq("status", "deleted").order("updated_at", { ascending: false });

    if (error) throw error;
    return NextResponse.json({ projects: data ?? [] });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "שגיאה בטעינת הפרויקטים." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return NextResponse.json({ error: "יש להתחבר כדי ליצור פרויקט." }, { status: 401 });

    const body = await request.json();
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) : "";
    const projectType = typeof body.project_type === "string" ? body.project_type : "general";

    if (!title) return NextResponse.json({ error: "יש להזין שם לפרויקט." }, { status: 400 });

    const allowedTypes = ["general", "writing", "image", "ideas", "presentation", "storyboard"];
    const { data, error } = await supabase
      .from("projects")
      .insert({ user_id: user.id, title, description, project_type: allowedTypes.includes(projectType) ? projectType : "general" })
      .select("id, title, description, project_type, status, created_at, updated_at")
      .single();

    if (error) throw error;
    return NextResponse.json({ project: data }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "שגיאה ביצירת הפרויקט." }, { status: 500 });
  }
}
