import type { SupabaseClient } from "@supabase/supabase-js";
import type { AddressForm } from "../ai/context.ts";

/**
 * צורת הפנייה של המשתמש (המפרט V2, "פרופיל המשתמש"): זכר, נקבה, או לא נבחר. נשמרת ב-profiles.address_form
 * (supabase/schema.sql), נערכת בהגדרות (app/api/account), ונשלחת ל-Copilot בהודעת ההקשר (lib/ai/context.ts).
 */

export const ADDRESS_FORMS = ["male", "female"] as const;

/** הערך מתוך בקשה: "male", ‏"female", או null (לא נבחר). כל ערך אחר — undefined, כלומר לא תקין */
export function parseAddressForm(value: unknown): AddressForm | null | undefined {
  if (value === null || value === "") return null;
  return typeof value === "string" && (ADDRESS_FORMS as readonly string[]).includes(value) ? (value as AddressForm) : undefined;
}

/**
 * צורת הפנייה של המשתמש המחובר, לשיחה עם ה-Copilot. **כשל בקריאה לא מפיל את השיחה:** הוא נרשם בלוג (log), והשיחה
 * ממשיכה בלשון ניטרלית, כמו כשלא נבחר כלום. הסיבה: זה פרט אופציונלי שמשפר את הניסוח, וכשל בו (למשל אם העמודה עוד לא
 * נוספה במסד) לא צריך לעצור את העוזר כולו. ערך לא מוכר במסד מטופל כמו "לא נבחר".
 */
export async function loadAddressForm(db: SupabaseClient, userId: string, log: (err: unknown) => void): Promise<AddressForm | null> {
  const { data, error } = await db.from("profiles").select("address_form").eq("id", userId).maybeSingle();
  if (error) {
    log(error);
    return null;
  }
  const value = (data as Record<string, unknown> | null)?.address_form;
  return parseAddressForm(value) ?? null;
}
