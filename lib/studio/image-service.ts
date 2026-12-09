import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAiError } from "../ai/model.ts";
import { briefOrEmpty } from "../projects/brief-db.ts";
import { projectForModel, type ProjectContext } from "../projects/context.ts";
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
 * הסדר: המכסה של התמונות (reserve_image_generation) והמכסה הכללית — לפני כל קריאה; מוח התמונות (lib/studio/image-prompt.ts)
 * — ואם הוא נכשל, התיאור המקורי עם הערה; המחולל; העלאה ל-Storage; ושורה ב-assets עם התיאור, הסגנון, היחס, הגודל וההנחיה.
 *
 * ערוצי הכשל: מצבים שיש להם הודעה משלהם למשתמש (מכסה, כשל של הספק) חוזרים כ-ok: false עם קוד; תקלה במסד או באחסון נזרקת,
 * כמו שהייתה בנתיב. הקלט כבר נבדק אצל הקורא: תיאור עד 4,000 תווים, סגנון ויחס מהרשימות, ופרויקט של המשתמש או null.
 */

export type ImageCreateInput = { description: string; style: ImageStyle; ratio: ImageRatio; project: ProjectContext | null };

export type ImageCreateResult =
  | { ok: true; assetId: string; warnings: string[] }
  | { ok: false; code: ImageFailureCode };

/** route — שם הקורא, לשורות הלוג (למשל "POST /api/images" או "proposal generate_image") */
export async function createImageAsset(db: SupabaseClient, userId: string, input: ImageCreateInput, route: string): Promise<ImageCreateResult> {
  const { data: allowed, error: quotaError } = await db.rpc("reserve_image_generation");
  if (quotaError) throw quotaError;
  if (!allowed) return { ok: false, code: "image_quota" };
  const { data: globalAllowed, error: globalError } = await db.rpc("reserve_global_ai");
  if (globalError) throw globalError;
  if (!globalAllowed) return { ok: false, code: "global_quota" };

  const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const engineered = await engineeredPrompt(ai, db, userId, input, route);
  const warnings = engineered ? [] : [IMAGE_FALLBACK_NOTE];
  const request = imageGenerationBody({ prompt: engineered ?? fallbackImagePrompt(input.description, input.style), ratio: input.ratio });
  // אותו שרת של המוח (ai.baseURL), כדי ש-OPENAI_BASE_URL יחול גם כאן (lib/studio/image.ts, imageGenerationsUrl)
  const response = await fetch(imageGenerationsUrl(ai.baseURL), {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) {
    console.error(`[ai] ${route}: images/generations החזיר ${response.status}`);
    return { ok: false, code: "provider_failed" };
  }
  const result = await response.json();
  const encoded = result?.data?.[0]?.b64_json;
  if (typeof encoded !== "string") throw new Error("missing image");

  const name = crypto.randomUUID() + ".png";
  const path = userId + "/" + name;
  const { error: uploadError } = await db.storage.from("creative-assets").upload(path, Buffer.from(encoded, "base64"), { contentType: "image/png", upsert: false });
  if (uploadError) throw uploadError;
  const metadata = { prompt: input.description, style: input.style, ratio: input.ratio, size: request.size, ...(engineered ? { engineered_prompt: engineered } : {}) };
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
  return { ok: true, assetId: String((asset as { id: unknown }).id), warnings };
}

/**
 * ההנחיה של מוח התמונות, או null כשצריך לחזור לתיאור המקורי. כל סיבה לחזרה נרשמת בלוג — בלי התיאור ובלי ההנחיה (K7) —
 * כי בלי זה הכשל נראה למשתמש רק כהערה, ואין ממנו עקבות בשרת.
 */
async function engineeredPrompt(ai: OpenAI, db: SupabaseClient, userId: string, input: ImageCreateInput, route: string): Promise<string | null> {
  const model = imageModel();
  const profile = imageProviderProfile(model);
  if (!profile) {
    console.error(`[ai] ${route}: אין פרופיל ספק למודל ${model} — התמונה נוצרת מהתיאור המקורי`);
    return null;
  }
  // הפרויקט עם הבריף; כשל בקריאת הבריף נרשם בלוג, והמוח עובד בלעדיו (briefOrEmpty)
  const project = input.project && projectForModel(input.project, await briefOrEmpty(db, userId, input.project.id, (err) => logAiError("brief", route, err)));
  const result = await engineerImagePrompt(ai, { description: input.description, style: input.style, ratio: input.ratio, project, model, profile },
    `${route} (engineer)`, (err) => logAiError("ai", `${route} (engineer)`, err));
  if (!result.ok) {
    console.error(`[ai] ${route}: ההנחיה של המוח לא התקבלה (${result.reason}) — התמונה נוצרת מהתיאור המקורי`);
    return null;
  }
  return result.prompt;
}
