import type { SupabaseClient } from "@supabase/supabase-js";
import { BUDGET_MESSAGES } from "../ai/budget-messages.ts";
import { MAX_CHAT_PROMPT_CHARS } from "../ai/chat-config.ts";
import type { ChatMessageWire } from "../ai/chat-events.ts";
import type { ChosenIdea } from "../ai/context.ts";
import { logAiError, textModel } from "../ai/model.ts";
import { charCount } from "../documents/limits.ts";
import { loadAddressForm } from "../profile/address.ts";
import { creativeProfileOrEmpty } from "../profile/creative.ts";
import { EMPTY_BRIEF } from "../projects/brief.ts";
import { storedBriefOrNull } from "../projects/brief-db.ts";
import { projectForModel, type ProjectContext } from "../projects/context.ts";
import { callJsonModel } from "../runs/model-call.ts";
import { isUuid } from "../uuid.ts";
import { inspirationContext, type InspirationContextInput, type PastIdea } from "./context.ts";
import { pickDirection } from "./directions.ts";
import { IDEA_COLUMNS, ideaView, inspirationAnswerText, inspirationPromptText, parseInspiration, type IdeaView } from "./ideas.ts";
import { INSPIRATION_ANSWER_TOKENS, inspirationSystemPrompt, type InspirationMode } from "./prompt.ts";

/**
 * תור השראה — הלחיצה על "תן לי השראה" (או על "עוד מהכיוון הזה"), מקצה לקצה. נקרא משני הנתיבים: שיחה בעמוד הבית
 * (app/api/conversations/[id]/inspire) ושיחה בפרויקט (app/api/workspace/[id], ‏action "inspire"). **רק לשרת.**
 *
 * הסדר: בדיקת הקלט; איסוף ההקשר (צורת פנייה, פרופיל יצירתי, בפרויקט — הבריף ו-5 הפריטים האחרונים, ההצעות האחרונות באותו מקום,
 * "לא בכיוון", והרעיון של "עוד מהכיוון הזה"); אילוץ אקראי; קריאה אחת למודל במצב JSON, דרך התקציב היומי (callJsonModel);
 * בדיקת התשובה (parseInspiration); ושמירה אחת ואטומית של ההודעות והרעיונות (save_inspiration_turn).
 *
 * "המקום" — מסך הבית (project_id ריק) או פרויקט אחד. ההצעות האחרונות, "לא בכיוון" והרעיון של "עוד מהכיוון הזה" נלקחים רק
 * מאותו מקום, כדי שרעיון מפרויקט אחד לא יחסום כיוון בפרויקט אחר.
 *
 * ערוצי הכשל: תשובה עם סטטוס והודעה בעברית למשתמש (קלט לא תקין, רעיון שלא נמצא, תקציב, תשובה לא תקינה של המודל, שיחה
 * שלא נמצאה); תקלה במודל או במסד — נזרקת, והנתיב רושם ומחזיר 500.
 */

/** כמה הצעות אחרונות נשלחות כ"כבר הוצע" — 5, כמו שג'נספארק כתב */
export const ALREADY_SUGGESTED_COUNT = 5;
/** כמה רעיונות שסומנו "לא בכיוון" נשלחים */
export const NOT_INTERESTED_COUNT = 5;
/** כמה פריטים מהפרויקט נשלחים (ג'נספארק: 3–5) */
export const PROJECT_ITEMS_COUNT = 5;

export type InspirationResult =
  | { status: 200; body: { messages: ChatMessageWire[]; ideas: IdeaView[] } }
  | { status: 400 | 404 | 413 | 429 | 502; body: { error: string } };

const fail = (status: 400 | 404 | 413 | 429 | 502, error: string): InspirationResult => ({ status, body: { error } });

type Scope = { project: ProjectContext | null };
/** רעיונות של המשתמש באותו מקום: בפרויקט — אותו פרויקט; במסך הבית — בלי פרויקט */
function ideasInScope(db: SupabaseClient, userId: string, scope: Scope, columns: string) {
  const q = db.from("ideas").select(columns).eq("user_id", userId);
  return scope.project ? q.eq("project_id", scope.project.id) : q.is("project_id", null);
}

