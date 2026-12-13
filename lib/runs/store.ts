import type { SupabaseClient } from "@supabase/supabase-js";
import { IMAGE_ENGINEER_SYSTEM } from "../studio/image-prompt.ts";
import { PRESENTATION_SYSTEM } from "../studio/presentation-prompt.ts";
import { charCount } from "../documents/limits.ts";
import type { ContextManifest } from "../provenance/manifest.ts";
import { isUuid } from "../uuid.ts";
import { DIRECTOR_SYSTEM } from "./director-prompt.ts";
import { planEstimateMicros, planSteps, type StepKind, type WorkPlan } from "./plan.ts";
import { REVIEWER_SYSTEM } from "./reviewer-prompt.ts";
import { MAX_SOURCE_DOCUMENT_CHARS } from "./steps.ts";
import { NAMES_SYSTEM } from "./writer-prompt.ts";

/**
 * הריצות במסד (workflow_runs, ‏workflow_steps; הפונקציות ב-supabase/schema.sql) — קוד שרת. כל פונקציה כאן עוטפת פונקציה אחת
 * במסד, ובודקת את צורת התשובה לפני שמשתמשים בה: תשובה בצורה לא צפויה נזרקת, ולא מתפרשת כהצלחה (K11).
 */

export type RunStatus = "queued" | "running" | "awaiting_approval" | "succeeded" | "failed" | "cancelled";
export type StepStatus = "queued" | "running" | "dispatched" | "awaiting_approval" | "succeeded" | "failed" | "skipped" | "cancelled" | "outcome_unknown";

/**
 * הגרסאות של הבלוקים שהריצה משתמשת בהם — תמונת המצב של הריצה (המפרט V2: "כל ריצה שומרת snapshot של הגרסאות שהשתמשה
 * בהן"): ה-Director שבנה את התוכנית, והתפקידים של השלבים בתבנית
 */
export function runPromptVersions(plan: WorkPlan): string[] {
  const systems = plan.template === "launch"
    ? [DIRECTOR_SYSTEM, NAMES_SYSTEM, PRESENTATION_SYSTEM, IMAGE_ENGINEER_SYSTEM, REVIEWER_SYSTEM]
    : [DIRECTOR_SYSTEM, PRESENTATION_SYSTEM, REVIEWER_SYSTEM];
  return [...new Set(systems.flatMap((s) => s.versions))];
}

