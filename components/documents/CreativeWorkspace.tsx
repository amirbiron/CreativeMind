"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, FilePlus2, FileText, Library, Save, SquarePen } from "lucide-react";
import { MarkdownEditor } from "@/components/documents/MarkdownEditor";
import { FileName } from "@/components/documents/FileName";
import { Notice, Spinner } from "@/components/ui";
import { downloadMarkdown } from "@/lib/documents/download";

/**
 * משטח היצירה בפרויקט — הטיוטה שליד השיחה, עם שני כפתורים שמחברים אותה לסטודיו המסמכים, כמו שתוכנן:
 * שיחה עם העוזר ← משטח יצירה ← עורך המסמכים המתקדם ← ספריית המסמכים של הפרויקט ← ייצוא.
 *
 * המשטח עצמו זמני, כמו קודם (לא נשמר בין כניסות); "שמירה כמסמך" הופכת אותו למסמך בסטודיו, משויך לפרויקט.
 * שמירה שנייה מעדכנת את אותו מסמך — עם ה-revision שהשרת החזיר. אם המסמך נערך מאז בסטודיו (409) או נמחק (404),
 * נשמר מסמך חדש, כדי שאף טקסט לא יידרס.
 */

type ProjectDoc = { id: string; title: string; updated_at: string };
type Linked = { id: string; revision: number; title: string };

const dateFormat = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// תאריך לא תקין זורק RangeError ב-format — בודקים את התוצאה של new Date ולא את הקלט
function formatDate(value: string) {
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? dateFormat.format(d) : "";
}