const pastIdea = (r: Record<string, unknown>): PastIdea => ({
  title: String(r.title), tags: { domain: String(r.domain), medium: String(r.medium), emotion: String(r.emotion) },
});

/**
 * רשימה מהמסד, או רשימה ריקה כשהקריאה נכשלה. **כשל לא עוצר את ההשראה**: הוא נרשם בלוג, והרעיונות נוצרים בלי החלק הזה של
 * ההקשר — עדיף רעיונות שאולי חוזרים על עצמם מאשר שום רעיון
 */
async function listOrEmpty<T>(what: string, route: string, run: () => PromiseLike<{ data: unknown; error: unknown }>, map: (r: Record<string, unknown>) => T): Promise<T[]> {
  const { data, error } = await run();
  if (error) {
    logAiError("ai", `${route} (${what})`, error);
    return [];
  }
  return Array.isArray(data) ? (data as Record<string, unknown>[]).map(map) : [];
}

/** 5 הפריטים האחרונים בפרויקט — סוג ושם. לתמונה אין שם, ולכן תחילת התיאור שלה (80 תווים, לא בייטים) */
async function recentProjectItems(db: SupabaseClient, userId: string, projectId: string, route: string) {
  const n = PROJECT_ITEMS_COUNT;
  const [docs, decks, stories, images] = await Promise.all([
    listOrEmpty("documents", route, () => db.from("documents").select("title, updated_at").eq("user_id", userId).eq("project_id", projectId).order("updated_at", { ascending: false }).order("id").limit(n),
      (r) => ({ type: "document", title: String(r.title), at: String(r.updated_at) })),
    listOrEmpty("presentations", route, () => db.from("presentations").select("title, updated_at").eq("user_id", userId).eq("project_id", projectId).order("updated_at", { ascending: false }).order("id").limit(n),
      (r) => ({ type: "presentation", title: String(r.title), at: String(r.updated_at) })),
    listOrEmpty("storyboards", route, () => db.from("storyboards").select("title, updated_at").eq("user_id", userId).eq("project_id", projectId).order("updated_at", { ascending: false }).order("id").limit(n),
      (r) => ({ type: "storyboard", title: String(r.title), at: String(r.updated_at) })),
    listOrEmpty("images", route, () => db.from("assets").select("metadata, created_at").eq("user_id", userId).eq("project_id", projectId).eq("asset_type", "image").order("created_at", { ascending: false }).order("id").limit(n),
      (r) => {
        const meta = typeof r.metadata === "object" && r.metadata !== null ? (r.metadata as Record<string, unknown>) : {};
        const prompt = typeof meta.prompt === "string" ? meta.prompt : "";
        return { type: "image", title: Array.from(prompt).slice(0, 80).join(""), at: String(r.created_at) };
      }),
  ]);
  // פריט בלי שם (תמונה בלי תיאור) לא אומר למודל כלום, ולכן לא נשלח
  return [...docs, ...decks, ...stories, ...images]
    .filter((i) => i.title.trim())
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, n)
    .map(({ type, title }) => ({ type, title }));
}