/** מסמך של המשתמש בפרויקט (K12). null — לא נמצא, או לא שלו, או בפרויקט אחר */
export async function loadProjectDocument(db: SupabaseClient, userId: string, projectId: string, documentId: string): Promise<{ id: string; revision: number; title: string; content: string } | null> {
  if (!isUuid(documentId)) return null;
  const { data, error } = await db.from("documents").select("id, title, content, revision").eq("id", documentId).eq("user_id", userId).eq("project_id", projectId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const d = data as { id: unknown; title: unknown; content: unknown; revision: unknown };
  // הגרסה — לרשומת המסמך ב-manifest (D3); עמודה not null במסד, ולכן ערך אחר הוא תקלה ולא "אין גרסה"
  if (typeof d.revision !== "number" || !Number.isInteger(d.revision)) throw new Error("documents.revision לא תקין במסד");
  return { id: String(d.id), revision: d.revision, title: String(d.title), content: String(d.content) };
}

/**
 * יצירת ריצה מתוכנית שאושרה (הצעת run_workflow אחרי claim). מסמך המקור נבדק כאן — עדיין קיים, של המשתמש ובפרויקט — כי בין
 * בניית התוכנית לאישור הוא יכול היה להימחק. השלבים מהקוד (planSteps), לא מהמודל
 */
export async function createRun(db: SupabaseClient, userId: string, input: { proposalId: string; execToken: string; projectId: string; plan: WorkPlan }): Promise<{ ok: true; runId: string } | { ok: false; code: "document_missing" | "document_too_long" }> {
  const { plan } = input;
  if (plan.template === "deck_from_document") {
    // מסמך ארוך מדי נדחה כבר באישור, ולא באמצע הריצה (השלב בודק שוב — המסמך יכול להשתנות בינתיים)
    const doc = await loadProjectDocument(db, userId, input.projectId, plan.document.id);
    if (!doc) return { ok: false, code: "document_missing" };
    if (charCount(doc.content) > MAX_SOURCE_DOCUMENT_CHARS) return { ok: false, code: "document_too_long" };
  }
  const { data, error } = await db.rpc("create_workflow_run", {
    p_proposal_id: input.proposalId, p_token: input.execToken, p_template: plan.template, p_plan: plan,
    p_steps: planSteps(plan), p_estimate: planEstimateMicros(plan), p_versions: runPromptVersions(plan),
  });
  if (error) throw error;
  if (!isUuid(data)) throw new Error("create_workflow_run החזירה תשובה לא צפויה");
  return { ok: true, runId: data };
}

export type ClaimedStep = { id: string; key: string; kind: StepKind; input: Record<string, unknown>; attempt: number };
export type ClaimOutcome = { status: "claimed"; step: ClaimedStep } | { status: Exclude<RunStatus, "queued" | "running"> | "busy" | "blocked" };

const STEP_KINDS: readonly string[] = ["names", "presentation", "image", "review", "fix"];
const CLAIM_STATUSES: readonly string[] = ["busy", "blocked", "awaiting_approval", "succeeded", "failed", "cancelled"];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** תפיסת השלב הבא. null — הריצה לא של המשתמש */
export async function claimStep(db: SupabaseClient, runId: string, leaseOwner: string): Promise<ClaimOutcome | null> {
  const { data, error } = await db.rpc("claim_workflow_step", { p_run_id: runId, p_lease_owner: leaseOwner });
  if (error) throw error;
  if (data === null) return null;
  if (!isRecord(data) || typeof data.status !== "string") throw new Error("claim_workflow_step החזירה תשובה לא צפויה");
  if (data.status === "claimed") {
    const s = data.step;
    if (!isRecord(s) || !isUuid(s.id) || typeof s.key !== "string" || !STEP_KINDS.includes(String(s.kind)) || !isRecord(s.input) || typeof s.attempt !== "number") {
      throw new Error("claim_workflow_step החזירה שלב בצורה לא צפויה");
    }
    return { status: "claimed", step: { id: s.id, key: s.key, kind: s.kind as StepKind, input: s.input, attempt: s.attempt } };
  }
  if (!CLAIM_STATUSES.includes(data.status)) throw new Error("claim_workflow_step החזירה סטטוס לא מוכר");
  return { status: data.status as Exclude<ClaimOutcome["status"], "claimed"> };
}

/** לפני קריאה לספק חיצוני (תמונה). false — ה-lease כבר לא של הקורא */
export async function markDispatched(db: SupabaseClient, stepId: string, leaseOwner: string): Promise<boolean> {
  const { data, error } = await db.rpc("mark_workflow_step_dispatched", { p_step_id: stepId, p_lease_owner: leaseOwner });
  if (error) throw error;
  return data === true;
}

export type StepArtifact =
  | { type: "document"; title: string; content: string }
  /**
   * source_manifest — רק ביצירה (D3): עדכון של מצגת קיימת (סבב התיקון) לא נוגע ב-manifest שנשמר כשהיא נוצרה. base — חובה בעדכון
   * (D6): המצגת כפי שהשלב קרא אותה; המסד מעדכן רק אם היא עדיין זהה, ואחרת השלב מדולג (deck_changed) ולא דורס עריכה
   */
  /**
   * outline — השדות של המצגת כולה (DeckOutline v2, Presentation Studio V2): נשמרים בעמודה outline, ביצירה ובעדכון
   */
  | { type: "presentation"; title: string; slides: unknown; outline: unknown; id?: string; source_manifest?: ContextManifest; base?: { title: string; slides: unknown } }
  | { type: "asset"; id: string };

export type StepResult =
  /** skip — השלב לא בוצע מסיבה שיש לה הסבר (RUN_SKIP_MESSAGES ב-steps.ts): הוא מסומן skipped, והריצה ממשיכה */
  | { ok: true; output: Record<string, unknown>; cost: number | null; artifact: StepArtifact | null; skip?: string }
  | { ok: false; errorCode: string; output?: Record<string, unknown>; cost: number | null };

/** סיום שלב, והתוצר שלו באותה טרנזקציה. false — ה-lease כבר לא של הקורא (פג, או שהשלב כבר נגמר) */
export async function finishStep(db: SupabaseClient, stepId: string, leaseOwner: string, result: StepResult): Promise<boolean> {
  const { data, error } = await db.rpc("finish_workflow_step", {
    p_step_id: stepId, p_lease_owner: leaseOwner, p_ok: result.ok,
    p_output: result.ok ? result.output : (result.output ?? {}),
    p_error_code: result.ok ? null : result.errorCode,
    p_cost: result.cost,
    p_artifact: result.ok && !result.skip ? result.artifact : null,
    // רק כשיש סיבה: כך קוד חדש עובד גם מול מסד שעוד לא קיבל את הפרמטר (שלבים רגילים לא שולחים אותו)
    ...(result.ok && result.skip ? { p_skip_reason: result.skip } : {}),
  });
  if (error) throw error;
  return data === true;
}

/** אישור של נקודת עצירה. false — השלב לא מחכה לאישור, או לא של המשתמש */
export async function approveStep(db: SupabaseClient, stepId: string, approval: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await db.rpc("approve_workflow_step", { p_step_id: stepId, p_approval: approval });
  if (error) throw error;
  return data === true;
}

/** עצירה. מחזיר את הסטטוס אחרי הפעולה, או null כשהריצה לא של המשתמש */
export async function cancelRun(db: SupabaseClient, runId: string): Promise<RunStatus | null> {
  const { data, error } = await db.rpc("cancel_workflow_run", { p_run_id: runId });
  if (error) throw error;
  return typeof data === "string" ? (data as RunStatus) : null;
}

/** ניסיון חוזר של שלב שנכשל. false — השלב לא במצב שאפשר לנסות שוב, או לא של המשתמש */
export async function retryStep(db: SupabaseClient, stepId: string): Promise<boolean> {
  const { data, error } = await db.rpc("retry_workflow_step", { p_step_id: stepId });
  if (error) throw error;
  return data === true;
}

export type StepRow = {
  id: string; seq: number; key: string; kind: StepKind; status: StepStatus; input: Record<string, unknown>;
  output: Record<string, unknown> | null; approval: Record<string, unknown> | null;
  artifact_type: "document" | "presentation" | "asset" | null; artifact_id: string | null;
  cost_micros: number | null; error_code: string | null; condition: string | null; requires_approval: boolean;
};
export type RunRow = {
  id: string; project_id: string; conversation_id: string | null; template: WorkPlan["template"]; plan: unknown; status: RunStatus;
  estimate_micros: number; error_code: string | null; created_at: string; finished_at: string | null;
};

const RUN_COLUMNS = "id, project_id, conversation_id, template, plan, status, estimate_micros, error_code, created_at, finished_at";
const STEP_COLUMNS = "id, seq, key, kind, status, input, output, approval, artifact_type, artifact_id, cost_micros, error_code, condition, requires_approval";

/** ריצה עם השלבים שלה, של המשתמש בלבד (K12 — ה-RLS אוכף גם הוא). null — לא נמצאה */
export async function loadRun(db: SupabaseClient, userId: string, runId: unknown): Promise<{ run: RunRow; steps: StepRow[] } | null> {
  if (!isUuid(runId)) return null;
  const { data: run, error } = await db.from("workflow_runs").select(RUN_COLUMNS).eq("id", runId).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!run) return null;
  const { data: steps, error: stepsError } = await db.from("workflow_steps").select(STEP_COLUMNS).eq("run_id", runId).order("seq", { ascending: true });
  if (stepsError) throw stepsError;
  return { run: run as unknown as RunRow, steps: (steps ?? []) as unknown as StepRow[] };
}
