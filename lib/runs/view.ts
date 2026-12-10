import { charCount } from "../documents/limits.ts";
import { STEP_LABELS, TEMPLATE_LABELS, type TemplateId } from "./plan.ts";
import { RUN_SKIP_MESSAGES, runFailureMessage, type NameOption, type ReviewIssue, type ReviewReport } from "./steps.ts";

/**
 * הריצה כפי שהיא יוצאת לדפדפן (עמוד הריצה, רשימת הריצות בפרויקט) — שדות מפורשים בלבד (K6): בלי lease_owner, בלי input הגולמי, בלי
 * prompt_versions. קוד טהור, לשרת ולדף: הדף בודק שוב את מה שהגיע (isRunView), ולא נשען על השרת.
 *
 * הפלט של כל שלב נשמר כ-jsonb (finish_workflow_step), ולכן כל שדה נבדק לפני שהוא מוצג (U3): פלט בצורה לא צפויה מושמט, ולא מפיל את
 * העמוד — השלב עדיין מוצג עם הסטטוס שלו.
 */

export const RUN_STATUSES = ["queued", "running", "awaiting_approval", "succeeded", "failed", "cancelled"] as const;
export type RunStatusView = (typeof RUN_STATUSES)[number];
export const STEP_STATUSES = ["queued", "running", "dispatched", "awaiting_approval", "succeeded", "failed", "skipped", "cancelled", "outcome_unknown"] as const;
export type StepStatusView = (typeof STEP_STATUSES)[number];

export type ArtifactView = { type: "document" | "presentation" | "asset"; id: string; url: string };

export type RunStepView = {
  id: string;
  key: string;
  label: string;
  status: StepStatusView;
  /** שלב של סבב התיקון — רץ רק כשהביקורת ביקשה תיקון */
  conditional: boolean;
  artifact: ArtifactView | null;
  /** הודעת הכשל בעברית (runFailureMessage), כשהשלב נכשל או שתוצאתו לא ידועה */
  error: string | null;
  /** שלב שדולג מסיבה שיש לה הסבר (RUN_SKIP_MESSAGES, למשל deck_changed — D6). null — דולג כי הביקורת לא ביקשה תיקון */
  skipNote: string | null;
  costMicros: number | null;
  warnings: string[];
  /** שלב השמות: ההצעות, והשם שנבחר אחרי האישור */
  names: NameOption[] | null;
  chosenName: string | null;
  /** שלב ביקורת: הדוח */
  review: ReviewReport | null;
};

export type RunView = {
  id: string;
  projectId: string;
  conversationId: string | null;
  template: TemplateId;
  templateLabel: string;
  goal: string;
  status: RunStatusView;
  error: string | null;
  estimateMicros: number;
  /** סכום העלויות הידועות של השלבים */
  spentMicros: number;
  createdAt: string;
  finishedAt: string | null;
  steps: RunStepView[];
};

/** שורה ברשימת הריצות של פרויקט */
export type RunListItem = { id: string; projectId: string; templateLabel: string; goal: string; status: RunStatusView; createdAt: string };

/** שורה ברשימה בצורה הנכונה — בדפדפן, לפני שמציגים */
export function isRunListItem(v: unknown): v is RunListItem {
  return isRecord(v) && typeof v.id === "string" && typeof v.projectId === "string" && typeof v.templateLabel === "string"
    && typeof v.goal === "string" && (RUN_STATUSES as readonly string[]).includes(String(v.status)) && typeof v.createdAt === "string";
}

/** הסטטוס של ריצה במילים — לרשימות ולעמוד הריצה */
export const RUN_STATUS_TEXT: Readonly<Record<RunStatusView, string>> = {
  queued: "מתחילה",
  running: "רצה",
  awaiting_approval: "מחכה לבחירה שלכם",
  succeeded: "הסתיימה",
  failed: "נעצרה בגלל שלב שנכשל",
  cancelled: "נעצרה",
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : []);
const nonNegative = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/** הכתובת של התוצר: מסמך — בעורך; מצגת — בסטודיו המצגות, פתוחה (?id=); תמונה — בגלריה */
export function artifactUrl(type: ArtifactView["type"], id: string): string {
  if (type === "document") return `/documents/${encodeURIComponent(id)}`;
  if (type === "presentation") return `/presentations?id=${encodeURIComponent(id)}`;
  return "/images";
}

function names(output: Record<string, unknown> | null): NameOption[] | null {
  if (!output || !Array.isArray(output.names)) return null;
  const list = output.names.filter(isRecord).filter((n) => typeof n.name === "string" && n.name.trim() && charCount(n.name) <= 60)
    .map((n) => ({ name: String(n.name), method: typeof n.method === "string" ? n.method : "", why: typeof n.why === "string" ? n.why : "", risk: typeof n.risk === "string" ? n.risk : "" }));
  return list.length ? list : null;
}

