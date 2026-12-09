import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../../uuid.ts";
import type { ProposalStatus, ProposalView } from "../chat-events.ts";
import {
  PARSE, STUDIO_PATHS, TOOL_LEVEL, canonicalArgs, isProposalTool, proposalDetails, proposalLabel,
  type ProposalTool, type ToolArgs,
} from "./catalog.ts";

/**
 * הצעות הפעולה במסד (supabase/schema.sql, ‏action_proposals והפונקציות שלה) — קוד שרת. יצירה, קישור להודעה, טעינה לתצוגה,
 * ואישור / דחייה. הבעלות נאכפת במסד (RLS והפונקציות בודקות auth.uid()), וגם כאן כל שאילתה מסוננת לפי המשתמש (K12).
 */

/**
 * תוקף של הצעה: 24 שעות. **הנחה שלי** — המפרט אומר שאישור נקשר "לתוקף", בלי מספר. כרטיס בשיחה של אתמול עוד אפשר לאשר;
 * בשיחה של לפני שבוע — לא (התקרה במסד: 7 ימים).
 */
export const PROPOSAL_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * הצעה שנתקעה ב-executing יותר מזה (השרת נפל באמצע הביצוע) מוצגת כ"לא ידוע" — ולא כ"בביצוע" לנצח. היא לא מבוצעת שוב:
 * "פעולה חיצונית שתוצאתה לא ידועה אינה נשלחת שוב אוטומטית" (Copilot-Master-Specification, סעיף 5). עשר דקות — יותר
 * מהזמן הארוך ביותר של ביצוע (יצירת תמונה: עד דקה למוח ועד 3 דקות למחולל).
 */
export const STUCK_AFTER_MS = 10 * 60 * 1000;

export type ProposalDto = ProposalView;

export function argsHash(args: unknown): string {
  return createHash("sha256").update(canonicalArgs(args)).digest("hex");
}

const COLUMNS = "id, tool, args, args_hash, status, message_id, project_id, result, error_code, expires_at, decided_at, created_at";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * הקישור לתוצאה — רק נתיב בתוך האתר (מסמך, הגלריה, סטודיו). השורה נכתבת דרך finish_action_proposal, ומשתמש יכול לקרוא לה
 * בעצמו על הצעה שהוא עצמו תפס; הכרטיס מציג את הקישור, ולכן כתובת חיצונית או javascript: לא עוברות. ההשוואה לפי מבנה ולא
 * לפי קידומת (K16): פירוק עם כתובת בסיס מדומה, ו-origin זהה לבסיס — אחרת "//evil.com" ו-"/\\evil.com" היו נראים כנתיב.
 * ואחרי הפירוק בודקים גם את הנתיב שיוצא: הנרמול מסיר מקטעי נקודה, כך ש-"/.//evil.com" או "/a/..//evil.com" נשארים באותו
 * origin אבל יוצאים כ-"//evil.com" — וכתובת כזו בקישור היא כתובת חיצונית (protocol-relative). נבדק ב-Node 22
 */
const INTERNAL_BASE = "https://internal.invalid";
export function internalPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/")) return null;
  try {
    const url = new URL(value, INTERNAL_BASE);
    const path = url.pathname + url.search + url.hash;
    return url.origin === INTERNAL_BASE && !path.startsWith("//") ? path : null;
  } catch {
    // כתובת שלא מתפרקת היא לא נתיב שאפשר להציג; היא לא מגיעה מהקוד שלנו (studioUrl, execute.ts)
    return null;
  }
}

/** שורה מהמסד → DTO. שורה בצורה לא צפויה (כלי לא מוכר, פרמטרים שלא עוברים בדיקה) — null, ולא מוצגת */
export function toDto(row: Record<string, unknown>, now = Date.now()): ProposalDto | null {
  const tool = row.tool;
  if (!isProposalTool(tool)) return null;
  const parsed = PARSE[tool](row.args);
  if (!parsed.ok) return null;
  const result = isRecord(row.result) ? row.result : {};
  let status = String(row.status) as ProposalStatus;
  const decidedAt = typeof row.decided_at === "string" ? Date.parse(row.decided_at) : NaN;
  if (status === "executing" && Number.isFinite(decidedAt) && now - decidedAt > STUCK_AFTER_MS) status = "unknown";
  // הצעה שפג תוקפה עוד לפני שמישהו ניסה לאשר אותה: המסד מסמן expired רק בניסיון אישור, והתצוגה לא מחכה לזה
  const expiresAt = String(row.expires_at);
  if (status === "pending" && Date.parse(expiresAt) <= now) status = "expired";
  return {
    id: String(row.id),
    tool,
    level: TOOL_LEVEL[tool],
    label: proposalLabel(tool, parsed.args as ToolArgs[typeof tool]),
    details: proposalDetails(tool, parsed.args as ToolArgs[typeof tool]),
    argsHash: String(row.args_hash),
    status,
    messageId: typeof row.message_id === "string" ? row.message_id : null,
    url: status === "done" ? internalPath(result.url) : null,
    warnings: Array.isArray(result.warnings) ? result.warnings.filter((w): w is string => typeof w === "string") : [],
    errorCode: typeof row.error_code === "string" ? row.error_code : null,
    expiresAt,
    ...planOutcome(tool, status, result),
  };
}

