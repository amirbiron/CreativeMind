import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reserveBudget, settleBudget, type BudgetKind, type BudgetRefusal } from "../../ai/budget.ts";
import { textCostMicros } from "../../ai/cost.ts";
import { aiUsage, logAiUsage, textRequest } from "../../ai/model.ts";
import type { ProjectContext } from "../../projects/context.ts";
import { projectContext } from "../../provenance/build.ts";
import type { DeckOutline } from "../deck-outline.ts";
import { JSON_OBJECT_FORMAT } from "../response-format.ts";
import { ART_DIRECTOR_ANSWER_TOKENS, artDirectorMessages, type DesignAsset } from "./art-director-prompt.ts";
import { slotKey } from "./assemble.ts";
import { buildDesign, buildFixCandidate, fixPreviousSlides, imageSlots } from "./design.ts";
import { isUuid } from "../../uuid.ts";
import { validateDirection } from "./direction.ts";
import { fontListForModel } from "./fonts.ts";
import { SLIDE_DESIGNER_ANSWER_TOKENS, slideDesignerFixMessages, slideDesignerMessages } from "./slide-designer-prompt.ts";
import type { DeckDesign, Direction, FixIssue } from "./types.ts";

/**
 * הכיוון האמנותי והעיצוב (Presentation Studio V2, שלב 2ב) — שתי הבקשות שבאות אחרי התוכן. היצירה היא שלוש בקשות קצרות מהדפדפן ולא
 * אחת של שתי דקות (החלטה של אמיר, 13.12.2026): תוכן (presentation-service.ts), כיוון (generateDirection) ועיצוב (generateDesign). קוד שרת.
 * לא שומר: הדפדפן מחזיק את הכיוון והעיצוב ושולח אותם בשמירה, והשמירה בודקת ומנקה אותם שוב (validateStoredDesign).
 *
 * מכסת המצגות נספרת ביצירת התוכן בלבד — זו מצגת אחת; התקציב נספר לכל קריאה, בסוג משלה (art_direction, ‏slide_design). הבריף של
 * הפרויקט נשלח לשניהם, והנכסים הזמינים (החלטה 4) — תמונות הפרויקט. יצירת תמונות חדשות לא כאן: היא דורשת אישור ותקציב.
 *
 * ערוצי הכשל, כמו בשירות המצגות: תקציב — ok: false עם קוד, להודעה משלו; תקלה במסד או במודל, או תשובה לא תקינה — זריקה.
 */

/** התיאור של תמונה כפי שהוא נשלח למודל: עד 300 תווים מההנחיה שהיא נוצרה ממנה. התמונות — 20 האחרונות בפרויקט */
const ASSET_DESCRIPTION_CHARS = 300;
const MAX_ASSETS = 20;

export type DesignInput = { deck: DeckOutline; audience: string; project: ProjectContext | null };
export type DirectionResult = { ok: true; direction: Direction; warnings: string[]; cost: number | null } | { ok: false; code: BudgetRefusal };
export type DesignResult = { ok: true; design: DeckDesign; warnings: string[]; cost: number | null } | { ok: false; code: BudgetRefusal };
export type FixResult = { ok: true; design: DeckDesign; replaced: string[]; cost: number | null } | { ok: false; code: BudgetRefusal };

/**
 * הנכסים שזמינים בפועל: התמונות של הפרויקט (assets מסוג image), של המשתמש ובפרויקט הזה (K12). בלי פרויקט — אין. התיאור — ההנחיה
 * שהתמונה נוצרה ממנה (metadata.prompt, ‏lib/studio/image-service.ts); תמונה בלי תיאור לא נשלחת, כי המעצב לא יודע מה יש בה
 */
export async function projectAssets(db: SupabaseClient, userId: string, projectId: string | null): Promise<DesignAsset[]> {
  if (!projectId) return [];
  const { data, error } = await db.from("assets").select("id, metadata")
    .eq("user_id", userId).eq("project_id", projectId).eq("asset_type", "image")
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(MAX_ASSETS);
  if (error) throw error;
  return (Array.isArray(data) ? data : []).flatMap((row: { id: unknown; metadata: unknown }) => {
    const prompt = typeof row.metadata === "object" && row.metadata !== null ? (row.metadata as Record<string, unknown>).prompt : undefined;
    return typeof row.id === "string" && typeof prompt === "string" && prompt.trim() ? [{ slot: row.id, subject_he: prompt.trim().slice(0, ASSET_DESCRIPTION_CHARS) }] : [];
  });
}

/**
 * הקישורים לתמונות שהעיצוב מציג (שלב 3א, ההרכבה): משבצת (מזהה הנכס) ← קישור חתום לשעה, כמו בעמוד התמונות (app/api/images). רק
 * המשבצות שמופיעות ב-HTML, ורק נכסים של המשתמש ובפרויקט הזה (K12) — משבצת אחרת לא מקבלת קישור, וההרכבה מסתירה אותה. בלי פרויקט —
 * אין. המפתחות לפי slotKey (אותיות קטנות), כמו בהרכבה. תקלה במסד או בחתימה — גם נתיב שנשלח לחתימה ולא חזר לו קישור — זריקה (הנתיב
 * מחזיר 500): תמונה שנעלמת בשקט הייתה נראית כמו משבצת שהמעצב המציא
 */
