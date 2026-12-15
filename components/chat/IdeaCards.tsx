"use client";

import { useState } from "react";
import { Bookmark, BookmarkCheck, Footprints, Rocket, ThumbsDown, Wand2 } from "lucide-react";
import { Notice, Spinner } from "@/components/ui";
import { isIdeaView, type IdeaView } from "@/lib/inspiration/ideas";

/**
 * שלושת הרעיונות של לחיצה על "תן לי השראה", ככרטיסים מתחת להודעת העוזר (רכיב אחד לעמוד הבית ולעמוד הפרויקט).
 *
 * בכל כרטיס ארבעה כפתורים (ההצעה של ג'נספארק, שאמיר הכריע ללכת איתה):
 * - "בוא נתחיל" — onStart: ההורה שולח לעוזר הודעה קצרה ואת המזהה של הרעיון (startIdeaPrompt), והעוזר מציע את הכלי המתאים בכרטיס האישור הקיים — טופס
 *   ממולא בסטודיו, מסמך או תמונה (החלטה של אמיר, 10.12.2026: דרך העוזר, ולא מילוי ישיר).
 * - "עוד מהכיוון הזה" — onMore: ההורה מבקש לחיצת השראה חדשה עם הרעיון הזה (moreLike), שגם שומרת עליו "more".
 * - "לא בכיוון" — מסומן כאן (PATCH), ובלחיצות הבאות המודל מקבל אותו כ-<לא_בכיוון>. לחיצה נוספת מבטלת.
 * - "שמירה למדף" — מסומן כאן (PATCH); המדף בעמוד /ideas. לחיצה נוספת מסירה.
 *
 * הרעיונות עצמם מגיעים מההורה, וכל תשובה מהשרת עוברת אליו ב-onChange — מקור אחד, בלי עותק מקומי שמתיישן (U2). disabled — העמוד
 * באמצע פעולה (שליחה, השראה): הכפתורים שמתחילים תור חדש נעולים, כדי שתור לא ייכנס לשיחה הלא נכונה.
 */
export function IdeaCards({ ideas, disabled, onStart, onMore, onChange }: {
  ideas: readonly IdeaView[];
  disabled: boolean;
  onStart: (idea: IdeaView) => void;
  onMore: (idea: IdeaView) => void;
  onChange: (idea: IdeaView) => void;
}) {
  const sorted = [...ideas].sort((a, b) => a.position - b.position);
  const question = sorted[0]?.question ?? "";
  return (
    <div className="mt-1 space-y-3" aria-label="רעיונות">
      <div className="grid gap-3 md:grid-cols-3">
        {sorted.map((idea) => <IdeaCard key={idea.id} idea={idea} disabled={disabled} onStart={onStart} onMore={onMore} onChange={onChange}/>)}
      </div>
      {question && <p dir="auto" className="text-[14.5px] leading-7 text-mk-fg-body">{question}</p>}
    </div>
  );
}

