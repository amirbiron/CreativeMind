"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookmarkX, FolderOpen, Lightbulb, Rocket } from "lucide-react";
import { Notice, PageIntro, Spinner, StudioHeader } from "@/components/ui";
import { isIdeaView, type IdeaView } from "@/lib/inspiration/ideas";
import { START_IDEA_KEY, type StartIdea } from "@/lib/inspiration/draft";

type ShelfIdea = IdeaView & { project: { id: string; title: string } | null };

function isShelfIdea(v: unknown): v is ShelfIdea {
  if (!isIdeaView(v)) return false;
  const p = (v as { project?: unknown }).project;
  return p === null || (typeof p === "object" && p !== null && typeof (p as { id?: unknown }).id === "string" && typeof (p as { title?: unknown }).title === "string");
}

/**
 * מדף הרעיונות (פיצ'ר ההשראה): הרעיונות שנשמרו מכרטיסי "תן לי השראה", מהאחרון שנשמר. "בוא נתחיל" פותח את עמוד הבית עם
 * ההודעה המוכנה בתיבה (לא שולח — השליחה נשארת לחיצה של המשתמש); "הסרה מהמדף" מבטלת את השמירה.
 */
export default function IdeasShelf() {
  const router = useRouter();
  const [ideas, setIdeas] = useState<ShelfIdea[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/ideas", { cache: "no-store" });
        const data: unknown = await res.json().catch(() => null);
        if (cancelled) return;
        const d = (typeof data === "object" && data !== null ? data : {}) as { ideas?: unknown; error?: unknown };
        if (!res.ok) throw new Error(typeof d.error === "string" ? d.error : "");
        setIdeas(Array.isArray(d.ideas) ? d.ideas.filter(isShelfIdea) : []);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error && e.message ? e.message : "טעינת המדף נכשלה.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function remove(idea: ShelfIdea) {
    setRemoving(idea.id);
    setError("");
    try {
      const res = await fetch(`/api/ideas/${encodeURIComponent(idea.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ saved: false }) });
      const data: unknown = await res.json().catch(() => null);
      const d = (typeof data === "object" && data !== null ? data : {}) as { idea?: unknown; error?: unknown };
      // מסירים מהרשימה רק אחרי שהשרת אישר שהרעיון כבר לא שמור (K11)
      if (!res.ok || !isIdeaView(d.idea) || d.idea.saved) throw new Error(typeof d.error === "string" ? d.error : "");
      setIdeas((list) => list.filter((i) => i.id !== idea.id));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "ההסרה נכשלה. נסו שוב.");
    } finally {
      setRemoving("");
    }
  }

  function start(idea: ShelfIdea) {
    try {
      const draft: StartIdea = { id: idea.id, title: idea.title };
      sessionStorage.setItem(START_IDEA_KEY, JSON.stringify(draft));
    } catch {
      // בלי sessionStorage (מצב פרטי מחמיר) — עמוד הבית נפתח בלי הרעיון; המשתמש עדיין רואה אותו כאן ויכול להעתיק
    }
    router.push("/");
  }

  return (
    <>
      <StudioHeader/>
      <main className="mx-auto max-w-5xl px-4 py-10 md:py-12">
        <PageIntro title="מדף הרעיונות" description="רעיונות ששמרתם מ״תן לי השראה״, כדי לחזור אליהם כשמתחשק." count={loading ? undefined : ideas.length}/>
        {error && <Notice tone="error" role="alert" className="mb-4">{error}</Notice>}
        {loading ? <p className="flex items-center gap-2 text-sm text-mk-muted-ink"><Spinner/>טוען...</p>
          : ideas.length === 0 ? <div className="mk-empty px-6 py-12 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-mk-card text-mk-primary shadow-mk-card"><Lightbulb size={21}/></div>
            <p className="text-[15px] text-mk-fg">המדף עדיין ריק</p>
            <p className="mt-1 text-sm text-mk-muted-ink">בכל כרטיס רעיון יש „שמירה למדף“.</p>
            <Link href="/" className="mk-btn mk-btn-secondary mt-5"><Lightbulb size={15}/> לבקש השראה</Link>
          </div>
          : <div className="grid gap-4 md:grid-cols-2">{ideas.map((idea) => (
            <article key={idea.id} className="mk-card flex flex-col p-4" aria-label={idea.title}>
              <h2 dir="auto" className="text-[15.5px] text-mk-fg">{idea.title}</h2>
              <p dir="auto" className="mt-1.5 text-sm leading-6 text-mk-fg-body">{idea.pitch}</p>
              <p className="mt-2 text-[13px] leading-5"><span className="text-mk-muted-ink">צעד ראשון (10 דקות): </span><span dir="auto" className="text-mk-fg-body">{idea.firstStep}</span></p>
              {idea.project && <Link href={"/projects/" + idea.project.id} className="mt-2 flex items-center gap-1.5 text-[13px] text-mk-primary"><FolderOpen size={13}/><span dir="auto">{idea.project.title}</span></Link>}
              <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
                <button type="button" onClick={() => start(idea)} className="mk-btn mk-btn-primary mk-btn-sm"><Rocket size={14}/>בוא נתחיל</button>
                <button type="button" disabled={removing === idea.id} onClick={() => void remove(idea)} className="mk-btn mk-btn-ghost mk-btn-sm">{removing === idea.id ? <Spinner/> : <BookmarkX size={14}/>}הסרה מהמדף</button>
              </div>
            </article>
          ))}</div>}
      </main>
    </>
  );
}
