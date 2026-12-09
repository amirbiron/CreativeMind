"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ListChecks } from "lucide-react";
import { Notice } from "@/components/ui";
import { RUN_STATUS_TEXT, isRunListItem, type RunListItem } from "@/lib/runs/view";

/**
 * רשימת הריצות (שלב 7; app/api/runs): בעמוד הפרויקט — של הפרויקט (projectId), ובעמוד תבניות העבודה — מכל הפרויקטים. revision — עולה
 * כשההורה יודע שנוצרה ריצה (הצעת run_workflow שבוצעה בשיחה), והרשימה נטענת שוב. תשובה שמגיעה אחרי שהרכיב ירד או שהפרמטרים
 * התחלפו לא נכנסת (U2). בלי ריצות — empty, כדי שעמוד הפרויקט לא יציג כותרת ריקה.
 */
export function RunsList({ projectId, revision = 0, empty = null }: { projectId?: string; revision?: number; empty?: React.ReactNode }) {
  const [runs, setRuns] = useState<RunListItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const url = projectId ? `/api/runs?projectId=${encodeURIComponent(projectId)}` : "/api/runs";
    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        const data: unknown = await res.json().catch(() => null);
        if (cancelled) return;
        const list = typeof data === "object" && data !== null ? (data as { runs?: unknown; error?: unknown }) : {};
        if (!res.ok || !Array.isArray(list.runs)) {
          setError(typeof list.error === "string" ? list.error : "טעינת הריצות נכשלה.");
          return;
        }
        setError("");
        setRuns(list.runs.filter(isRunListItem));
      })
      .catch(() => { if (!cancelled) setError("טעינת הריצות נכשלה."); });
    return () => { cancelled = true; };
  }, [projectId, revision]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!runs) return null;
  if (!runs.length) return <>{empty}</>;
  return (
    <ul className="space-y-1.5">
      {runs.map((r) => (
        <li key={r.id}>
          <Link href={`/runs/${r.id}`} className="flex min-h-11 items-start gap-2.5 rounded-[10px] px-3 py-2 text-sm transition-colors hover:bg-mk-hover">
            <ListChecks size={15} aria-hidden className="mt-1 shrink-0 text-mk-primary" />
            <span className="min-w-0">
              <span className="block font-semibold text-mk-fg">{r.templateLabel}</span>
              {r.goal && <span dir="auto" className="block break-words text-mk-fg-body">{r.goal}</span>}
              <span className="block text-xs text-mk-muted-ink">{RUN_STATUS_TEXT[r.status]} · {formatDate(r.createdAt)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** תאריך ושעה בפורמט ישראלי (9.12.2026, 14:30). תאריך לא תקין — בלי תאריך (React, כלל 7: בודקים את התוצאה, לא את הקלט) */
function formatDate(value: string): string {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleString("he-IL", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