function IdeaCard({ idea, disabled, onStart, onMore, onChange }: {
  idea: IdeaView;
  disabled: boolean;
  onStart: (idea: IdeaView) => void;
  onMore: (idea: IdeaView) => void;
  onChange: (idea: IdeaView) => void;
}) {
  const [saving, setSaving] = useState<"" | "feedback" | "saved">("");
  const [error, setError] = useState("");
  const dimmed = idea.feedback === "less";

  async function patch(kind: "feedback" | "saved", body: Record<string, unknown>) {
    setSaving(kind);
    setError("");
    try {
      const res = await fetch(`/api/ideas/${encodeURIComponent(idea.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data: unknown = await res.json().catch(() => null);
      const d = (typeof data === "object" && data !== null ? data : {}) as { idea?: unknown; error?: unknown };
      if (!res.ok) throw new Error(typeof d.error === "string" ? d.error : "");
      // רק רעיון בצורה הנכונה, ורק אותו רעיון (U3) — אחרת זו תשובה שלא מוכיחה שהעדכון קרה
      if (!isIdeaView(d.idea) || d.idea.id !== idea.id) throw new Error("");
      onChange(d.idea);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "העדכון נכשל. נסו שוב.");
    } finally {
      setSaving("");
    }
  }

  return (
    <article className={"flex flex-col rounded-xl border border-mk-border bg-mk-card p-3.5 shadow-mk-card transition-opacity " + (dimmed ? "opacity-60" : "")} aria-label={idea.title}>
      <h3 dir="auto" className="text-[15px] leading-6 text-mk-fg">{idea.title}</h3>
      <p dir="auto" className="mt-1.5 text-sm leading-6 text-mk-fg-body">{idea.pitch}</p>
      <dl className="mt-2.5 space-y-1.5 text-[13px] leading-5">
        <div><dt className="text-mk-muted-ink">למה זה מתאים</dt><dd dir="auto" className="text-mk-fg-body">{idea.whyYou}</dd></div>
        <div><dt className="flex items-center gap-1 text-mk-muted-ink"><Footprints size={12} aria-hidden/>צעד ראשון (10 דקות)</dt><dd dir="auto" className="text-mk-fg-body">{idea.firstStep}</dd></div>
        {idea.adds && <div><dt className="text-mk-muted-ink">מה זה מוסיף לפרויקט</dt><dd dir="auto" className="text-mk-fg-body">{idea.adds}</dd></div>}
        {idea.requires && <div><dt className="text-mk-muted-ink">מה זה ידרוש</dt><dd dir="auto" className="text-mk-fg-body">{idea.requires}</dd></div>}
      </dl>
      <p className="mt-2.5 flex flex-wrap gap-1" aria-label="תגיות">
        {[idea.tags.domain, idea.tags.medium, idea.tags.emotion].map((t, i) => <span key={i} dir="auto" className="mk-chip min-h-6 px-2 text-[11.5px] text-mk-muted-ink">{t}</span>)}
      </p>
      <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
        <button type="button" disabled={disabled} onClick={() => onStart(idea)} className="mk-btn mk-btn-primary mk-btn-sm"><Rocket size={14}/>בוא נתחיל</button>
        <button type="button" disabled={disabled} onClick={() => onMore(idea)} className="mk-btn mk-btn-secondary mk-btn-sm"><Wand2 size={14}/>עוד מהכיוון הזה</button>
        <button type="button" disabled={saving !== ""} aria-pressed={idea.feedback === "less"} onClick={() => void patch("feedback", { feedback: idea.feedback === "less" ? null : "less" })} className="mk-btn mk-btn-ghost mk-btn-sm">
          {saving === "feedback" ? <Spinner/> : <ThumbsDown size={14}/>}{idea.feedback === "less" ? "סומן: לא בכיוון" : "לא בכיוון"}
        </button>
        <button type="button" disabled={saving !== ""} aria-pressed={idea.saved} onClick={() => void patch("saved", { saved: !idea.saved })} className="mk-btn mk-btn-ghost mk-btn-sm">
          {saving === "saved" ? <Spinner/> : idea.saved ? <BookmarkCheck size={14}/> : <Bookmark size={14}/>}{idea.saved ? "נשמר במדף" : "שמירה למדף"}
        </button>
      </div>
      {error && <Notice tone="error" role="alert" className="mt-2">{error}</Notice>}
    </article>
  );
}

/**
 * ההודעה של "בוא נתחיל" — קצרה, בקול של המשתמש. הרעיון עצמו לא בתוכה: הוא נשלח כמזהה (ideaId), והשרת שולח אותו למודל כנתון
 * (<chosen_idea>, ‏lib/ai/context.ts), כדי שהעוזר יציע את הכלי המתאים. עד 15.12.2026 הרעיון היה בתוך ההודעה, עם הצעד הראשון שנכתב
 * אל המשתמש ("קח פסקה…"), והמודל קרא אותו כהוראה אליו (החלטה של אמיר; docs/ai-and-chat.md)
 */
export function startIdeaPrompt(idea: { title: string }): string {
  return `בוא נתחיל עם הרעיון „${idea.title}”`;
}
