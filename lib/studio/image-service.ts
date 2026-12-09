import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAdmin } from "../ai/admin.ts";
import { reserveBudget, settleBudget } from "../ai/budget.ts";
import { imageCostMicros, imageUsage, sumCosts } from "../ai/cost.ts";
import { logAiError } from "../ai/model.ts";
import type { ProjectContext, ProjectForModel } from "../projects/context.ts";
import { projectContext, sceneEntry } from "../provenance/build.ts";
import type { ContextManifest, ManifestEntry } from "../provenance/manifest.ts";
import { isScene } from "./storyboard.ts";
import {
  fallbackImagePrompt, imageGenerationBody, imageGenerationsUrl, imageModel, imageProviderProfile,
  type ImageFailureCode, type ImageRatio, type ImageStyle,
} from "./image.ts";
import { IMAGE_FALLBACK_NOTE, engineerImagePrompt } from "./image-prompt.ts";

/**
 * יצירת תמונה ושמירתה — מקום אחד לסטודיו התמונות (app/api/images) ולכלי generate_image של ה-Copilot (lib/ai/tools), כדי
 * ששניהם יעברו את אותן מכסות, אותו מוח תמונות ואותה שמירה ("השתמש בשירותי הדומיין הקיימים" — Copilot-Master-Specification,
 * סעיף 6). עד שלב 6 הקוד הזה ישב בתוך הנתיב.
 *
 * הסדר: המכסה של התמונות (reserve_image_generation; אדמין לא עובר דרכה) והתקציב היומי לפי עלות (lib/ai/budget.ts) — לפני כל
 * קריאה; התקציב נסגר בסוף לפי העלות של שתי הקריאות, המוח והמחולל; מוח התמונות (lib/studio/image-prompt.ts)
 * — ואם הוא נכשל, התיאור המקורי עם הערה; המחולל; העלאה ל-Storage; ושורה ב-assets עם התיאור, הסגנון, היחס, הגודל וההנחיה.
 *
 * ערוצי הכשל: מצבים שיש להם הודעה משלהם למשתמש (מכסה, כשל של הספק — כולל כשל חיבור ותשובה בלי תמונה, generateImage) חוזרים
 * כ-ok: false עם קוד; תקלה במסד או באחסון נזרקת, כמו שהייתה בנתיב. הקלט כבר נבדק אצל הקורא: תיאור עד 4,000 תווים, סגנון ויחס מהרשימות, ופרויקט של המשתמש או null.
 */

/**
 * source — תמונת סצנה מלוח סיפור (D3): מזהה הסצנה (D1), ומזהה הסיפור כשהוא כבר נשמר (null — עוד לא נשמר). רק הסטודיו של לוחות
 * הסיפור שולח את זה; תמונה מהגלריה, מה-Copilot או מריצה — בלי
 */
export type ImageCreateInput = {
  description: string; style: ImageStyle; ratio: ImageRatio; project: ProjectContext | null;
  source?: { storyboardId: string | null; sceneId: string };
};

/** cost — העלות של שתי הקריאות (המוח והמחולל) במיליוניות דולר, כשהיא ידועה (לשורת השלב בריצה; התקציב כבר נסגר כאן) */
export type ImageCreateResult =
  | { ok: true; assetId: string; warnings: string[]; cost: number | null }
  | { ok: false; code: ImageFailureCode };

