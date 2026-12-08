"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, Ellipsis, ExternalLink, FilePlus2, FileText, FolderOpen, Search, Trash2 } from "lucide-react";
import { EmptyState, Loading, Notice, PageIntro, Spinner, StudioHeader, catStyle } from "@/components/ui";
import { FileName } from "@/components/documents/FileName";
import { downloadMarkdown } from "@/lib/documents/download";

type DocumentRow = { id: string; title: string; project_id: string | null; created_at: string; updated_at: string };
type Project = { id: string; title: string; status: string };

const dateFormat = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function formatDate(value: string) {
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? dateFormat.format(d) : "";
}

/** תפריט ⋯ של שורה: נסגר בלחיצה מחוץ לו וב-Escape */
function RowMenu({ doc, onDelete, busy }: { doc: DocumentRow; onDelete: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function download() {
    setDownloading(true);
    try {
      const res = await fetch("/api/documents/" + doc.id, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      downloadMarkdown(data.document.title, data.document.content);
    } catch {
      window.alert("ההורדה נכשלה. נסו שוב.");
    } finally {
      setDownloading(false);
      setOpen(false);
    }
  }

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label={"פעולות על " + doc.title} className="mk-icon-btn">
        <Ellipsis size={18} />
      </button>
      {open && (
        <div role="menu" className="mk-fade-in absolute inset-e-0 top-full z-20 mt-1 w-[184px] overflow-hidden rounded-[10px] border border-mk-border bg-mk-panel py-1 shadow-mk-menu">
          <Link role="menuitem" href={"/documents/" + doc.id} className="flex min-h-11 items-center gap-2.5 px-3 text-[13px] text-mk-fg-body hover:bg-mk-hover md:min-h-9">
            <ExternalLink size={15} className="text-mk-muted" />פתיחה בעורך
          </Link>
          <button role="menuitem" type="button" disabled={downloading} onClick={() => void download()} className="flex min-h-11 w-full items-center gap-2.5 px-3 text-start text-[13px] text-mk-fg-body hover:bg-mk-hover md:min-h-9">
            {downloading ? <Spinner className="h-3.5 w-3.5" /> : <Download size={15} className="text-mk-muted" />}הורדה כ-Markdown
          </button>
          <div className="my-1 h-px bg-mk-border" />
          <button role="menuitem" type="button" disabled={busy} onClick={() => { setOpen(false); onDelete(); }} className="flex min-h-11 w-full items-center gap-2.5 px-3 text-start text-[13px] text-mk-accent-ink hover:bg-mk-accent/10 md:min-h-9">
            <Trash2 size={15} />מחיקה
          </button>
        </div>
      )}
    </div>
  );
}

function DocumentsStudio() {
  const router = useRouter();
  const params = useSearchParams();
  const [docs, setDocs] = useState<DocumentRow[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [project, setProject] = useState(params.get("project") ?? "");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [d, p] = await Promise.all([fetch("/api/documents", { cache: "no-store" }), fetch("/api/projects", { cache: "no-store" })]);
        const dd = await d.json();
        if (!d.ok) throw new Error(dd.error);
        const pp = p.ok ? await p.json() : { projects: [] };
        if (cancelled) return;
        setDocs(dd.documents);
        setProjects((pp.projects ?? []).filter((x: Project) => x.status !== "deleted"));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "טעינת המסמכים נכשלה.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const projectTitle = useMemo(() => new Map(projects.map((p) => [p.id, p.title])), [projects]);
  const visible = docs.filter((d) => (!project || d.project_id === project) && d.title.toLowerCase().includes(query.trim().toLowerCase()));

  async function create() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "מסמך חדש", content: "", projectId: project || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      router.push("/documents/" + data.document.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "יצירת המסמך נכשלה.");
      setBusy(false);
    }
  }

  async function remove(doc: DocumentRow) {
    if (!window.confirm(`למחוק את "${doc.title}"? המסמך וכל הגרסאות שלו יימחקו לצמיתות.`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/documents/" + doc.id, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setDocs((list) => list.filter((d) => d.id !== doc.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "המחיקה נכשלה.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <StudioHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 md:px-8 md:py-12">
        <PageIntro title="סטודיו המסמכים" description="כל המסמכים והיצירות הכתובות שלך." count={loading ? undefined : docs.length}>
          <button type="button" disabled={busy} onClick={() => void create()} className="mk-btn mk-btn-primary mk-sheen">
            {busy ? <Spinner /> : <FilePlus2 size={16} />}מסמך חדש
          </button>
        </PageIntro>

        {error && <Notice tone="error" role="alert" className="mb-4">{error}</Notice>}

        <div className="mb-5 flex flex-wrap items-center gap-3">
          <label className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search size={16} className="pointer-events-none absolute inset-s-3.5 top-1/2 -translate-y-1/2 text-mk-muted" aria-hidden />
            <input aria-label="חיפוש מסמכים" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="חיפוש לפי שם" className="mk-input ps-10" />
          </label>
          <select aria-label="סינון לפי פרויקט" value={project} onChange={(e) => setProject(e.target.value)} className="mk-input w-auto min-w-[180px]">
            <option value="">כל הפרויקטים</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </div>

        {loading ? (
          <Loading>טוען מסמכים...</Loading>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={<FileText size={21} />}
            title={docs.length ? "לא נמצאו מסמכים" : "עדיין אין מסמכים"}
            description={docs.length ? "נסו שם אחר או פרויקט אחר." : "מסמך חדש, או \"שמירה כמסמך\" ממשטח היצירה בפרויקט."}
          >
            {!docs.length && <button type="button" disabled={busy} onClick={() => void create()} className="mk-btn mk-btn-secondary mt-5"><FilePlus2 size={15} />מסמך ראשון</button>}
          </EmptyState>
        ) : (
          <ul className="space-y-2.5" aria-label="המסמכים שלי">
            {visible.map((doc) => (
              <li key={doc.id} className="mk-card mk-card-interactive mk-pop group relative flex items-center has-[[aria-expanded=true]]:z-30 gap-3 p-3 pe-2 md:p-3.5 md:pe-2.5">
                <span className="mk-cat-bg mk-cat-fg flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={catStyle("mauve")}>
                  <FileText size={19} aria-hidden />
                </span>
                <Link href={"/documents/" + doc.id} className="min-w-0 flex-1 rounded-lg">
                  <span className="block truncate text-[15px] text-mk-fg-body transition-colors group-hover:text-mk-primary">
                    <FileName name={doc.title} />
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-mk-muted-ink">
                    <span>מסמך Markdown</span>
                    {doc.project_id && projectTitle.get(doc.project_id) && (
                      <span className="inline-flex items-center gap-1"><FolderOpen size={12} aria-hidden /><span dir="auto">{projectTitle.get(doc.project_id)}</span></span>
                    )}
                    <span className="mk-meta">{formatDate(doc.updated_at)}</span>
                  </span>
                </Link>
                <RowMenu doc={doc} busy={busy} onDelete={() => void remove(doc)} />
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}

// useSearchParams דורש Suspense בעמוד שנבנה מראש (Next.js מסמן את זה בבילד)
export default function DocumentsPage() {
  return (
    <Suspense fallback={<><StudioHeader /><main className="mx-auto max-w-5xl px-4 py-10 md:px-8"><Loading>טוען...</Loading></main></>}>
      <DocumentsStudio />
    </Suspense>
  );
}
