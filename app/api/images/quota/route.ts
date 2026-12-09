import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/ai/admin";
import { logAiError } from "@/lib/ai/model";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * כמה תמונות נשארו היום (image_quota_remaining ב-supabase/schema.sql — אותם כללים של reserve_image_generation): בשביל כרטיס
 * האישור של generate_image ("נשארו X תמונות היום"). busy — נוצרה תמונה בשלוש הדקות האחרונות, ולכן יצירה עכשיו תיחסם.
 * התקציב היומי לפי עלות (lib/ai/budget.ts) לא נספר כאן: הוא נבדק בזמן היצירה. אדמין (lib/ai/admin.ts) לא עובר דרך מכסת התמונות,
 * ולכן מקבל unlimited במקום ספירה — אחרת הכרטיס היה אומר לו שהיצירה "משתמשת באחת מהן".
 */
export async function GET() {
  try {
    const db = await createSupabaseServerClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    if (isAdmin(user.id)) return NextResponse.json({ unlimited: true });
    const { data, error } = await db.rpc("image_quota_remaining");
    if (error) throw error;
    const d = data as { remaining?: unknown; busy?: unknown } | null;
    // תשובה בצורה לא צפויה היא תקלה, ולא "נשארו 0" (K11)
    if (!d || typeof d.remaining !== "number" || !Number.isInteger(d.remaining) || d.remaining < 0 || typeof d.busy !== "boolean") {
      throw new Error("image_quota_remaining החזירה תשובה לא צפויה");
    }
    return NextResponse.json({ remaining: d.remaining, busy: d.busy });
  } catch (err) {
    logAiError("images", "GET /api/images/quota", err);
    return NextResponse.json({ error: "לא הצלחנו לבדוק את המכסה." }, { status: 500 });
  }
}
