"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ClipboardList, ExternalLink, FileText, Image as ImageIcon, LayoutTemplate, ListChecks, Play, X, type LucideIcon } from "lucide-react";
import { AiWarnings, Notice, Spinner } from "@/components/ui";
import { isProposalView, type ProposalView } from "@/lib/ai/chat-events";
import { proposalFailureMessage, type ProposalTool } from "@/lib/ai/tools/catalog";

/**
 * כרטיס של הצעת פעולה מה-Copilot (שלב 6; המפרט V2, "כלים ואישורים"). ההצעה נוצרה בשרת כשהמודל קרא לכלי — שום דבר לא רץ
 * עד שהמשתמש מאשר כאן. האישור נשלח עם ה-hash של הפרמטרים שהכרטיס מציג (argsHash), והשרת מבצע רק אם הם אותם פרמטרים
 * (app/api/proposals/[id]).
 *
 * - לחיצה אחת (open_studio, ‏save_document, ‏update_brief): הפרטים, וכפתור שמבצע.
 * - אישור מפורש (generate_image — עולה מכסה): הפרטים (תיאור, סגנון, יחס) ו"נשארו X תמונות היום". **החלטה של אמיר
 *   (9.12.2026):** שינוי של הפרטים = ביטול ובקשה חדשה מהעוזר, בלי עריכה בכרטיס.
 *
 * ההצעה עצמה (הסטטוס, הקישור) מגיעה מההורה ב-proposal, וכל תשובה מהשרת עוברת אליו ב-onChange — מקור אחד, בלי עותק מקומי
 * שמתיישן (U2). disabled — התור עוד לא נשמר (PendingReply): הכרטיס מוצג, אבל אי אפשר לאשר עד שהתשובה מסתיימת.
 * onDone — אחרי ביצוע מוצלח (למשל, עמוד הפרויקט טוען מחדש את הבריף אחרי update_brief) — גם כשהתברר שההצעה בוצעה במקום אחר
 * (לשונית אחרת): בתשובת 409 "כבר בוצעה", או ברענון של הצעה שבביצוע.
 * onAdd — הצעת ההמשך שהשרת יצר (שלב 7: תוכנית מוכנה מ-propose_plan ← הצעת run_workflow לאישור), כדי שהכרטיס שלה יופיע מיד מתחת.
 * ההורה מוסיף לפי מזהה, כך שהצעה שכבר ברשימה (נטענה עם השיחה) מתעדכנת ולא מוכפלת.
 *
 * הצעה במצב "בביצוע" שהכרטיס לא מבצע בעצמו (אושרה בלשונית אחרת, או שהשיחה נטענה באמצע ביצוע) נטענת מחדש כל POLL_MS, עד מצב
 * סופי. הרענון נעצר כשהכרטיס יורד מהמסך (מעבר שיחה), כשהסטטוס משתנה, ואחרי MAX_POLLS — יותר מ-STUCK_AFTER_MS (10 דקות, ‏
 * lib/ai/tools/proposals.ts), שאחריהן השרת עצמו מציג הצעה תקועה כ"לא ידוע".
 */

const POLL_MS = 4000;
const MAX_POLLS = 200;

const ICONS: Record<ProposalTool, LucideIcon> = {
  open_studio: LayoutTemplate,
  save_document: FileText,
  update_brief: ClipboardList,
  generate_image: ImageIcon,
  propose_plan: ListChecks,
  run_workflow: Play,
};

/** הכפתור שמאשר — מה שיקרה, במילים של המשתמש */
const APPROVE_LABELS: Record<ProposalTool, string> = {
  open_studio: "פתיחת הסטודיו",
  save_document: "שמירת המסמך",
  update_brief: "עדכון הבריף",
  generate_image: "יצירת התמונה",
  propose_plan: "הכנת התוכנית",
  run_workflow: "אישור והפעלה",
};

