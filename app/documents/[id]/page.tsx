"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronDown, CloudOff, Download, FileCode, FileText, History, LogIn, Printer, RotateCcw, Save, TriangleAlert } from "lucide-react";
import { MarkdownEditor } from "@/components/documents/MarkdownEditor";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { Dialog } from "@/components/documents/Dialog";
import { EmptyState, Loading, Notice, Spinner, StudioHeader, catStyle } from "@/components/ui";
import { useDocument, type SaveStatus, type VersionRow } from "@/lib/documents/use-document";
import { VERSION_REASON_LABELS } from "@/lib/documents/limits";
import { downloadHtml, downloadMarkdown, printDocument } from "@/lib/documents/export";

type Project = { id: string; title: string; status: string };

const timeFormat = new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit" });
const dateTimeFormat = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function formatTime(value: string | null, format = timeFormat) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? format.format(d) : "";
}

function StatusChip({ status, savedAt }: { status: SaveStatus; savedAt: string | null }) {
  const map: Record<SaveStatus, { text: string; tone: string; icon?: React.ReactNode }> = {
    saved: { text: savedAt ? `נשמר · ${formatTime(savedAt)}` : "נשמר", tone: "text-mk-muted-ink" },
    dirty: { text: "שינויים שלא נשמרו", tone: "text-mk-muted-ink" },
    saving: { text: "שומר…", tone: "text-mk-muted-ink", icon: <Spinner className="h-3 w-3" /> },
    error: { text: "השמירה נכשלה — ננסה שוב", tone: "text-mk-accent-ink", icon: <CloudOff size={13} aria-hidden /> },
    too_long: { text: "ארוך מדי לשמירה", tone: "text-mk-accent-ink", icon: <TriangleAlert size={13} aria-hidden /> },
    conflict: { text: "התנגשות", tone: "text-mk-accent-ink", icon: <TriangleAlert size={13} aria-hidden /> },
  };
  const s = map[status];
  return <span role="status" className={`mk-meta inline-flex items-center gap-1.5 ${s.tone}`}>{s.icon}{s.text}</span>;
}

/** תפריט הייצוא: Markdown, HTML ו-PDF (דרך חלון ההדפסה) */
function ExportMenu({ title, content }: { title: string; content: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  async function run(kind: "md" | "html" | "pdf") {
    setBusy(kind);
    setError("");
    try {
      if (kind === "md") downloadMarkdown(title, content);
      else if (kind === "html") await downloadHtml(title, content);
      else await printDocument(title, content);
      setOpen(false);
    } catch (e) {
      console.warn("export failed", e);
      setError("הייצוא נכשל. נסו שוב.");
    } finally {
      setBusy("");
    }
  }

  const item = "flex min-h-11 w-full items-center gap-2.5 px-3 text-start text-[13px] text-mk-fg-body hover:bg-mk-hover md:min-h-9";
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className="mk-btn mk-btn-secondary mk-btn-sm">
        <Download size={15} />ייצוא<ChevronDown size={14} className="text-mk-muted" />
      </button>
      {open && (
        <div role="menu" className="mk-fade-in absolute inset-e-0 top-full z-30 mt-1 w-[210px] overflow-hidden rounded-[10px] border border-mk-border bg-mk-panel py-1 shadow-mk-menu">
          <button role="menuitem" type="button" disabled={!!busy} onClick={() => void run("md")} className={item}>
            <FileText size={15} className="text-mk-muted" />Markdown <span className="mk-meta ms-auto">MD</span>
          </button>
          <button role="menuitem" type="button" disabled={!!busy} onClick={() => void run("html")} className={item}>
            {busy === "html" ? <Spinner className="h-3.5 w-3.5" /> : <FileCode size={15} className="text-mk-muted" />}דף אינטרנט <span className="mk-meta ms-auto">HTML</span>
          </button>
          <button role="menuitem" type="button" disabled={!!busy} onClick={() => void run("pdf")} className={item}>
            {busy === "pdf" ? <Spinner className="h-3.5 w-3.5" /> : <Printer size={15} className="text-mk-muted" />}הדפסה ושמירה <span className="mk-meta ms-auto">PDF</span>
          </button>
          {error && <p role="alert" className="px-3 py-2 text-xs text-mk-accent-ink">{error}</p>}
        </div>
      )}
    </div>
  );
}

