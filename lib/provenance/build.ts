import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAiError } from "../ai/model.ts";
import { BRIEF_FIELDS, EMPTY_BRIEF } from "../projects/brief.ts";
import { storedBriefOrNull, type StoredBrief } from "../projects/brief-db.ts";
import { projectForModel, type ProjectContext, type ProjectForModel } from "../projects/context.ts";
import { canonicalJson, parseManifest, type ContextManifest, type ManifestEntry, type ManifestKind } from "./manifest.ts";

/**
 * בניית ה-Context Manifest (D3) ובדיקתו — קוד שרת. הכלל: הרשומה נבנית **מאותו אובייקט שנשלח למודל**, ולא משאילתה נפרדת שעלולה
 * להחזיר משהו אחר. לכן projectContext מחזירה יחד את הפרויקט כפי שהוא נשלח ואת רשומת הבריף שלו, מאותה קריאה של הבריף (כולל
 * הגרסה), וכל נתיב שבונה הקשר עם פרויקט — המצגות, לוחות הסיפור ומוח התמונות — קורא לה.
 */

/** sha256 בהקסדצימלי של ה-JSON הקנוני של הערך */
export function contentHash(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

/**
 * רשומת הבריף, ממה שנשלח בפועל: sent — שדה ה-brief של הפרויקט כפי שנשלח למודל (projectForModel), ‏stored — הבריף והגרסה מאותה
 * קריאה. בלי בריף שנטען (שגיאה — ונשלח בריף ריק), או כשאף שדה לא מולא (לא נשלח כלום מהבריף) — אין רשומה
 */
export function briefEntry(projectId: string, stored: StoredBrief | null, sent: Record<string, string> | undefined): ManifestEntry | null {
  if (!stored || !sent || !Object.keys(sent).length) return null;
  return {
    kind: "brief", id: projectId, revision: stored.version, contentHash: contentHash(sent),
    // אותו סינון של briefForModel (lib/projects/brief.ts): רק השדות שמולאו — בשמות הפנימיים, שלא משתנים
    parts: BRIEF_FIELDS.filter((f) => stored.brief[f].trim()),
  };
}

/** רשומת מסמך מקור (מצגת ממסמך בריצה): ה-hash על מה שנשלח כ-source_document — הכותרת והתוכן — והגרסה של המסמך */
export function documentEntry(doc: { id: string; revision: number; title: string; content: string }): ManifestEntry {
  return { kind: "document", id: doc.id, revision: doc.revision, contentHash: contentHash({ title: doc.title, content: doc.content }) };
}

/**
 * רשומת סצנה (תמונת סצנה מלוח סיפור): למודל נשלח רק התיאור החזותי של הסצנה, ולכן ה-hash עליו בלבד (החלטה של אמיר) — תיקון
 * בדיאלוג או בכותרת לא יסמן בעתיד את התמונה כמיושנת. parts — מזהה הסצנה (D1)
 */
export function sceneEntry(storyboardId: string, sceneId: string, visual: string): ManifestEntry {
  return { kind: "storyboard", id: storyboardId, contentHash: contentHash({ visual }), parts: [sceneId] };
}

/**
 * הפרויקט כפי שהוא נשלח למודל (כותרת, תיאור והבריף שמולא), ורשומת הבריף שלו — מאותה קריאה. כשל בקריאת הבריף נרשם בלוג, והמודל
 * מקבל את הפרויקט בלי בריף (כמו briefOrEmpty), בלי רשומה. בלי פרויקט — שום דבר
 */
export async function projectContext(db: SupabaseClient, userId: string, project: ProjectContext | null, route: string): Promise<{ project: ProjectForModel | null; entries: ManifestEntry[] }> {
  if (!project) return { project: null, entries: [] };
  const stored = await storedBriefOrNull(db, userId, project.id, (err) => logAiError("brief", route, err));
  const forModel = projectForModel(project, stored?.brief ?? EMPTY_BRIEF);
  const entry = briefEntry(project.id, stored, forModel.brief);
  return { project: forModel, entries: entry ? [entry] : [] };
}

const TABLE: Readonly<Record<ManifestKind, string>> = { brief: "projects", document: "documents", storyboard: "storyboards" };

/**
 * manifest שהגיע מהדפדפן בשמירה (המצגות ולוחות הסיפור מחזירים אותו ביצירה, והדפדפן שולח אותו עם השמירה): הצורה (parseManifest),
 * סוגים שמותרים לתוצר הזה בלבד, וכל מזהה הוא תוצר של המשתמש (K12) — פרויקט שלא נמחק, מסמך או סיפור. רשומה שלא עוברת נזרקת, והשמירה
 * ממשיכה; צורה לא תקינה — null, ואז לא נשמר כלום ממנו. מה שנזרק נרשם בלוג — מספרים וסוגים בלבד, בלי מזהים
 */
export async function verifyManifest(db: SupabaseClient, userId: string, raw: unknown, allowed: readonly ManifestKind[], route: string): Promise<ContextManifest | null> {
  const parsed = parseManifest(raw);
  if (!parsed) {
    console.warn(`[provenance] ${route}: manifest בצורה לא תקינה — לא נשמר`);
    return null;
  }
  const dropped: string[] = parsed.dropped ? [`${parsed.dropped} בצורה לא תקינה`] : [];
  const kept: ManifestEntry[] = [];
  const candidates = parsed.manifest.entries.filter((e) => {
    if (allowed.includes(e.kind)) return true;
    dropped.push(`סוג ${e.kind} לא שייך לתוצר הזה`);
    return false;
  });
  for (const kind of allowed) {
    const ids = [...new Set(candidates.filter((e) => e.kind === kind).map((e) => e.id))];
    if (!ids.length) continue;
    let query = db.from(TABLE[kind]).select("id").eq("user_id", userId).in("id", ids);
    if (kind === "brief") query = query.neq("status", "deleted");
    const { data, error } = await query;
    if (error) throw error;
    const owned = new Set((data ?? []).map((r) => String((r as { id: unknown }).id)));
    for (const e of candidates.filter((x) => x.kind === kind)) {
      if (owned.has(e.id)) kept.push(e);
      else dropped.push(`${kind} שלא של המשתמש`);
    }
  }
  if (dropped.length) console.warn(`[provenance] ${route}: רשומות שנזרקו מה-manifest: ${dropped.join("; ")}`);
  // הסדר המקורי של הרשומות נשמר
  return { v: 1, entries: parsed.manifest.entries.filter((e) => kept.includes(e)) };
}