/** מה קרה אחרי ביצוע מוצלח, והקישור לתוצאה */
const DONE_TEXT: Record<ProposalTool, { text: string; link?: string }> = {
  open_studio: { text: "הסטודיו נפתח עם הפרטים מהשיחה.", link: "פתיחה שוב" },
  save_document: { text: "המסמך נשמר.", link: "פתיחת המסמך" },
  update_brief: { text: "הבריף עודכן. העוזר ישתמש בו מההודעה הבאה." },
  generate_image: { text: "התמונה נוצרה.", link: "לגלריית התמונות" },
  propose_plan: { text: "התוכנית מוכנה. אפשר לעבור עליה ולאשר אותה בכרטיס שמתחת." }, // התוצאות האחרות — PLAN_DONE
  run_workflow: { text: "הריצה התחילה.", link: "לעמוד הריצה" },
};

/** propose_plan שבוצע בלי תוכנית: חסר מידע (notes — השאלות), או שאף תבנית לא מתאימה (notes — הסיבה) */
const PLAN_DONE = {
  blocked: { text: "כדי לבנות תוכנית חסרים כמה פרטים:", after: "אפשר לענות בשיחה, והעוזר יכין תוכנית חדשה." },
  no_template: { text: "אין עדיין תבנית עבודה שמתאימה לבקשה הזו.", after: "אפשר לעבוד על כל תוצר בנפרד בשיחה או בסטודיו." },
} as const;

/** איפה לבדוק כשלא ידוע אם הפעולה הושלמה (הצעה שנתקעה בביצוע — STUCK_AFTER_MS ב-lib/ai/tools/proposals.ts) */
const CHECK_PLACE: Record<ProposalTool, string> = {
  open_studio: "בסטודיו",
  save_document: "ברשימת המסמכים",
  update_brief: "בבריף הפרויקט",
  generate_image: "בגלריית התמונות",
  propose_plan: "בשיחה",
  run_workflow: "בעמוד הפרויקט",
};

/** unlimited — אדמין, שלא עובר דרך מכסת התמונות (app/api/images/quota) */
type Quota = { remaining: number; busy: boolean } | { unlimited: true } | "error" | null;

