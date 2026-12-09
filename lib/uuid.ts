/**
 * מזהה UUID בצורה הקנונית (8-4-4-4-12 ספרות הקסדצימליות). קוד טהור, כדי שאפשר יהיה להשתמש בו גם מחוץ לנתיבי Next
 * ובבדיקות. מזהה לא תקין נבדק לפני שאילתה, כדי שמחרוזת שרירותית תחזיר "לא נמצא" ולא שגיאת Postgres
 * ("invalid input syntax for type uuid") שהופכת ל-500.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}