export async function designImages(db: SupabaseClient, userId: string, projectId: string | null, design: DeckDesign): Promise<Map<string, string>> {
  const slots = [...new Set(Object.values(design.slides).flatMap((s) => imageSlots(s.html)).map(slotKey))].filter(isUuid);
  if (!projectId || !slots.length) return new Map();
  const { data, error } = await db.from("assets").select("id, storage_path")
    .eq("user_id", userId).eq("project_id", projectId).eq("asset_type", "image").in("id", slots);
  if (error) throw error;
  const rows = (Array.isArray(data) ? data : []).filter((r: { id: unknown; storage_path: unknown }) => typeof r.id === "string" && typeof r.storage_path === "string") as { id: string; storage_path: string }[];
  if (!rows.length) return new Map();
  const signed = await db.storage.from("creative-assets").createSignedUrls(rows.map((r) => r.storage_path), 3600);
  if (signed.error) throw signed.error;
  const byPath = new Map((signed.data ?? []).flatMap((x) => (x.path && x.signedUrl ? [[x.path, x.signedUrl] as const] : [])));
  const unsigned = rows.filter((r) => !byPath.has(r.storage_path)).length;
  // בלי הנתיבים עצמם בהודעה: הם כוללים את מזהי המשתמש והפרויקט (K7)
  if (unsigned) throw new Error(`createSignedUrls: no signed URL for ${unsigned} of ${rows.length} images`);
  return new Map(rows.map((r) => [slotKey(r.id), byPath.get(r.storage_path) as string] as const));
}

// קריאה אחת למודל, עם התקציב שלה: הזמנה לפני, סגירה אחרי — גם כשהקריאה נכשלת (העלות נשארת בהערכה)
async function callJson(db: SupabaseClient, userId: string, kind: BudgetKind, answerTokens: number, messages: OpenAI.Chat.ChatCompletionMessageParam[], route: string):
  Promise<{ ok: true; content: string; cost: number | null } | { ok: false; code: BudgetRefusal }> {
  const reserved = await reserveBudget(db, userId, kind);
  if (!reserved.ok) return { ok: false, code: reserved.reason };
  const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  let cost: number | null = null;
  try {
    const result = await ai.chat.completions.create({ ...textRequest(answerTokens), response_format: JSON_OBJECT_FORMAT, messages });
    logAiUsage(route, result);
    cost = textCostMicros(aiUsage(result));
    return { ok: true, content: result.choices[0]?.message?.content ?? "", cost };
  } finally {
    await settleBudget(db, reserved.ticket, cost, route);
  }
}

function parseJson(content: string, what: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    throw new Error(`invalid ${what}: not JSON`);
  }
}

/** ה-Art Director: הכיוון האמנותי של המצגת, אחרי בדיקה (validateDirection). תשובה לא תקינה — זריקה, עם הבעיות (בלי תוכן) */
export async function generateDirection(db: SupabaseClient, userId: string, input: DesignInput, route: string): Promise<DirectionResult> {
  const { project } = await projectContext(db, userId, input.project, route);
  const assets = await projectAssets(db, userId, input.project?.id ?? null);
  const called = await callJson(db, userId, "art_direction", ART_DIRECTOR_ANSWER_TOKENS,
    artDirectorMessages({ deck: input.deck, audience: input.audience, project, assets, fonts: fontListForModel() }), route);
  if (!called.ok) return called;
  const checked = validateDirection(parseJson(called.content, "direction"));
  if (!checked.ok) throw new Error(`invalid direction: ${checked.problems.slice(0, 5).join("; ")}`);
  return { ok: true, direction: checked.direction, warnings: checked.warnings, cost: called.cost };
}

/**
 * ה-Slide Designer: העיצוב של כל השקופיות בקריאה אחת (כמו בשלב 2 של הניסוי), אחרי ניקוי (buildDesign). הכיוון כבר נבדק אצל הקורא
 * (validateDirection) — הוא מגיע מהדפדפן, מהבקשה הקודמת
 */
export async function generateDesign(db: SupabaseClient, userId: string, input: DesignInput & { direction: Direction }, route: string): Promise<DesignResult> {
  const assets = await projectAssets(db, userId, input.project?.id ?? null);
  const called = await callJson(db, userId, "slide_design", SLIDE_DESIGNER_ANSWER_TOKENS,
    slideDesignerMessages({ direction: input.direction, deck: input.deck, audience: input.audience, assets }), route);
  if (!called.ok) return called;
  const built = buildDesign(parseJson(called.content, "design"), input.deck, input.direction);
  return { ok: true, design: built.design, warnings: built.warnings, cost: called.cost };
}

/**
 * התיקון (שלב 3ב, החלטה 2): קריאה אחת ל-Slide Designer במצב תיקון, רק עם השקופיות שיש בהן פגם. בסוג התקציב של העיצוב (slide_design —
 * החלטה של אמיר: אותו תפקיד בעלות דומה, בלי שינוי במסד). מחזיר את המועמד (buildFixCandidate) — העיצוב הנוכחי, כשרק השקופיות שסומנו
 * מוחלפות; הקבלה שקופית אחרי שקופית היא בדפדפן, אחרי מדידה. הכיוון — מהעיצוב, שכבר נבדק (validateStoredDesign). שקופית שלא עוצבה
 * נשלחת בלי גרסה קודמת, והמעצב מעצב אותה מאפס
 */
export async function fixDesign(db: SupabaseClient, userId: string, input: DesignInput & { design: DeckDesign; issues: FixIssue[] }, route: string): Promise<FixResult> {
  const assets = await projectAssets(db, userId, input.project?.id ?? null);
  const called = await callJson(db, userId, "slide_design", SLIDE_DESIGNER_ANSWER_TOKENS, slideDesignerFixMessages({
    direction: input.design.direction, deck: input.deck, audience: input.audience, assets,
    previous: { css: input.design.css, slides: fixPreviousSlides(input.design, input.issues) }, issues: input.issues,
  }), route);
  if (!called.ok) return called;
  const built = buildFixCandidate(parseJson(called.content, "fix"), input.deck, input.design, input.issues.map((i) => i.slide_id));
  return { ok: true, design: built.design, replaced: built.replaced, cost: called.cost };
}