function review(output: Record<string, unknown> | null): ReviewReport | null {
  if (!output || (output.verdict !== "pass" && output.verdict !== "revise")) return null;
  const criteria = (Array.isArray(output.criteria) ? output.criteria : []).filter(isRecord)
    .filter((c) => typeof c.criterion === "string" && typeof c.pass === "boolean")
    .map((c) => ({ criterion: String(c.criterion), pass: c.pass === true, evidence: typeof c.evidence === "string" ? c.evidence : "" }));
  const issues: ReviewIssue[] = (Array.isArray(output.issues) ? output.issues : []).filter(isRecord)
    .filter((i) => (i.severity === "critical" || i.severity === "major" || i.severity === "minor") && typeof i.fix === "string")
    .map((i) => ({
      severity: i.severity as ReviewIssue["severity"], fix: String(i.fix),
      location: typeof i.location === "string" ? i.location : "", evidence: typeof i.evidence === "string" ? i.evidence : "", why: typeof i.why === "string" ? i.why : "",
    }));
  return { verdict: output.verdict, criteria, issues };
}

/** מהשורות במסד (lib/runs/store.ts, ‏loadRun) — לתצוגה. השורות כבר סוננו לפי המשתמש */
export function toRunView(run: Record<string, unknown>, steps: readonly Record<string, unknown>[]): RunView {
  const plan = isRecord(run.plan) ? run.plan : {};
  const template = run.template === "deck_from_document" ? "deck_from_document" : "launch";
  const status = (RUN_STATUSES as readonly string[]).includes(String(run.status)) ? (run.status as RunStatusView) : "failed";
  const stepViews = steps.map((s): RunStepView => {
    const key = String(s.key);
    const stepStatus = (STEP_STATUSES as readonly string[]).includes(String(s.status)) ? (s.status as StepStatusView) : "failed";
    const output = isRecord(s.output) ? s.output : null;
    const approval = isRecord(s.approval) ? s.approval : null;
    const type = s.artifact_type;
    const artifact: ArtifactView | null = (type === "document" || type === "presentation" || type === "asset") && typeof s.artifact_id === "string"
      ? { type, id: s.artifact_id, url: artifactUrl(type, s.artifact_id) } : null;
    return {
      id: String(s.id), key, label: STEP_LABELS[key] ?? key, status: stepStatus, conditional: s.condition === "review_revise", artifact,
      error: stepStatus === "failed" || stepStatus === "outcome_unknown" ? runFailureMessage(typeof s.error_code === "string" ? s.error_code : null) : null,
      skipNote: stepStatus === "skipped" && typeof s.error_code === "string" && Object.hasOwn(RUN_SKIP_MESSAGES, s.error_code) ? RUN_SKIP_MESSAGES[s.error_code] as string : null,
      costMicros: nonNegative(s.cost_micros), warnings: strings(output?.warnings),
      names: s.kind === "names" ? names(output) : null,
      chosenName: s.kind === "names" && approval && typeof approval.name === "string" ? approval.name : null,
      review: s.kind === "review" ? review(output) : null,
    };
  });
  return {
    id: String(run.id), projectId: String(run.project_id), conversationId: typeof run.conversation_id === "string" ? run.conversation_id : null,
    template, templateLabel: TEMPLATE_LABELS[template], goal: typeof plan.goal === "string" ? plan.goal : "",
    status, error: status === "failed" ? runFailureMessage(typeof run.error_code === "string" ? run.error_code : null) : null,
    estimateMicros: nonNegative(run.estimate_micros) ?? 0,
    spentMicros: stepViews.reduce((sum, s) => sum + (s.costMicros ?? 0), 0),
    createdAt: String(run.created_at), finishedAt: typeof run.finished_at === "string" ? run.finished_at : null,
    steps: stepViews,
  };
}

/** הריצה בצורה הנכונה — בדפדפן, לפני שמציגים תשובה מהשרת */
export function isRunView(v: unknown): v is RunView {
  if (!isRecord(v)) return false;
  return typeof v.id === "string" && typeof v.projectId === "string" && (RUN_STATUSES as readonly string[]).includes(String(v.status))
    && typeof v.templateLabel === "string" && typeof v.goal === "string" && typeof v.estimateMicros === "number" && typeof v.spentMicros === "number"
    && Array.isArray(v.steps) && v.steps.every((s) => isRecord(s) && typeof s.id === "string" && typeof s.label === "string"
      && (STEP_STATUSES as readonly string[]).includes(String(s.status)) && Array.isArray(s.warnings));
}

