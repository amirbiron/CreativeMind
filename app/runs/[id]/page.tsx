"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { Square } from "lucide-react";
import { Loading, Notice, PageIntro, Spinner, StudioHeader } from "@/components/ui";
import { RunSteps } from "@/components/runs/RunSteps";
import { useRunDriver } from "@/components/runs/useRunDriver";
import { estimatePercent } from "@/lib/runs/plan";
import { RUN_STATUS_TEXT } from "@/lib/runs/view";

/**
 * עמוד הריצה (שלב 7; אמיר, 9.12.2026: "כרטיס בשיחה ועמוד ריצה"): השלבים, ההתקדמות, הבחירה בנקודת העצירה, התוצרים, דוח הביקורת,
 * עצירה וניסיון חוזר. הדף מקדם את הריצה בעצמו (components/runs/useRunDriver.ts) — כל עוד הוא פתוח. סגירה לא מוחקת כלום: הריצה מחכה
 * במסד וממשיכה כשחוזרים, ולכן הדף אומר את זה בזמן שהיא רצה.
 */

/** מיליוניות דולר → אחוז מהתקציב היומי ($1), עם ספרה אחרי הנקודה — כמו "עד X% מהתקציב היומי" בכרטיס, אבל למה שכבר הוצא */
const spentPercent = (micros: number) => (micros / 10_000).toFixed(1);

export default function RunPage() {
  const { id } = useParams<{ id: string }>();
  const { run, driving, error, stalled, act, restart } = useRunDriver(id);
  const [stopping, setStopping] = useState(false);

  async function stop() {
    setStopping(true);
    try {
      await act({ action: "cancel" });
    } finally {
      setStopping(false);
    }
  }

  const active = run && (run.status === "queued" || run.status === "running" || run.status === "awaiting_approval");

  return (
    <>
      <StudioHeader backHref={run ? `/projects/${run.projectId}` : "/projects"} backLabel="חזרה לפרויקט" />
      <main className="mx-auto max-w-3xl px-4 py-10 md:px-8">
        {!run && !error && <Loading>טוענים את הריצה...</Loading>}
        {!run && error && <Notice tone="error" role="alert">{error}</Notice>}
        {run && (
          <>
            <PageIntro title={run.templateLabel} description={run.goal} />
            <div className="mk-panel mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 p-4 text-sm" role="status">
              <span className="flex items-center gap-2 font-semibold text-mk-fg">
                {driving && <Spinner />}
                {RUN_STATUS_TEXT[run.status]}
              </span>
              <span className="text-mk-fg-body">
                עלות עד עכשיו: <span className="font-mono">{spentPercent(run.spentMicros)}%</span> מהתקציב היומי
                <span className="text-mk-muted-ink"> (הערכה: עד {estimatePercent(run.estimateMicros)}%)</span>
              </span>
              {active && (
                <button type="button" disabled={stopping} onClick={() => void stop()} className="mk-btn mk-btn-ghost mk-btn-sm ms-auto">
                  {stopping ? <Spinner /> : <Square size={14} aria-hidden />}עצירה
                </button>
              )}
            </div>
            {(run.status === "queued" || run.status === "running") && (
              <p className="mb-4 text-sm text-mk-muted-ink">הריצה מתקדמת כל עוד הדף פתוח. אם תסגרו אותו, היא תחכה ותמשיך מאותו מקום כשתחזרו.</p>
            )}
            {run.status === "cancelled" && <p className="mb-4 text-sm text-mk-muted-ink">שלב שכבר התחיל לפני העצירה מסתיים, והתוצר שלו נשמר.</p>}
            {error && <Notice tone="error" role="alert" className="mb-4">{error}</Notice>}
            {stalled && (
              <Notice className="mb-4">
                שלב רץ כבר הרבה זמן במקום אחר (אולי בלשונית אחרת).{" "}
                <button type="button" onClick={restart} className="text-mk-primary-ink underline underline-offset-4">בדיקה שוב</button>
              </Notice>
            )}
            {error && !driving && (run.status === "queued" || run.status === "running") && (
              <button type="button" onClick={restart} className="mk-btn mk-btn-secondary mb-4">ממשיכים מאיפה שעצרנו</button>
            )}
            <RunSteps run={run} act={act} busy={driving || stopping} />
          </>
        )}
      </main>
    </>
  );
}