export default function DocumentEditorPage() {
  const { id } = useParams<{ id: string }>();
  const doc = useDocument(id);
  const [projects, setProjects] = useState<Project[]>([]);
  const [showVersions, setShowVersions] = useState(false);
  const [preview, setPreview] = useState<(VersionRow & { content: string }) | null>(null);
  const [notice, setNotice] = useState<{ tone: "neutral" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/projects", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { projects: [] }))
      .then((d) => { if (!cancelled) setProjects((d.projects ?? []).filter((p: Project) => p.status !== "deleted")); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  async function saveVersion() {
    setBusy("version");
    const ok = await doc.save("manual");
    setBusy("");
    setNotice(ok ? { tone: "neutral", text: "הגרסה נשמרה." } : { tone: "error", text: "שמירת הגרסה נכשלה. אם מופיעה התראה על התנגשות, פתרו אותה קודם; אחרת נסו שוב בעוד רגע." });
  }

  async function openVersion(v: VersionRow) {
    setBusy("load:" + v.id);
    try {
      setPreview(await doc.loadVersion(v.id));
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "טעינת הגרסה נכשלה." });
    } finally {
      setBusy("");
    }
  }

  async function restore() {
    if (!preview) return;
    setBusy("restore");
    const error = await doc.restore(preview.id);
    setBusy("");
    if (error) {
      setNotice({ tone: "error", text: error });
    } else {
      setNotice({ tone: "neutral", text: "הגרסה שוחזרה. הטקסט שהיה לפני כן נשמר כגרסה, כך שאפשר לחזור אליו." });
      setPreview(null);
    }
  }

  if (doc.phase === "loading") {
    return <><StudioHeader backHref="/documents" backLabel="סטודיו המסמכים" /><main className="mx-auto max-w-6xl px-4 py-10 md:px-8"><Loading>טוען את המסמך...</Loading></main></>;
  }
  if (doc.phase !== "ready") {
    return (
      <>
        <StudioHeader backHref="/documents" backLabel="סטודיו המסמכים" />
        <main className="mx-auto max-w-xl px-4 py-12 md:px-8">
          {doc.phase === "unauthorized" ? (
            <EmptyState icon={<LogIn size={21} />} title="צריך להתחבר" description="המסמכים שמורים בחשבון שלך.">
              <Link href="/login" className="mk-btn mk-btn-primary mt-5">כניסה לחשבון</Link>
            </EmptyState>
          ) : (
            <EmptyState icon={<FileText size={21} />} title={doc.phase === "missing" ? "המסמך לא נמצא" : "טעינת המסמך נכשלה"} description={doc.phase === "missing" ? "ייתכן שהוא נמחק." : doc.loadError}>
              <Link href="/documents" className="mk-btn mk-btn-secondary mt-5">לסטודיו המסמכים</Link>
            </EmptyState>
          )}
        </main>
      </>
    );
  }

  return (
    <>
      <StudioHeader backHref="/documents" backLabel="סטודיו המסמכים" />
      <main className="mx-auto max-w-[1440px] px-4 py-6 md:px-8 md:py-8">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <span className="mk-cat-bg mk-cat-fg flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={catStyle("mauve")}>
            <FileText size={19} aria-hidden />
          </span>
          <div className="min-w-[220px] flex-1">
            <input
              aria-label="שם המסמך"
              dir="auto"
              value={doc.title}
              onChange={(e) => doc.setTitle(e.target.value)}
              maxLength={200}
              placeholder="שם המסמך"
              className="w-full rounded-[10px] border border-transparent bg-transparent px-2 py-1 text-[22px] leading-tight text-mk-fg outline-none transition-colors hover:border-mk-border focus:border-mk-primary focus:bg-mk-card focus:shadow-[0_0_0_3px_rgba(64,102,214,0.4)] md:text-[26px]"
            />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2">
              <span className="text-[12.5px] text-mk-muted-ink">מסמך Markdown</span>
              <StatusChip status={doc.status} savedAt={doc.savedAt} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="פרויקט"
              value={doc.projectId ?? ""}
              onChange={async (e) => {
                const error = await doc.setProject(e.target.value || null);
                if (error) setNotice({ tone: "error", text: error });
              }}
              className="mk-input w-auto min-w-[160px]"
            >
              <option value="">ללא פרויקט</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
            <button type="button" onClick={() => setShowVersions((v) => !v)} aria-expanded={showVersions} className="mk-btn mk-btn-secondary mk-btn-sm">
              <History size={15} />גרסאות{doc.versions.length > 0 && <span className="mk-meta">({doc.versions.length})</span>}
            </button>
            <ExportMenu title={doc.title} content={doc.content} />
          </div>
        </div>

        {doc.status === "conflict" && (
          <div role="alert" className="mk-pop mb-4 rounded-xl border border-mk-accent/30 bg-mk-accent/10 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-mk-accent-ink"><TriangleAlert size={16} aria-hidden />המסמך עודכן במקום אחר — בלשונית אחרת או במכשיר אחר</p>
            <p className="mt-1 text-sm text-mk-fg-body">השמירה האוטומטית נעצרה כדי שאף טקסט לא יידרס. בכל אחת מהאפשרויות, הגרסה השנייה נשמרת בהיסטוריה.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={!!busy} onClick={async () => { setBusy("conflict"); await doc.resolveConflict("theirs"); setBusy(""); }} className="mk-btn mk-btn-secondary mk-btn-sm">טעינת הגרסה העדכנית</button>
              <button type="button" disabled={!!busy} onClick={async () => { setBusy("conflict"); await doc.resolveConflict("mine"); setBusy(""); }} className="mk-btn mk-btn-primary mk-btn-sm">שמירת העותק שלי</button>
            </div>
          </div>
        )}
        {doc.saveError && doc.status !== "conflict" && <Notice tone="error" role="alert" className="mb-4">{doc.saveError}</Notice>}
        {notice && <Notice tone={notice.tone} role={notice.tone === "error" ? "alert" : "status"} className="mb-4">{notice.text}</Notice>}

        <div className={`grid gap-4 ${showVersions ? "xl:grid-cols-[minmax(0,1fr)_300px]" : ""}`}>
          <section className="mk-card min-w-0 p-3 md:p-4" aria-label="עורך המסמך">
            <MarkdownEditor
              mode="full"
              label="תוכן המסמך ב-Markdown"
              value={doc.content}
              onChange={doc.setContent}
              placeholder={"# כותרת\n\nכתבו כאן, או הדביקו תשובות מהעוזר היצירתי..."}
              ai={{ title: doc.title, documentId: id, beforeReplace: () => doc.save("before_ai") }}
            />
          </section>

          {showVersions && (
            <aside className="mk-panel mk-unfold h-fit p-3" aria-label="גרסאות">
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <h2 className="text-[14.5px] text-mk-fg">גרסאות</h2>
                <button type="button" disabled={!!busy} onClick={() => void saveVersion()} className="mk-btn mk-btn-primary mk-btn-sm">
                  {busy === "version" ? <Spinner /> : <Save size={14} />}שמירת גרסה
                </button>
              </div>
              <p className="mb-2 px-1 text-xs leading-5 text-mk-muted-ink">השינויים נשמרים אוטומטית. גרסה היא נקודה שאפשר לחזור אליה — נשמרת ביד, ולפני שינוי של AI או שחזור. נשמרות 50 האחרונות.</p>
              {doc.versions.length === 0 ? (
                <p className="mk-empty px-3 py-6 text-center text-sm text-mk-muted-ink">עדיין אין גרסאות.</p>
              ) : (
                <ul className="space-y-1">
                  {doc.versions.map((v) => (
                    <li key={v.id}>
                      <button type="button" disabled={!!busy} onClick={() => void openVersion(v)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-start text-sm text-mk-fg-body transition-colors hover:bg-mk-card hover:shadow-[var(--shadow-mk-card),0_0_0_1px_var(--color-mk-border)]">
                        <span className="min-w-0">
                          <span className="block truncate">{VERSION_REASON_LABELS[v.reason] ?? v.reason}</span>
                          <span className="mk-meta">{formatTime(v.created_at, dateTimeFormat)}</span>
                        </span>
                        {busy === "load:" + v.id ? <Spinner /> : <RotateCcw size={14} className="shrink-0 text-mk-muted" aria-hidden />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          )}
        </div>
      </main>

      {preview && (
        <Dialog
          title={`${VERSION_REASON_LABELS[preview.reason] ?? "גרסה"} · ${formatTime(preview.created_at, dateTimeFormat)}`}
          onClose={() => setPreview(null)}
          footer={
            <>
              <button type="button" onClick={() => setPreview(null)} className="mk-btn mk-btn-ghost">סגירה</button>
              <button type="button" disabled={busy === "restore"} onClick={() => void restore()} className="mk-btn mk-btn-primary">
                {busy === "restore" ? <Spinner /> : <RotateCcw size={15} />}שחזור הגרסה הזו
              </button>
            </>
          }
        >
          <p className="mb-3 text-sm text-mk-muted-ink">שם המסמך בגרסה: <bdi dir="auto" className="text-mk-fg-body">{preview.title}</bdi></p>
          {preview.content.trim() ? <MarkdownPreview source={preview.content} label="תוכן הגרסה" /> : <p className="text-sm text-mk-muted">הגרסה ריקה.</p>}
        </Dialog>
      )}
    </>
  );
}