/** route — שם הקורא, לשורות הלוג (למשל "POST /api/images" או "proposal generate_image") */
export async function createImageAsset(db: SupabaseClient, userId: string, input: ImageCreateInput, route: string): Promise<ImageCreateResult> {
  // רשומת הסצנה — לפני המכסה: קריאה זולה מהמסד, ותקלה בה לא צריכה לנצל תמונה מהמכסה
  const scene = await sceneSourceEntry(db, userId, input);
  if (!isAdmin(userId)) {
    const { data: allowed, error: quotaError } = await db.rpc("reserve_image_generation");
    if (quotaError) throw quotaError;
    if (!allowed) return { ok: false, code: "image_quota" };
  }
  const reserved = await reserveBudget(db, userId, "image");
  if (!reserved.ok) return { ok: false, code: reserved.reason === "user" ? "budget" : "global_quota" };

  const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  // העלויות של הקריאות (המוח, המחולל); מה שלא ידוע נשאר null, ואז נשארת ההערכה (sumCosts, ‏settleBudget)
  const costs: (number | null)[] = [];
  let engineered: string | null;
  let request: ReturnType<typeof imageGenerationBody>;
  let encoded: string | null;
  let context: Awaited<ReturnType<typeof projectContext>>;
  try {
    // הפרויקט כפי שהוא נשלח למוח התמונות, ורשומת הבריף שלו — מאותה קריאה (D3). בתוך ה-try, כדי שהתקציב ייסגר גם אם היא נכשלת
    context = await projectContext(db, userId, input.project, route);
    engineered = await engineeredPrompt(ai, input, context.project, route, costs);
    request = imageGenerationBody({ prompt: engineered ?? fallbackImagePrompt(input.description, input.style), ratio: input.ratio });
    const generated = await generateImage(ai, request, route);
    costs.push(generated.cost);
    encoded = generated.encoded;
  } finally {
    await settleBudget(db, reserved.ticket, sumCosts(costs), route);
  }
  const warnings = engineered ? [] : [IMAGE_FALLBACK_NOTE];
  if (encoded === null) return { ok: false, code: "provider_failed" };

  const name = crypto.randomUUID() + ".png";
  const path = userId + "/" + name;
  const { error: uploadError } = await db.storage.from("creative-assets").upload(path, Buffer.from(encoded, "base64"), { contentType: "image/png", upsert: false });
  if (uploadError) throw uploadError;
  // ה-manifest (D3): הבריף — רק כשההנחיה של המוח שימשה ליצירה (בחזרה לתיאור המקורי הבריף לא השפיע על התמונה); הסצנה — כשהתמונה
  // נוצרה מהתיאור החזותי שלה, בכל מקרה. scene_id — החיבור לסצנה בעורך, גם כשאין רשומה (הסיפור עוד לא נשמר, או שהסצנה שונה במסד)
  const manifest: ContextManifest = { v: 1, entries: [...(engineered ? context.entries : []), ...(scene ? [scene] : [])] };
  const metadata = {
    prompt: input.description, style: input.style, ratio: input.ratio, size: request.size, ...(engineered ? { engineered_prompt: engineered } : {}),
    ...(input.source ? { scene_id: input.source.sceneId } : {}), manifest,
  };
  const { data: asset, error: insertError } = await db.from("assets")
    .insert({ user_id: userId, project_id: input.project?.id ?? null, asset_type: "image", storage_path: path, file_name: name, mime_type: "image/png", metadata })
    .select("id")
    .single();
  if (insertError) {
    // השמירה במסד נכשלה: מוחקים את הקובץ שהועלה, כדי שלא יישאר קובץ בלי שורה. כשל במחיקה עצמה נרשם — הוא לא מחליף את השגיאה המקורית
    const { error: removeError } = await db.storage.from("creative-assets").remove([path]);
    if (removeError) logAiError("ai", `${route} (cleanup)`, removeError);
    throw insertError;
  }
  return { ok: true, assetId: String((asset as { id: unknown }).id), warnings, cost: sumCosts(costs) };
}

/**
 * הקריאה לספק התמונות: התמונה ב-base64, או null כשהספק לא סיפק תמונה — סטטוס שגיאה, כשל חיבור (למשל ECONNREFUSED), חריגה
 * מהזמן (3 דקות), גוף שאינו JSON, או תשובה בלי תמונה. בכל המקרים האלה עוד לא נשמר כלום, ולכן הם ערוץ אחד: provider_failed
 * (הכרטיס של ה-Copilot משתחרר ואפשר לנסות שוב; בסטודיו — 502 עם ההודעה של הספק). תקלות באחסון ובמסד, אחרי הקריאה, נשארות
 * בערוץ החריגות. כל כשל נרשם בלוג עם הסיבה, בלי ההנחיה (K7). ‏fetch זורק TypeError בכשל רשת, ו-TimeoutError כשה-signal של
 * AbortSignal.timeout פג (Node 22, ‏undici)
 *
 * העלות (בשביל התקציב): מה-usage שבתשובה, לפי המחירון (lib/ai/cost.ts). כשאין תשובה תקינה מהספק — כשל חיבור, חריגה מהזמן,
 * סטטוס שגיאה — העלות לא ידועה (null): ייתכן שהבקשה עובדה ושולמה, ולכן לא מניחים אפס
 */
