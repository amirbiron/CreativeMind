import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MAX_CONTENT_CHARS, MAX_TITLE_CHARS, charCount } from "./limits.ts";

/**
 * עזרים משותפים לנתיבי ה-API של המסמכים: זיהוי משתמש, קריאת גוף הבקשה ובדיקת השדות.
 * כל שאילתה מסוננת גם לפי user_id, ובנוסף ה-RLS במסד אוכף את אותו דבר.
 */

// העמודות שיוצאות ללקוח — במפורש, ולא שורה שלמה מהמסד
export const DOCUMENT_LIST_COLUMNS = "id, title, project_id, created_at, updated_at";
export const DOCUMENT_COLUMNS = "id, title, content, project_id, revision, created_at, updated_at";
export const VERSION_LIST_COLUMNS = "id, title, reason, created_at";

/**
 * תקרה לגוף הבקשה, לפני שקוראים אותו. תוכן מקסימלי של 200,000 תווים, כשכל תו עד 4 בייטים ב-UTF-8, הוא 800KB,
 * ועוד הכותרת ומעטפת ה-JSON. תקרה לשדה אינה תחליף לתקרת גוף: בלי זו, גוף ענק היה נקרא כולו לפני הבדיקה.
 */
const MAX_BODY_BYTES = 1_200_000;

type Fail = { response: NextResponse };

export function fail(status: number, error: string, extra?: Record<string, unknown>): Fail {
  return { response: NextResponse.json({ error, ...extra }, { status }) };
}

export async function requireUser(): Promise<{ db: SupabaseClient; user: User } | Fail> {
  const db = await createSupabaseServerClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return fail(401, "יש להתחבר כדי לעבוד על מסמכים.");
  return { db, user };
}

export async function readBody(req: NextRequest): Promise<Record<string, unknown> | Fail> {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) return fail(413, "הבקשה גדולה מדי.");
  const body: unknown = await req.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) return fail(400, "בקשה לא תקינה.");
  return body as Record<string, unknown>;
}

export function isFail(value: unknown): value is Fail {
  return typeof value === "object" && value !== null && "response" in value;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** כותרת: מחרוזת שאחרי trim יש בה 1–200 תווים. מעל התקרה — סירוב, לא חיתוך. */
export function parseTitle(value: unknown): string | Fail {
  if (typeof value !== "string") return fail(400, "שם המסמך חסר.");
  const title = value.trim();
  if (!title) return fail(400, "צריך לתת למסמך שם.");
  if (charCount(title) > MAX_TITLE_CHARS) return fail(413, `שם המסמך ארוך מדי (עד ${MAX_TITLE_CHARS} תווים).`, { code: "title_too_long" });
  return title;
}

/** תוכן: מחרוזת של עד 200,000 תווים. מעל התקרה — סירוב עם קוד משלו, כדי שהעורך יסביר מה קרה. */
export function parseContent(value: unknown): string | Fail {
  if (typeof value !== "string") return fail(400, "תוכן המסמך חסר.");
  if (charCount(value) > MAX_CONTENT_CHARS) {
    return fail(413, `המסמך ארוך מדי לשמירה (עד ${MAX_CONTENT_CHARS.toLocaleString("he-IL")} תווים).`, { code: "content_too_long" });
  }
  return value;
}

/** מזהה פרויקט: null, או פרויקט קיים של המשתמש (שלא נמחק). */
export async function parseProject(db: SupabaseClient, userId: string, value: unknown): Promise<string | null | Fail> {
  if (value === null || value === undefined || value === "") return null;
  if (!isUuid(value)) return fail(400, "פרויקט לא תקין.");
  const { data, error } = await db.from("projects").select("id").eq("id", value).eq("user_id", userId).neq("status", "deleted").maybeSingle();
  if (error) throw error;
  if (!data) return fail(404, "הפרויקט לא נמצא.");
  return data.id as string;
}
