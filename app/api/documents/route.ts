import { NextRequest, NextResponse } from "next/server";
import { createDocument } from "@/lib/documents/create";
import {
  DOCUMENT_LIST_COLUMNS, isFail, isUuid, parseContent, parseProject, parseTitle, readBody, requireUser,
} from "@/lib/documents/server";

export const runtime = "nodejs";

/** רשימת המסמכים של המשתמש, בלי התוכן. ?project=<id> מצמצם לפרויקט אחד (ספריית המסמכים של הפרויקט). */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireUser();
    if (isFail(auth)) return auth.response;
    const { db, user } = auth;
    const project = req.nextUrl.searchParams.get("project");
    if (project !== null && !isUuid(project)) return NextResponse.json({ error: "פרויקט לא תקין." }, { status: 400 });
    let query = db.from("documents").select(DOCUMENT_LIST_COLUMNS).eq("user_id", user.id);
    if (project) query = query.eq("project_id", project);
    // id אחרי updated_at: סדר יציב גם כששני מסמכים עודכנו באותו רגע
    const { data, error } = await query.order("updated_at", { ascending: false }).order("id", { ascending: false }).limit(200);
    if (error) throw error;
    return NextResponse.json({ documents: data ?? [] });
  } catch {
    return NextResponse.json({ error: "טעינת המסמכים נכשלה." }, { status: 500 });
  }
}

/** מסמך חדש: { title?, content?, projectId? } */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if (isFail(auth)) return auth.response;
    const { db, user } = auth;
    const body = await readBody(req);
    if (isFail(body)) return body.response;

    const title = parseTitle(body.title ?? "מסמך חדש");
    if (isFail(title)) return title.response;
    const content = parseContent(body.content ?? "");
    if (isFail(content)) return content.response;
    const projectId = await parseProject(db, user.id, body.projectId);
    if (isFail(projectId)) return projectId.response;

    // היצירה עצמה — lib/documents/create.ts, אותה פונקציה של הכלי save_document של ה-Copilot
    const data = await createDocument(db, user.id, { title, content, projectId });
    return NextResponse.json({ document: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "יצירת המסמך נכשלה." }, { status: 500 });
  }
}