async function generateImage(ai: OpenAI, request: ReturnType<typeof imageGenerationBody>, route: string): Promise<{ encoded: string | null; cost: number | null }> {
  let response: Response;
  try {
    // אותו שרת של המוח (ai.baseURL), כדי ש-OPENAI_BASE_URL יחול גם כאן (lib/studio/image.ts, imageGenerationsUrl)
    response = await fetch(imageGenerationsUrl(ai.baseURL), {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (err) {
    const cause = err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : "";
    console.error(`[ai] ${route}: images/generations לא ענה — ${err instanceof Error ? err.name : "שגיאה"}${cause}`);
    return { encoded: null, cost: null };
  }
  if (!response.ok) {
    console.error(`[ai] ${route}: images/generations החזיר ${response.status}`);
    return { encoded: null, cost: null };
  }
  const result: unknown = await response.json().catch(() => undefined);
  const usage = imageUsage(request.model, result);
  const cost = usage ? imageCostMicros(usage) : null;
  const first = typeof result === "object" && result !== null && Array.isArray((result as { data?: unknown }).data) ? (result as { data: unknown[] }).data[0] : undefined;
  const encoded = typeof first === "object" && first !== null ? (first as { b64_json?: unknown }).b64_json : undefined;
  if (typeof encoded !== "string" || !encoded) {
    console.error(`[ai] ${route}: images/generations החזיר תשובה בלי תמונה`);
    return { encoded: null, cost };
  }
  return { encoded, cost };
}

/**
 * ההנחיה של מוח התמונות, או null כשצריך לחזור לתיאור המקורי. כל סיבה לחזרה נרשמת בלוג — בלי התיאור ובלי ההנחיה (K7) —
 * כי בלי זה הכשל נראה למשתמש רק כהערה, ואין ממנו עקבות בשרת. העלות של הקריאה למוח, כשהייתה, נוספת ל-costs (התקציב).
 */
async function engineeredPrompt(ai: OpenAI, input: ImageCreateInput, project: ProjectForModel | null, route: string, costs: (number | null)[]): Promise<string | null> {
  const model = imageModel();
  const profile = imageProviderProfile(model);
  if (!profile) {
    console.error(`[ai] ${route}: אין פרופיל ספק למודל ${model} — התמונה נוצרת מהתיאור המקורי`);
    return null;
  }
  // הפרויקט עם הבריף (projectContext, אצל הקורא); כשל בקריאת הבריף נרשם בלוג שם, והמוח עובד בלעדיו
  const { result, cost } = await engineerImagePrompt(ai, { description: input.description, style: input.style, ratio: input.ratio, project, model, profile },
    `${route} (engineer)`, (err) => logAiError("ai", `${route} (engineer)`, err));
  costs.push(cost);
  if (!result.ok) {
    console.error(`[ai] ${route}: ההנחיה של המוח לא התקבלה (${result.reason}) — התמונה נוצרת מהתיאור המקורי`);
    return null;
  }
  return result.prompt;
}

/**
 * רשומת הסצנה של תמונת סצנה (D3): הסיפור שמור ושל המשתמש, הסצנה קיימת בו, והתיאור החזותי שלה במסד זהה למה שנשלח עכשיו. בכל מקרה
 * אחר — הסיפור עוד לא נשמר, של משתמש אחר, הסצנה לא נמצאה, או שהמשתמש ערך ולא שמר — אין רשומה, והתמונה נשמרת כמו תמיד. ה-hash
 * מחושב מהסצנה ששמורה במסד, לא ממה שהדפדפן שלח
 */
async function sceneSourceEntry(db: SupabaseClient, userId: string, input: ImageCreateInput): Promise<ManifestEntry | null> {
  const storyboardId = input.source?.storyboardId;
  if (!input.source || !storyboardId) return null;
  const { data, error } = await db.from("storyboards").select("scenes").eq("id", storyboardId).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  const scenes = (data as { scenes?: unknown } | null)?.scenes;
  if (!Array.isArray(scenes)) return null;
  const stored = scenes.find((s) => isScene(s) && s.id === input.source?.sceneId);
  if (!stored || !isScene(stored) || stored.visual !== input.description) return null;
  return sceneEntry(storyboardId, input.source.sceneId, stored.visual);
}