export async function runInspirationTurn(opts: {
  db: SupabaseClient;
  userId: string;
  route: string;
  conversationId: string;
  /** במסך הבית null; בפרויקט — הפרויקט, אחרי בדיקת בעלות (loadOwnedProject) */
  project: ProjectContext | null;
  /** הגוף של הבקשה, כמו שהגיע */
  body: Record<string, unknown>;
  /** בדיקות בלבד: מקור האקראיות של האילוץ */
  random?: () => number;
}): Promise<InspirationResult> {
  const { db, userId, route, project } = opts;
  const scope: Scope = { project };
  const mode: InspirationMode = project ? "project" : "home";

  // הקלט: טקסט מהתיבה (אופציונלי) ומזהה של "עוד מהכיוון הזה" (אופציונלי). טיפוס לפני כל שימוש (U3)
  const moment = opts.body.moment === undefined || opts.body.moment === null ? "" : opts.body.moment;
  if (typeof moment !== "string") return fail(400, "בקשה לא תקינה.");
  if (charCount(moment) > MAX_CHAT_PROMPT_CHARS) return fail(413, `ההודעה ארוכה מדי (עד ${MAX_CHAT_PROMPT_CHARS.toLocaleString("he-IL")} תווים).`);
  const moreLike = opts.body.moreLike === undefined || opts.body.moreLike === null ? null : opts.body.moreLike;
  if (moreLike !== null && !isUuid(moreLike)) return fail(400, "בקשה לא תקינה.");

  let liked: PastIdea | null = null;
  if (moreLike) {
    const { data, error } = await ideasInScope(db, userId, scope, "id, title, domain, medium, emotion").eq("id", moreLike).maybeSingle();
    if (error) throw error;
    if (!data) return fail(404, "הרעיון לא נמצא.");
    liked = pastIdea(data as unknown as Record<string, unknown>);
    // המשוב נשמר עוד לפני הקריאה למודל: המשתמש לחץ, וזה נכון גם אם הקריאה תיכשל. כשל בשמירה לא עוצר את התור — נרשם בלוג
    const { error: fbError } = await db.from("ideas").update({ feedback: "more" }).eq("id", moreLike).eq("user_id", userId);
    if (fbError) logAiError("ai", `${route} (feedback)`, fbError);
  }

  const [addressForm, profile, stored, items, alreadySuggested, notInterested] = await Promise.all([
    loadAddressForm(db, userId, (err) => logAiError("ai", `${route} (address_form)`, err)),
    creativeProfileOrEmpty(db, userId, (err) => logAiError("ai", `${route} (creative profile)`, err)),
    project ? storedBriefOrNull(db, userId, project.id, (err) => logAiError("ai", `${route} (brief)`, err)) : Promise.resolve(null),
    project ? recentProjectItems(db, userId, project.id, route) : Promise.resolve([]),
    // השורות של אותה לחיצה נוצרות באותו רגע: הסדר בתוך לחיצה לפי position, ו-id כשובר שוויון אחרון (U4)
    listOrEmpty("already suggested", route, () => ideasInScope(db, userId, scope, "title, domain, medium, emotion")
      .order("created_at", { ascending: false }).order("position", { ascending: false }).order("id").limit(ALREADY_SUGGESTED_COUNT), pastIdea),
    listOrEmpty("not interested", route, () => ideasInScope(db, userId, scope, "title, domain, medium, emotion").eq("feedback", "less")
      .order("created_at", { ascending: false }).order("position", { ascending: false }).order("id").limit(NOT_INTERESTED_COUNT), pastIdea),
  ]);

  const contextInput: InspirationContextInput = {
    addressForm,
    profile,
    project: project ? { ...projectForModel(project, stored?.brief ?? EMPTY_BRIEF), recent_items: items } : null,
    alreadySuggested,
    moment,
    direction: pickDirection(opts.random),
    liked,
    notInterested,
  };
  const prompt = inspirationPromptText({ moment: moment.trim(), moreLikeTitle: liked?.title ?? null });
  const called = await callJsonModel(db, userId, {
    kind: "inspiration", answerTokens: INSPIRATION_ANSWER_TOKENS, route,
    messages: inspirationMessages(mode, contextInput, prompt),
  });
  if (!called.ok) return fail(429, BUDGET_MESSAGES[called.reason]);
  const reply = parseInspiration(called.content, called.finishReason, mode);
  if (!reply.ok) {
    // הסיבה טכנית בלבד, בלי תוכן (K7)
    console.error(`[ai] ${route}: ההשראה לא תקינה (${reply.reason})`);
    return fail(502, "לא הצלחנו להציע רעיונות הפעם. נסו שוב.");
  }

  const { data, error } = await db.rpc("save_inspiration_turn", {
    p_conversation_id: opts.conversationId,
    p_prompt: prompt,
    p_answer: inspirationAnswerText(reply.ideas, reply.question),
    p_model: textModel(),
    p_title: Array.from(prompt.replace(/\s+/g, " ")).slice(0, 80).join(""),
    p_question: reply.question,
    p_ideas: reply.ideas,
  });
  if (error) throw error;
  if (!data) return fail(404, "השיחה לא נמצאה.");
  const saved = data as { messages?: unknown; ideas?: unknown };
  const messages = Array.isArray(saved.messages) ? (saved.messages as ChatMessageWire[]).map((m) => ({ ...m, id: String(m.id) })) : [];
  const ideas = Array.isArray(saved.ideas) ? saved.ideas.map(ideaView).filter((v): v is IdeaView => v !== null) : [];
  // השמירה הצליחה רק אם חזרו שתי ההודעות ושלושת הרעיונות; אחרת זו תשובה שלא מוכיחה כלום (K11)
  if (messages.length !== 2 || ideas.length !== 3) throw new Error("save_inspiration_turn: unexpected reply");
  return { status: 200, body: { messages, ideas } };
}