/**
 * התוצאה של propose_plan שבוצע, מתוך result (execute.ts): הסטטוס, השאלות או הסיבה, ומזהה הצעת run_workflow. ערך בצורה לא צפויה
 * מושמט, ולא מוצג (U3) — השורה נכתבת דרך finish_action_proposal, שמשתמש יכול לקרוא לה בעצמו על הצעה שהוא תפס
 */
function planOutcome(tool: ProposalTool, status: ProposalStatus, result: Record<string, unknown>): Pick<ProposalDto, "planStatus" | "notes" | "nextProposalId"> {
  const none = { planStatus: null, notes: [], nextProposalId: null };
  if (tool !== "propose_plan" || status !== "done") return none;
  const strings = (v: unknown) => (Array.isArray(v) ? v : [v]).filter((s): s is string => typeof s === "string" && s.trim() !== "");
  switch (result.plan_status) {
    case "ready": return { planStatus: "ready", notes: [], nextProposalId: isUuid(result.next_proposal_id) ? result.next_proposal_id : null };
    case "blocked": return { planStatus: "blocked", notes: strings(result.questions), nextProposalId: null };
    case "no_template": return { planStatus: "no_template", notes: strings(result.reason), nextProposalId: null };
    default: return none;
  }
}

/**
 * יוצר הצעה פתוחה. args — הפרמטרים **כפי שהמודל שלח אותם**, אחרי שעברו PARSE: זו הצורה שנשמרת, וכל מי שקורא את ההצעה
 * (התצוגה ב-toDto, הביצוע ב-execute.ts, הטופס הממולא של open_studio) גוזר ממנה את הצורה המעובדת דרך אותו PARSE. כך יש
 * בודק אחד ולא שניים: בצורה המעובדת השמות שונים (text ← topic, ‏key_message ← message), והיא לא עוברת את PARSE שוב.
 * ה-hash של האישור מחושב מאותם פרמטרים שמורים. serverContext — מה שהשרת קבע ולא המודל (למשל הגרסה של הבריף שהעוזר ראה).
 * messageId — רק להצעת המשך שנוצרת אחרי שהתור כבר נשמר (run_workflow מאישור של propose_plan): ההצעה נוצרת כבר מקושרת להודעה,
 * בכתיבה אחת. הצעה מאמצע תור נוצרת בלי הודעה ומקושרת כשהתור נשמר (attachProposals).
 * הבעלות, השיחה, הפרויקט וההודעה נבדקים במדיניות של הטבלה; שגיאת מסד נזרקת.
 */
export async function createProposal(db: SupabaseClient, input: {
  userId: string; conversationId: string; projectId: string | null; tool: ProposalTool; args: Record<string, unknown>; serverContext?: Record<string, unknown>;
  messageId?: string | null;
}): Promise<ProposalDto> {
  // הגנה על החוזה: מה שנשמר חייב לעבור PARSE, אחרת ההצעה לא תוצג ולא תבוצע
  if (!PARSE[input.tool](input.args).ok) throw new Error("createProposal: הפרמטרים לא עוברים בדיקה");
  const { data, error } = await db.from("action_proposals").insert({
    user_id: input.userId,
    conversation_id: input.conversationId,
    project_id: input.projectId,
    tool: input.tool,
    args: input.args,
    args_hash: argsHash(input.args),
    server_context: input.serverContext ?? {},
    expires_at: new Date(Date.now() + PROPOSAL_TTL_MS).toISOString(),
    message_id: input.messageId ?? null,
  }).select(COLUMNS).single();
  if (error) throw error;
  const dto = toDto(data as Record<string, unknown>);
  if (!dto) throw new Error("action_proposals: השורה שנוצרה לא עברה בדיקה");
  return dto;
}

/** מקשר את ההצעות של תור להודעת העוזר שנשמרה. מחזיר כמה קושרו; שגיאה נזרקת */
export async function attachProposals(db: SupabaseClient, ids: readonly string[], messageId: string): Promise<number> {
  if (!ids.length) return 0;
  const { data, error } = await db.rpc("attach_action_proposals", { p_ids: ids, p_message_id: messageId });
  if (error) throw error;
  return typeof data === "number" ? data : 0;
}