/** שם למסמך: השורה הראשונה שיש בה טקסט, בלי סימני Markdown, או שם לפי הפרויקט */
function deriveTitle(draft: string, projectTitle: string) {
  for (const raw of draft.split("\n")) {
    const line = raw.replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, "").replace(/[*_`~=]+/g, "").trim();
    if (line) return Array.from(line).slice(0, 80).join("");
  }
  return `משטח יצירה · ${projectTitle || "פרויקט"}`;
}

export function CreativeWorkspace({ projectId, projectTitle, draft, onDraftChange }: {
  projectId: string;
  projectTitle: string;
  draft: string;
  onDraftChange: (next: string) => void;
}) {
  const router = useRouter();
  const [linked, setLinked] = useState<Linked | null>(null);
  const [docs, setDocs] = useState<ProjectDoc[] | null>(null);
  const [busy, setBusy] = useState<"" | "save" | "open" | "new">("");
  const [message, setMessage] = useState<{ tone: "neutral" | "error"; text: string; href?: string } | null>(null);

  const loadDocs = useCallback(async () => {
    const res = await fetch("/api/documents?project=" + encodeURIComponent(projectId), { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    setDocs(res.ok ? data.documents : []);
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/documents?project=" + encodeURIComponent(projectId), { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, data: await res.json().catch(() => ({})) }))
      .then(({ ok, data }) => { if (!cancelled) setDocs(ok ? data.documents : []); })
      .catch(() => { if (!cancelled) setDocs([]); });
    return () => { cancelled = true; };
  }, [projectId]);

  async function create(title: string, content: string): Promise<Linked> {
    const res = await fetch("/api/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, content, projectId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "השמירה נכשלה.");
    return { id: data.document.id, revision: data.document.revision, title: data.document.title };
  }

  /** שומר את המשטח כמסמך — חדש, או עדכון של המסמך שנשמר קודם מכאן. מחזיר את המסמך ואם נוצר חדש בגלל התנגשות. */
  async function persist(): Promise<{ doc: Linked; replaced: boolean }> {
    if (linked) {
      const res = await fetch("/api/documents/" + linked.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", baseRevision: linked.revision, title: linked.title, content: draft }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return { doc: { ...linked, revision: data.revision }, replaced: false };
      if (res.status !== 409 && res.status !== 404) throw new Error(data.error || "השמירה נכשלה.");
      return { doc: await create(linked.title, draft), replaced: true };
    }
    return { doc: await create(deriveTitle(draft, projectTitle), draft), replaced: false };
  }

  async function saveAsDocument() {
    setBusy("save");
    setMessage(null);
    try {
      const { doc, replaced } = await persist();
      setLinked(doc);
      setMessage({
        tone: "neutral",
        text: replaced
          ? `המסמך שנשמר קודם מכאן נערך מאז בסטודיו, ולכן הטיוטה נשמרה כמסמך חדש: "${doc.title}".`
          : `נשמר כמסמך: "${doc.title}".`,
        href: "/documents/" + doc.id,
      });
      void loadDocs();
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error ? e.message : "השמירה נכשלה." });
    } finally {
      setBusy("");
    }
  }

  async function openInEditor() {
    setBusy("open");
    setMessage(null);
    try {
      const { doc } = await persist();
      setLinked(doc);
      router.push("/documents/" + doc.id);
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error ? e.message : "הפתיחה נכשלה." });
      setBusy("");
    }
  }

  async function newProjectDocument() {
    setBusy("new");
    setMessage(null);
    try {
      const doc = await create("מסמך חדש", "");
      router.push("/documents/" + doc.id);
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error ? e.message : "יצירת המסמך נכשלה." });
      setBusy("");
    }
  }

  const empty = !draft.trim();

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <section className="mk-card min-w-0 p-4 md:p-5" aria-labelledby="workspace-title">
        <h2 id="workspace-title" className="flex items-center gap-2 text-[15px] text-mk-fg">
          <SquarePen size={16} className="text-mk-primary" aria-hidden />משטח יצירה
          <span className="rounded-[4px] border border-mk-border px-1.5 py-0.5 font-mono text-[10px] text-mk-muted-ink">MD</span>
        </h2>
        <p className="mb-2 mt-1 text-xs text-mk-muted-ink">מרכזים כאן תשובות מהשיחה, עורכים, ושומרים כמסמך בסטודיו.</p>
        <MarkdownEditor
          mode="compact"
          label="משטח היצירה"
          value={draft}
          onChange={onDraftChange}
          placeholder="כאן מרכזים ועורכים את התוצרים מהשיחה..."
          footer={
            <button type="button" disabled={empty} onClick={() => downloadMarkdown(deriveTitle(draft, projectTitle), draft)} className="mk-btn mk-btn-ghost mk-btn-sm">
              <Download size={14} />Markdown
            </button>
          }
        />
        <div className="mt-3 grid gap-2">
          <button type="button" disabled={empty || !!busy} onClick={() => void saveAsDocument()} className="mk-btn mk-btn-primary w-full">
            {busy === "save" ? <Spinner /> : <Save size={16} />}שמירה כמסמך
          </button>
          <button type="button" disabled={empty || !!busy} onClick={() => void openInEditor()} className="mk-btn mk-btn-secondary w-full">
            {busy === "open" ? <Spinner /> : <FileText size={16} className="text-mk-primary" />}פתיחה בעורך המתקדם
          </button>
        </div>
        {message && (
          <Notice tone={message.tone} role={message.tone === "error" ? "alert" : "status"} className="mt-3">
            {message.text}{" "}
            {message.href && <Link href={message.href} className="text-mk-primary-ink underline underline-offset-2">פתיחה</Link>}
          </Notice>
        )}
      </section>

      <section className="mk-panel min-w-0 p-3" aria-labelledby="project-docs-title">
        <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
          <h2 id="project-docs-title" className="flex items-center gap-2 text-[14px] text-mk-fg"><Library size={15} className="text-mk-muted" aria-hidden />מסמכי הפרויקט</h2>
          <button type="button" disabled={!!busy} onClick={() => void newProjectDocument()} className="mk-btn mk-btn-ghost mk-btn-sm">
            {busy === "new" ? <Spinner /> : <FilePlus2 size={14} />}חדש
          </button>
        </div>
        {docs === null ? (
          <p className="flex items-center gap-2 px-2 py-3 text-sm text-mk-muted-ink"><Spinner />טוען...</p>
        ) : docs.length === 0 ? (
          <p className="px-2 py-3 text-sm text-mk-muted-ink">עדיין אין מסמכים בפרויקט.</p>
        ) : (
          <ul className="space-y-0.5">
            {docs.slice(0, 8).map((d) => (
              <li key={d.id}>
                <Link href={"/documents/" + d.id} className="flex min-h-11 items-center gap-2.5 rounded-[10px] px-2.5 py-1.5 text-sm text-mk-fg-body transition-colors hover:bg-mk-card">
                  <FileText size={15} className="shrink-0 text-mk-cat-mauve" aria-hidden />
                  <span className="min-w-0 flex-1 truncate"><FileName name={d.title} /></span>
                  <span className="mk-meta shrink-0">{formatDate(d.updated_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link href={"/documents?project=" + encodeURIComponent(projectId)} className="mt-1 flex items-center gap-1 px-2.5 py-2 text-xs text-mk-muted-ink hover:text-mk-fg">
          כל המסמכים בסטודיו <ArrowLeft size={13} aria-hidden />
        </Link>
      </section>
    </div>
  );
}