/** ההודעות למודל: הוראות המערכת, הודעת הנתונים, והודעת המשתמש כמו שהיא נשמרת בשיחה. מקום אחד לנתיבים ולערכת הבדיקות */
export function inspirationMessages(mode: InspirationMode, context: InspirationContextInput, prompt: string) {
  return [
    { role: "system" as const, content: inspirationSystemPrompt(mode).text },
    { role: "user" as const, content: inspirationContext(context) },
    { role: "user" as const, content: prompt },
  ];
}

/**
 * "בוא נתחיל" (החלטה של אמיר, 15.12.2026): המזהה של הרעיון בגוף הבקשה של תור בשיחה (ideaId). בלי השדה — null, תור רגיל;
 * שדה שאינו UUID — "invalid", והנתיב מחזיר 400 (טיפוס לפני שימוש, U3)
 */
export function chosenIdeaId(value: unknown): string | null | "invalid" {
  if (value === undefined || value === null) return null;
  return isUuid(value) ? value : "invalid";
}

/**
 * הרעיון של "בוא נתחיל", מהמסד — ולא מהטקסט שהדפדפן שלח: הוא נשלח למודל כנתון מאומת (<chosen_idea>, ‏lib/ai/context.ts).
 * רק של המשתמש (K12). בשיחה של פרויקט — רק מאותו פרויקט, כמו "עוד מהכיוון הזה"; בעמוד הבית ("any") — מכל מקום, כי "בוא נתחיל"
 * מהמדף פותח את הבית גם לרעיון מפרויקט (docs/ai-and-chat.md, "הנחות שלי"). null — לא נמצא; שגיאת מסד או שורה בצורה לא צפויה — זריקה
 */
export async function loadChosenIdea(db: SupabaseClient, userId: string, ideaId: string, place: { project: ProjectContext } | "any"): Promise<ChosenIdea | null> {
  const columns = "title, pitch, why_you, first_step";
  const query = place === "any" ? db.from("ideas").select(columns).eq("user_id", userId) : ideasInScope(db, userId, { project: place.project }, columns);
  const { data, error } = await query.eq("id", ideaId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const r = data as unknown as Record<string, unknown>;
  // העמודות not null במסד (supabase/schema.sql); טיפוס לפני שימוש בכל זאת, ושורה אחרת היא תקלה ולא "לא נמצא"
  if (typeof r.title !== "string" || typeof r.pitch !== "string" || typeof r.why_you !== "string" || typeof r.first_step !== "string") {
    throw new Error("loadChosenIdea: unexpected row");
  }
  return { title: r.title, pitch: r.pitch, whyYou: r.why_you, firstStep: r.first_step };
}

/** הרעיונות של ההודעות שמוצגות, לפי ההודעה — בשביל טעינת שיחה. רק של המשתמש (K12) */
export async function loadIdeasForMessages(db: SupabaseClient, userId: string, messageIds: readonly string[]): Promise<IdeaView[]> {
  if (!messageIds.length) return [];
  const { data, error } = await db.from("ideas").select(IDEA_COLUMNS).eq("user_id", userId).in("message_id", messageIds as string[])
    .order("created_at").order("position");
  if (error) throw error;
  return (data ?? []).map(ideaView).filter((v): v is IdeaView => v !== null);
}