/**
 * אילו מההצעות מקושרות בפועל להודעה — קריאה חוזרת של המצב במסד, אחרי שהקישור נכשל או החזיר פחות מהמבוקש: חריגה מהקריאה ל-RPC
 * לא אומרת שהעדכון לא נכנס (התשובה יכולה ללכת לאיבוד אחרי ה-commit), ולכן לא מנחשים — קוראים. שגיאת מסד נזרקת
 */
export async function linkedProposalIds(db: SupabaseClient, userId: string, conversationId: string, ids: readonly string[], messageId: string): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { data, error } = await db.from("action_proposals").select("id")
    .eq("conversation_id", conversationId).eq("user_id", userId).eq("message_id", messageId).in("id", [...ids]);
  if (error) throw error;
  return new Set((data ?? []).map((row) => String((row as { id: unknown }).id)));
}

/**
 * כמה מזהי הודעות בכל שאילתה. המזהים נשלחים ב-URL (‏in.(...) של PostgREST), ו-100 מזהים הם כ-3,700 תווים — רחוק מתקרות
 * האורך המקובלות של שורת בקשה (8KB), גם עם שאר הפרמטרים
 */
const MESSAGE_IDS_PER_QUERY = 100;

/**
 * ההצעות של ההודעות שמוצגות — לתצוגה כשהשיחה נטענת. לפי מזהי ההודעות שהדף קיבל (loadMessages ב-lib/ai/chat.ts מחזיר את 500
 * האחרונות), ולא "ההצעות הראשונות בשיחה": בשיחה ארוכה תקרה על ההצעות עצמן הייתה משמיטה דווקא את הכרטיסים של ההודעות האחרונות.
 * בכמה שאילתות כשיש הרבה הודעות (MESSAGE_IDS_PER_QUERY). מהישנה לחדשה. שגיאת מסד נזרקת.
 */
export async function loadProposalsForMessages(db: SupabaseClient, userId: string, conversationId: string, messageIds: readonly string[]): Promise<ProposalDto[]> {
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < messageIds.length; i += MESSAGE_IDS_PER_QUERY) {
    const { data, error } = await db.from("action_proposals").select(COLUMNS)
      .eq("conversation_id", conversationId).eq("user_id", userId).in("message_id", messageIds.slice(i, i + MESSAGE_IDS_PER_QUERY))
      .order("created_at", { ascending: true }).order("id", { ascending: true });
    if (error) throw error;
    rows.push(...((data ?? []) as Record<string, unknown>[]));
  }
  // בין שאילתות הסדר לא מובטח — ממיינים את כולן יחד לפי אותו מפתח (U4: tiebreaker על id)
  rows.sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || String(a.id).localeCompare(String(b.id)));
  return rows.map((row) => toDto(row)).filter((d): d is ProposalDto => d !== null);
}

export type RecentAction = { tool: string; label: string; status: ProposalStatus };

/**
 * הפעולות האחרונות בשיחה, בשביל הודעת ההקשר של ה-Copilot (lib/ai/context.ts): מה הוצע ומה קרה לזה, כנתון מאומת — כדי
 * שבתור הבא העוזר ידע שהמסמך נשמר או שההצעה נדחתה, ולא יחזור עליה או יטען שבוצעה כשלא. רק הצעות שקושרו להודעה — אותן
 * הצעות שהמשתמש רואה בשיחה (loadProposalsForMessages). הצעה של תור שלא נשמר (שגיאה או ביטול באמצע) לא מוצגת למשתמש,
 * ולכן גם לא נמסרת לעוזר כ"ממתינה". מהישנה לחדשה. שגיאת מסד נזרקת.
 */
export async function recentActions(db: SupabaseClient, userId: string, conversationId: string, limit = 5): Promise<RecentAction[]> {
  const { data, error } = await db.from("action_proposals").select(COLUMNS)
    .eq("conversation_id", conversationId).eq("user_id", userId).not("message_id", "is", null)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []).map((row) => toDto(row as Record<string, unknown>)).filter((d): d is ProposalDto => d !== null)
    .reverse().map((d) => ({ tool: d.tool, label: d.label, status: d.status }));
}

/**
 * הפעולות האחרונות בשביל נתיב שיחה. **כשל בקריאה לא מפיל את התור:** הוא עובר ל-onError (הלוג של הנתיב), והעוזר עונה בלי
 * התגית — כמו עם הבריף (briefOrEmpty). המחיר: בתור הזה העוזר לא יודע מה קרה להצעות קודמות, וכרטיס ההצעה עצמו נשאר המקור
 * לסטטוס בממשק.
 */
