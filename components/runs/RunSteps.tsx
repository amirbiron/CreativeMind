"use client";

import { useState } from "react";
import Link from "next/link";
import { Ban, Check, Circle, CircleHelp, ExternalLink, Pause, RotateCcw, SkipForward, X, type LucideIcon } from "lucide-react";
import { AiWarnings, Notice, Spinner } from "@/components/ui";
import { MAX_NAME_CHARS } from "@/lib/runs/steps";
import type { RunStepView, RunView, StepStatusView } from "@/lib/runs/view";

/**
 * השלבים של ריצה בעמוד הריצה (app/runs/[id]) — לכל שלב: הסטטוס, התוצר (קישור), ההערות, הודעת כשל עם ניסיון חוזר, ובשלבים
 * המיוחדים גם התוכן: הצעות השמות עם הבחירה (נקודת העצירה של תבנית ההשקה), ודוח הביקורת. כל הטקסט שמגיע מהמודל מוצג כטקסט (K4).
 */

const STATUS: Record<StepStatusView, { icon: LucideIcon | null; text: string; tone: string }> = {
  queued: { icon: Circle, text: "ממתין", tone: "text-mk-muted" },
  running: { icon: null, text: "רץ עכשיו", tone: "text-mk-ai" },
  dispatched: { icon: null, text: "רץ עכשיו", tone: "text-mk-ai" },
  awaiting_approval: { icon: Pause, text: "מחכה לבחירה שלכם", tone: "text-mk-primary" },
  succeeded: { icon: Check, text: "הושלם", tone: "text-mk-primary" },
  failed: { icon: X, text: "נכשל", tone: "text-mk-accent-ink" },
  skipped: { icon: SkipForward, text: "דולג — הביקורת לא ביקשה תיקון", tone: "text-mk-muted" },
  cancelled: { icon: Ban, text: "בוטל", tone: "text-mk-muted" },
  outcome_unknown: { icon: CircleHelp, text: "לא ידוע", tone: "text-mk-accent-ink" },
};

const ARTIFACT_LINK: Record<"document" | "presentation" | "asset", string> = {
  document: "פתיחת המסמך",
  presentation: "פתיחה בסטודיו המצגות",
  asset: "לגלריית התמונות",
};

const SEVERITY: Record<"critical" | "major" | "minor", string> = { critical: "קריטי", major: "משמעותי", minor: "קטן" };

type Act = (body: Record<string, unknown>) => Promise<boolean>;

export function RunSteps({ run, act, busy }: { run: RunView; act: Act; busy: boolean }) {
  return (
    <ol className="space-y-3">
      {run.steps.map((step, i) => <StepItem key={step.id} index={i + 1} step={step} run={run} act={act} busy={busy} />)}
    </ol>
  );
}

