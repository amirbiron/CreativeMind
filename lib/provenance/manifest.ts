/**
 * Context Manifest (D3 בארכיטקטורה המחוברת, ‏docs/CreativeMind-Connected-Architecture-v0.2.md): כשהמודל יוצר תוצר שנשמר, נרשמת
 * לצד התוצר רשימה של התוצרים הקיימים שנשלחו אליו כהקשר — איזה, באיזו גרסה, איזה hash למה שנשלח, ואילו חלקים. רישום היסטורי
 * שלא משתנה, וממנו ייגזרו בעתיד "נוצר מתוך" ו"המקור השתנה מאז" (hash שונה = השתנה). היום לא מוצג ממנו כלום — רק נאסף.
 *
 * קוד טהור, לשרת ולדפדפן: הדפדפן מחזיק את ה-manifest בין היצירה לשמירה ושולח אותו בשמירה, והשרת בודק אותו שוב (parseManifest
 * כאן, והבעלות ב-lib/provenance/build.ts). ה-hash עצמו מחושב רק בשרת (build.ts).
 *
 * **בלי כותרות ובלי תוכן:** רק מזהים, גרסה, hash ושמות חלקים. כך, כשתוצר מקור נמחק, שום תוכן שלו לא נשאר בתוצרים שנגזרו ממנו.
 */

/**
 * הסוגים שיש להם היום יצרן: brief — בריף הפרויקט (במצגת, בלוח סיפור ובתמונה, כשנבחר פרויקט); document — מסמך מהפרויקט (התבנית
 * "מצגת ממסמך" של הריצות, שלב 7 — החלטה של אמיר); storyboard — סצנה של לוח סיפור (בתמונת סצנה). סוגים יתווספו כשיהיו יצרנים
 */
export const MANIFEST_KINDS = ["brief", "document", "storyboard"] as const;
export type ManifestKind = (typeof MANIFEST_KINDS)[number];

export type ManifestEntry = {
  kind: ManifestKind;
  /** brief: מזהה הפרויקט; document: מזהה המסמך; storyboard: מזהה הסיפור */
  id: string;
  /** brief: ‏projects.brief_version; document: ‏documents.revision. לסיפור אין מונה גרסה, ולכן אין שדה */
  revision?: number;
  /** חובה: sha256 בהקסדצימלי של ה-JSON הקנוני של מה שנשלח בפועל — לא של כל התוצר */
  contentHash: string;
  /** brief: שמות השדות שנשלחו (רק הלא ריקים, בשמות של BRIEF_FIELDS); storyboard: [sceneId]. במסמך — אין: נשלח כולו */
  parts?: string[];
};
export type ContextManifest = { v: 1; entries: ManifestEntry[] };

/** תקרות לבדיקה של manifest שמגיע מהדפדפן — הרבה מעל מה שיצרן אמיתי בונה היום (עד שתי רשומות, ועד 6 חלקים) */
export const MAX_MANIFEST_ENTRIES = 20;
const MAX_PARTS = 24;
const MAX_PART_CHARS = 64;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH_RE = /^[0-9a-f]{64}$/;

/**
 * JSON קנוני: מפתחות ממוינים בכל רמה ובלי רווחים, כדי שאותו תוכן ייתן תמיד אותו hash — בלי קשר לסדר שבו האובייקט נבנה. מערכים
 * שומרים על הסדר שלהם (הסדר הוא חלק מהתוכן). מפתח שערכו undefined מושמט, כמו ב-JSON.stringify
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const out = JSON.stringify(value);
    if (out === undefined) throw new Error("canonicalJson: ערך שאין לו ייצוג ב-JSON");
    return out;
  }
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** רשומה אחת בצורה התקינה — נבנית מחדש מהשדות המוכרים בלבד; null כשאינה תקינה */
export function parseEntry(raw: unknown): ManifestEntry | null {
  if (!isRecord(raw)) return null;
  const { kind, id, revision, contentHash, parts } = raw;
  if (typeof kind !== "string" || !(MANIFEST_KINDS as readonly string[]).includes(kind)) return null;
  if (typeof id !== "string" || !UUID_RE.test(id)) return null;
  if (typeof contentHash !== "string" || !HASH_RE.test(contentHash)) return null;
  if (revision !== undefined && (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0)) return null;
  if (parts !== undefined && (!Array.isArray(parts) || parts.length > MAX_PARTS || !parts.every((p) => typeof p === "string" && p.length > 0 && p.length <= MAX_PART_CHARS))) return null;
  // אותו סדר מפתחות של ManifestEntry ושל היצרנים (lib/provenance/build.ts), כדי שרשומה שעברה בדיקה תיראה בדיוק כמו שנבנתה.
  // המזהה באותיות קטנות — הצורה שבה Postgres מחזיר uuid, וכך גם השוואת הבעלות ב-verifyManifest מול מה שהמסד החזיר
  return {
    kind: kind as ManifestKind, id: id.toLowerCase(),
    ...(revision !== undefined ? { revision: revision as number } : {}),
    contentHash,
    ...(parts !== undefined ? { parts: [...(parts as string[])] } : {}),
  };
}

/**
 * הצורה של manifest: ‏{ v: 1, entries: [...] }. צורה לא תקינה (לא אובייקט, גרסה אחרת, entries שאינו רשימה או ארוך מהתקרה) — null:
 * נזרק כולו. רשומה לא תקינה בתוך manifest תקין — נזרקת לבד, ונספרת ב-dropped (לשורת הלוג)
 */
export function parseManifest(raw: unknown): { manifest: ContextManifest; dropped: number } | null {
  if (!isRecord(raw) || raw.v !== 1 || !Array.isArray(raw.entries) || raw.entries.length > MAX_MANIFEST_ENTRIES) return null;
  const entries = raw.entries.map(parseEntry);
  const valid = entries.filter((e): e is ManifestEntry => e !== null);
  return { manifest: { v: 1, entries: valid }, dropped: entries.length - valid.length };
}