export async function recentActionsOrEmpty(db: SupabaseClient, userId: string, conversationId: string, onError: (err: unknown) => void): Promise<RecentAction[]> {
  try {
    return await recentActions(db, userId, conversationId);
  } catch (err) {
    onError(err);
    return [];
  }
}

/**
 * הצעה אחת של המשתמש: view — לתצוגה (מה שיוצא לדפדפן), args — הפרמטרים הגולמיים, לשרת בלבד (למשל לטופס הממולא של
 * open_studio, אחרי PARSE), ו-projectId — הפרויקט של השיחה שבה ההצעה נוצרה. null — לא קיימת, לא של המשתמש, או בצורה שלא
 * עוברת בדיקה
 */
export async function loadProposal(db: SupabaseClient, userId: string, id: unknown): Promise<{ view: ProposalDto; args: unknown; projectId: string | null } | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await db.from("action_proposals").select(COLUMNS).eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const view = toDto(row);
  return view ? { view, args: row.args, projectId: typeof row.project_id === "string" ? row.project_id : null } : null;
}

export type ClaimResult =
  /** execToken — טוקן הביצוע, שרק איתו אפשר לסיים או לשחרר את ההצעה (finishProposal, ‏releaseProposal). לא יוצא לדפדפן */
  | { kind: "claimed"; tool: ProposalTool; args: unknown; serverContext: Record<string, unknown>; projectId: string | null; conversationId: string; execToken: string }
  | { kind: "not_claimed"; status: ProposalStatus; mismatch: boolean }
  | { kind: "not_found" };

/** אישור: claim_action_proposal. תשובה בצורה לא צפויה נזרקת, ולא מתפרשת כהצלחה (K11) */
export async function claimProposal(db: SupabaseClient, id: string, hash: string): Promise<ClaimResult> {
  const { data, error } = await db.rpc("claim_action_proposal", { p_id: id, p_args_hash: hash });
  if (error) throw error;
  if (data === null) return { kind: "not_found" };
  if (!isRecord(data) || typeof data.claimed !== "boolean") throw new Error("claim_action_proposal החזירה תשובה לא צפויה");
  if (!data.claimed) return { kind: "not_claimed", status: String(data.status) as ProposalStatus, mismatch: data.mismatch === true };
  if (!isProposalTool(data.tool) || typeof data.conversation_id !== "string" || !isUuid(data.exec_token)) throw new Error("claim_action_proposal החזירה תשובה לא צפויה");
  return {
    kind: "claimed", tool: data.tool, args: data.args, execToken: data.exec_token,
    serverContext: isRecord(data.server_context) ? data.server_context : {},
    projectId: typeof data.project_id === "string" ? data.project_id : null,
    conversationId: data.conversation_id,
  };
}

/** סיום ביצוע, עם טוקן הביצוע מ-claim. false — השורה לא הייתה ב-executing של המשתמש עם הטוקן הזה; שגיאה נזרקת */
export async function finishProposal(db: SupabaseClient, id: string, execToken: string, outcome: { ok: true; result: Record<string, unknown> } | { ok: false; errorCode: string }): Promise<boolean> {
  const { data, error } = await db.rpc("finish_action_proposal", {
    p_id: id, p_token: execToken, p_ok: outcome.ok, p_result: outcome.ok ? outcome.result : null, p_error_code: outcome.ok ? null : outcome.errorCode,
  });
  if (error) throw error;
  return data === true;
}

/**
 * שחרור: הצעה שהביצוע שלה נעצר בלי תוצר (מכסה, ספק התמונות) חוזרת ל-pending, ואפשר לאשר אותה שוב. רק עם טוקן הביצוע מ-claim.
 * false — השורה לא הייתה ב-executing של המשתמש עם הטוקן הזה; שגיאה נזרקת
 */
export async function releaseProposal(db: SupabaseClient, id: string, execToken: string): Promise<boolean> {
  const { data, error } = await db.rpc("release_action_proposal", { p_id: id, p_token: execToken });
  if (error) throw error;
  return data === true;
}

/** דחייה: מחזיר את הסטטוס אחרי הפעולה, או null כשההצעה לא של המשתמש */
export async function rejectProposal(db: SupabaseClient, id: string): Promise<ProposalStatus | null> {
  const { data, error } = await db.rpc("reject_action_proposal", { p_id: id });
  if (error) throw error;
  return typeof data === "string" ? (data as ProposalStatus) : null;
}

/** הכתובת של סטודיו עם הטופס הממולא מהצעה — הסטודיו טוען את הפרמטרים לפי המזהה (app/api/proposals/[id]) */
export function studioUrl(studio: keyof typeof STUDIO_PATHS, proposalId: string): string {
  return `${STUDIO_PATHS[studio]}?proposal=${encodeURIComponent(proposalId)}`;
}