function StepItem({ index, step, run, act, busy }: { index: number; step: RunStepView; run: RunView; act: Act; busy: boolean }) {
  const status = STATUS[step.status];
  const Icon = status.icon;
  const titleId = `step-${step.id}`;
  // ניסיון חוזר רק כשהריצה עצמה נעצרה על השלב הזה (retry_workflow_step דורש ריצה שנכשלה)
  const canRetry = run.status === "failed" && (step.status === "failed" || step.status === "outcome_unknown");
  return (
    <li aria-labelledby={titleId} className={"mk-card p-4 " + (step.status === "skipped" || step.status === "cancelled" ? "opacity-70" : "")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-xs text-mk-muted-ink">{String(index).padStart(2, "0")}</span>
        <h3 id={titleId} className="text-[15px] font-semibold text-mk-fg">{step.label}</h3>
        <span className={"flex items-center gap-1.5 text-sm " + status.tone}>
          {Icon ? <Icon size={15} aria-hidden /> : <Spinner />}
          {step.skipNote ?? status.text}
        </span>
        {step.conditional && step.status === "queued" && <span className="text-xs text-mk-muted-ink">(רק אם הביקורת תבקש תיקון)</span>}
        {step.artifact && (
          <Link href={step.artifact.url} className="ms-auto inline-flex min-h-11 items-center gap-1 text-sm text-mk-primary-ink underline-offset-4 hover:underline md:min-h-0">
            <ExternalLink size={14} aria-hidden />{ARTIFACT_LINK[step.artifact.type]}
          </Link>
        )}
      </div>

      {step.names && <NamesView step={step} act={act} busy={busy} awaiting={step.status === "awaiting_approval" && run.status === "awaiting_approval"} />}
      {step.review && <ReviewView report={step.review} />}
      <AiWarnings warnings={step.warnings} className="mt-3" />
      {step.error && (
        <div className="mt-3 space-y-2">
          <Notice tone="error" role="none">{step.error}</Notice>
          {canRetry && (
            <button type="button" disabled={busy} onClick={() => void act({ action: "retry", stepId: step.id })} className="mk-btn mk-btn-secondary mk-btn-sm">
              <RotateCcw size={14} aria-hidden />ניסיון חוזר
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * הצעות השמות. בזמן העצירה — בחירה של אחת מההן, או שם אחר שהמשתמש כותב (אמיר, 9.12.2026: "אני בוחר שם או כותב אחר"); אחרי הבחירה —
 * השם שנבחר מסומן. ה-state של הבחירה מקומי לשלב (הרכיב מקבל key לפי השלב, ‏RunSteps), ולא מסונכרן מ-prop
 */
function NamesView({ step, act, busy, awaiting }: { step: RunStepView; act: Act; busy: boolean; awaiting: boolean }) {
  const [choice, setChoice] = useState("");
  const [custom, setCustom] = useState("");
  const [sending, setSending] = useState(false);
  const names = step.names ?? [];
  const name = choice === "__custom" ? custom.trim() : choice;
  const groupId = `names-${step.id}`;

  async function submit() {
    if (!name) return;
    setSending(true);
    try {
      await act({ action: "choose", stepId: step.id, name });
    } finally {
      setSending(false);
    }
  }

  if (!awaiting) {
    return (
      <ul className="mt-3 space-y-1.5 text-sm leading-6">
        {names.map((n) => (
          <li key={n.name} className="flex flex-wrap items-baseline gap-x-2">
            <span dir="auto" className={"font-semibold " + (n.name === step.chosenName ? "text-mk-primary-ink" : "text-mk-fg")}>{n.name}</span>
            {n.name === step.chosenName && <span className="text-xs text-mk-primary-ink">· נבחר</span>}
            <span dir="auto" className="text-mk-fg-body">{n.method}{n.why ? ` — ${n.why}` : ""}</span>
          </li>
        ))}
        {step.chosenName && !names.some((n) => n.name === step.chosenName) && (
          <li className="text-mk-fg-body">שם שבחרתם בעצמכם: <span dir="auto" className="font-semibold text-mk-primary-ink">{step.chosenName}</span></li>
        )}
      </ul>
    );
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="mt-3 space-y-3">
      <fieldset aria-describedby={`${groupId}-hint`}>
        <legend className="text-sm font-semibold text-mk-fg">איזה שם ממשיך איתנו?</legend>
        <p id={`${groupId}-hint`} className="mb-2 text-sm text-mk-muted-ink">המצגת והתמונות ייבנו סביב השם שתבחרו. כדאי לבדוק זמינות ורישום לפני שמחליטים סופית.</p>
        <div className="space-y-1.5">
          {names.map((n) => (
            <label key={n.name} className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-[10px] px-2 py-2 hover:bg-mk-hover">
              <input type="radio" name={groupId} value={n.name} checked={choice === n.name} onChange={() => setChoice(n.name)} className="mt-1.5" />
              <span className="min-w-0 text-sm leading-6">
                <span dir="auto" className="font-semibold text-mk-fg">{n.name}</span>
                <span dir="auto" className="block text-mk-fg-body">{n.method}{n.why ? ` — ${n.why}` : ""}</span>
                {n.risk && <span dir="auto" className="block text-xs text-mk-muted-ink">סיכון: {n.risk}</span>}
              </span>
            </label>
          ))}
          {/* שדה הטקסט מחוץ לתווית של הכפתור: לכל אחד שם משלו ("שם אחר" לבחירה, "השם שלכם" לשדה), ולחיצה בשדה בוחרת את האפשרות */}
          <div className="rounded-[10px] px-2 py-2 hover:bg-mk-hover">
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 md:min-h-0">
              <input type="radio" name={groupId} value="__custom" checked={choice === "__custom"} onChange={() => setChoice("__custom")} />
              <span className="text-sm font-semibold text-mk-fg">שם אחר</span>
            </label>
            <input
              aria-label="השם שלכם" dir="auto" maxLength={MAX_NAME_CHARS} value={custom}
              onFocus={() => setChoice("__custom")} onChange={(e) => { setCustom(e.target.value); setChoice("__custom"); }}
              placeholder="כתבו שם משלכם" className="mk-input mt-1.5"
            />
          </div>
        </div>
      </fieldset>
      <button type="submit" disabled={!name || busy || sending} className="mk-btn mk-btn-primary">
        {sending ? <Spinner /> : <Check size={15} aria-hidden />}ממשיכים עם השם הזה
      </button>
    </form>
  );
}

function ReviewView({ report }: { report: NonNullable<RunStepView["review"]> }) {
  return (
    <div className="mt-3 space-y-2 text-sm leading-6">
      <p className={"font-semibold " + (report.verdict === "pass" ? "text-mk-primary-ink" : "text-mk-accent-ink")}>
        {report.verdict === "pass" ? "המצגת עומדת בקריטריונים." : "הביקורת מצאה דברים לתקן."}
      </p>
      {report.criteria.length > 0 && (
        <ul className="space-y-1">
          {report.criteria.map((c, i) => (
            <li key={i} className="flex items-start gap-2">
              {c.pass ? <Check size={15} className="mt-1 shrink-0 text-mk-primary" aria-label="עומד" /> : <X size={15} className="mt-1 shrink-0 text-mk-accent-ink" aria-label="לא עומד" />}
              <span dir="auto" className="min-w-0 text-mk-fg-body">{c.criterion}{c.evidence ? <span className="text-mk-muted-ink"> — {c.evidence}</span> : null}</span>
            </li>
          ))}
        </ul>
      )}
      {report.issues.length > 0 && (
        <ul className="space-y-1.5">
          {report.issues.map((issue, i) => (
            <li key={i} className="rounded-[10px] border border-mk-border bg-mk-panel px-3 py-2">
              <p className="text-xs text-mk-muted-ink">{SEVERITY[issue.severity]}{issue.location ? ` · ${issue.location}` : ""}</p>
              {issue.why && <p dir="auto" className="text-mk-fg-body">{issue.why}</p>}
              <p dir="auto" className="text-mk-fg">תיקון: {issue.fix}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