export function ProposalCard({ proposal, onChange, onDone, onAdd, disabled = false }: {
  proposal: ProposalView;
  onChange: (proposal: ProposalView) => void;
  onDone?: (proposal: ProposalView) => void;
  onAdd?: (proposal: ProposalView) => void;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"" | "approve" | "reject">("");
  const [error, setError] = useState("");
  const [quota, setQuota] = useState<Quota>(null);
  const [quotaRev, setQuotaRev] = useState(0);
  const Icon = ICONS[proposal.tool];
  const pending = proposal.status === "pending";
  const explicit = proposal.level === "explicit";
  const titleId = `proposal-${proposal.id}`;
  // ה-handlers ב-ref: הרענון רץ לפי הסטטוס, ולא מתחיל מחדש בכל רינדור שבו ההורה מעביר פונקציה חדשה
  const handlers = useRef({ onChange, onDone, onAdd });
  useEffect(() => { handlers.current = { onChange, onDone, onAdd }; });

  // רענון של הצעה שבביצוע במקום אחר. בזמן שהכרטיס עצמו מאשר (busy), התשובה לאישור היא שמעדכנת
  useEffect(() => {
    if (proposal.status !== "executing" || busy) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polls = 0;
    const tick = async () => {
      polls += 1;
      try {
        const res = await fetch(`/api/proposals/${encodeURIComponent(proposal.id)}`, { cache: "no-store" });
        const data: unknown = await res.json().catch(() => null);
        if (cancelled) return;
        // ההצעה כבר לא קיימת (השיחה נמחקה) — אין מה לרענן
        if (res.status === 404) return;
        const d = (typeof data === "object" && data !== null ? data : {}) as { proposal?: unknown; next?: unknown };
        const view = d.proposal;
        if (res.ok && isProposalView(view) && view.status !== "executing") {
          const next = { ...view, messageId: proposal.messageId };
          handlers.current.onChange(next);
          if (next.status === "done") handlers.current.onDone?.(next);
          addFollowUp(d.next, proposal.messageId, handlers.current.onAdd);
          return;
        }
      } catch {
        // תקלת רשת ברענון אחד אינה מצב של ההצעה: מנסים שוב בסבב הבא, עד MAX_POLLS
        if (cancelled) return;
      }
      if (polls < MAX_POLLS) timer = setTimeout(() => void tick(), POLL_MS);
    };
    timer = setTimeout(() => void tick(), POLL_MS);
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [proposal.status, proposal.id, proposal.messageId, busy]);

  // המכסה של התמונות — רק בכרטיס של אישור מפורש שעוד מחכה. נטענת שוב אחרי ניסיון שנחסם (quotaRev)
  useEffect(() => {
    if (!explicit || !pending || disabled) return;
    let cancelled = false;
    fetch("/api/images/quota", { cache: "no-store" })
      .then(async (res) => {
        const data: unknown = await res.json().catch(() => null);
        if (cancelled) return;
        const d = data as { remaining?: unknown; busy?: unknown; unlimited?: unknown } | null;
        // תשובה בצורה לא צפויה — "לא הצלחנו לבדוק", ולא "נשארו 0" (U3)
        if (res.ok && d?.unlimited === true) setQuota({ unlimited: true });
        else if (!res.ok || !d || typeof d.remaining !== "number" || !Number.isInteger(d.remaining) || d.remaining < 0 || typeof d.busy !== "boolean") setQuota("error");
        else setQuota({ remaining: d.remaining, busy: d.busy });
      })
      .catch(() => { if (!cancelled) setQuota("error"); });
    return () => { cancelled = true; };
  }, [explicit, pending, disabled, quotaRev]);

  async function decide(action: "approve" | "reject") {
    setBusy(action);
    setError("");
    try {
      const res = await fetch(`/api/proposals/${encodeURIComponent(proposal.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "approve" ? { action, argsHash: proposal.argsHash } : { action }),
      });
      const data: unknown = await res.json().catch(() => null);
      const d = (typeof data === "object" && data !== null ? data : {}) as { proposal?: unknown; error?: unknown; next?: unknown };
      // ההצעה בצורתה העדכנית — גם בתשובת שגיאה (למשל: כבר בוצעה, פג התוקף, נחסמה במכסה וחזרה להמתין). הכרטיס מציג לפי
      // הסטטוס שבה, ולא לפי קוד ה-HTTP לבד (K11)
      const updated = isProposalView(d.proposal) ? { ...d.proposal, messageId: proposal.messageId } : null;
      if (updated) onChange(updated);
      // גם תשובת שגיאה יכולה לומר שההצעה כבר בוצעה (אושרה בלשונית אחרת) — אז מה שתלוי בה (הבריף בעמוד) צריך להתעדכן
      if (updated?.status === "done") onDone?.(updated);
      addFollowUp(d.next, proposal.messageId, onAdd);
      if (!res.ok) {
        setError(typeof d.error === "string" ? d.error : "הפעולה נכשלה. נסו שוב.");
        if (updated?.status === "pending") setQuotaRev((n) => n + 1);
        return;
      }
      if (!updated) throw new Error("התשובה הגיעה פגומה. טענו את השיחה מחדש.");
      // פתיחת סטודיו: הסטודיו טוען את הטופס הממולא לפי מזהה ההצעה (?proposal=). רק אחרי אישור שלנו שהצליח
      if (updated.status === "done" && updated.tool === "open_studio" && updated.url) router.push(updated.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "הפעולה נכשלה. נסו שוב.");
    } finally {
      setBusy("");
    }
  }

  const noImagesLeft = explicit && quota !== null && quota !== "error" && "remaining" in quota && quota.remaining === 0;
  const done = DONE_TEXT[proposal.tool];
  const planDone = proposal.planStatus === "blocked" || proposal.planStatus === "no_template" ? PLAN_DONE[proposal.planStatus] : null;

  return (
    <section aria-labelledby={titleId} className="mk-pop mt-3 rounded-xl border border-mk-border bg-mk-card p-3.5 shadow-mk-card">
      <p className="mb-1 flex items-center gap-1.5 text-xs text-mk-muted-ink">
        <Icon size={13} aria-hidden className="text-mk-ai" />
        {explicit ? "הצעה של העוזר · דורשת אישור מפורש" : "הצעה של העוזר"}
      </p>
      <h3 id={titleId} dir="auto" className="break-words text-[14.5px] font-semibold text-mk-fg">{proposal.label}</h3>
      <dl className="mt-2 space-y-1 text-sm leading-6">
        {proposal.details.map((d) => (
          <div key={d.label} className="flex gap-2">
            <dt className="shrink-0 text-mk-muted-ink">{d.label}:</dt>
            <dd dir="auto" className="min-w-0 whitespace-pre-wrap break-words text-mk-fg-body">{d.value}</dd>
          </div>
        ))}
      </dl>

      {pending && explicit && !disabled && (
        <p className="mt-2 text-sm text-mk-fg-body" role="status">
          {quota === null ? "בודקים כמה תמונות נשארו היום..."
            : quota === "error" ? "לא הצלחנו לבדוק כמה תמונות נשארו היום."
            : "unlimited" in quota ? "בלי מכסת תמונות (אדמין)."
            : quota.remaining === 0 ? "לא נשארו תמונות היום. אפשר לנסות שוב מחר."
            : `נשארו ${quota.remaining} תמונות היום. היצירה משתמשת באחת מהן.${quota.busy ? " נוצרה תמונה בדקות האחרונות, ואפשר ליצור את הבאה רק כמה דקות אחריה." : ""}`}
        </p>
      )}

      <div role="status" className="mt-3">
        {pending && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={disabled || !!busy || noImagesLeft} onClick={() => void decide("approve")} className="mk-btn mk-btn-primary">
              {busy === "approve" ? <Spinner /> : <Check size={15} />}{APPROVE_LABELS[proposal.tool]}
            </button>
            <button type="button" disabled={disabled || !!busy} onClick={() => void decide("reject")} className="mk-btn mk-btn-ghost">
              {busy === "reject" ? <Spinner /> : <X size={15} />}ביטול
            </button>
            {disabled && <span className="text-xs text-mk-muted-ink">אפשר לאשר כשהתשובה תסתיים.</span>}
          </div>
        )}
        {proposal.status === "executing" && <p className="flex items-center gap-2 text-sm text-mk-fg-body"><Spinner />מבצעים...</p>}
        {proposal.status === "done" && planDone && (
          <div className="space-y-1.5 text-sm text-mk-fg-body">
            <p>{planDone.text}</p>
            {proposal.notes.length > 0 && (
              <ul className="list-disc space-y-1 ps-5">
                {proposal.notes.map((n, i) => <li key={i} dir="auto" className="break-words">{n}</li>)}
              </ul>
            )}
            <p className="text-mk-muted-ink">{planDone.after}</p>
          </div>
        )}
        {proposal.status === "done" && !planDone && (
          <div className="space-y-2">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mk-fg-body">
              <span className="flex items-center gap-1.5"><Check size={15} className="text-mk-primary" aria-hidden />{done.text}</span>
              {done.link && proposal.url && <Link href={proposal.url} className="inline-flex min-h-11 items-center gap-1 text-mk-primary-ink underline-offset-4 hover:underline md:min-h-0"><ExternalLink size={14} aria-hidden />{done.link}</Link>}
            </p>
            <AiWarnings warnings={proposal.warnings} />
          </div>
        )}
        {proposal.status === "failed" && <Notice tone="error" role="none">{proposalFailureMessage(proposal.errorCode)}</Notice>}
        {proposal.status === "rejected" && <p className="text-sm text-mk-muted-ink">ההצעה בוטלה.</p>}
        {proposal.status === "expired" && <p className="text-sm text-mk-muted-ink">פג התוקף של ההצעה. אפשר לבקש מהעוזר שוב.</p>}
        {proposal.status === "unknown" && <p className="text-sm text-mk-fg-body">{`לא ידוע אם הפעולה הושלמה. כדאי לבדוק ${CHECK_PLACE[proposal.tool]} לפני שמבקשים שוב.`}</p>}
      </div>
      {error && <Notice tone="error" role="alert" className="mt-2">{error}</Notice>}
    </section>
  );
}

/**
 * הצעת ההמשך מתשובת השרת (next), בצורה הנכונה בלבד (U3). בלי הודעה משלה (נוצרה לפני שהתור קושר — execute.ts) — מוצגת מתחת לאותה
 * הודעה, כמו ההצעה שיצרה אותה
 */
function addFollowUp(next: unknown, messageId: string | null, onAdd: ((p: ProposalView) => void) | undefined) {
  if (!onAdd || !isProposalView(next)) return;
  onAdd({ ...next, messageId: next.messageId ?? messageId });
}
