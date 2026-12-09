"use client";

import { useEffect, useRef, useState } from "react";
import { Feather, ListCollapse, Scissors, Smile, SpellCheck, Sparkles, UnfoldVertical, WandSparkles, X } from "lucide-react";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { AiHeading, AiWarnings, Notice, Spinner, warningsFrom } from "@/components/ui";
import type { DocumentAction } from "@/lib/documents/ai-action-ids";
import type { Edit, Selection } from "@/lib/documents/format";
import { MAX_AI_INSTRUCTION_CHARS, MAX_AI_TEXT_CHARS, charCount } from "@/lib/documents/limits";

/**
 * כלי ה-AI של העורך: הפעולות הקבועות (lib/documents/ai-action-ids.ts) ובקשה חופשית, על הטקסט המסומן. התוצאה היא הצעה
 * בלבד — החלפה, הוספה אחרי, או ביטול — ולפני החלפה העמוד שומר את הטקסט הנוכחי כגרסה (`beforeReplace`), כך שאפשר תמיד
 * לחזור. משלב 5, כשבדיקה בשרת מוצאת בעיה בהצעה (קוד שהשתנה, יחס אורך הפוך לפעולה), ההערות מוצגות מעל ההצעה — וההחלטה
 * נשארת אצל המשתמש.
 */

export type AiToolsProps = {
  /** שם המסמך — הקשר לסגנון */
  title: string;
  /** המזהה של המסמך: השרת קורא ממנו את הפרויקט, ושולח את הבריף שלו כהקשר. בלי מזהה — בלי בריף */
  documentId?: string;
  /** נקרא לפני החלפה. מחזיר false כשהשמירה של הגרסה נכשלה — ואז לא מחליפים. */
  beforeReplace: () => Promise<boolean>;
  value: string;
  selection: Selection;
  apply: (edit: Edit) => boolean;
  onClose: () => void;
};

type Pending = { start: number; end: number; text: string; suggestion: string; warnings: string[] };

/** הכפתורים, לפי הסדר שבו הם מוצגים. כל מזהה הוא פעולה שהשרת מכיר (DocumentAction) */
const ACTIONS = [
  { id: "improve", label: "שיפור ניסוח", icon: WandSparkles },
  { id: "shorten", label: "קיצור", icon: Scissors },
  { id: "expand", label: "הרחבה", icon: UnfoldVertical },
  { id: "summarize", label: "סיכום", icon: ListCollapse },
  { id: "simplify", label: "פישוט", icon: Feather },
  { id: "casual", label: "קליל יותר", icon: Smile },
  { id: "fix", label: "תיקון שגיאות", icon: SpellCheck },
] as const satisfies readonly { id: DocumentAction; label: string; icon: unknown }[];

export function AiTools({ title, documentId, beforeReplace, value, selection, apply, onClose }: AiToolsProps) {
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Pending | null>(null);
  // בקשה שהתחילה לפני שהחלונית נסגרה לא מעדכנת אחר כך את המצב
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const selected = value.slice(selection.start, selection.end);
  const selectedChars = charCount(selected);
  const hasSelection = selected.trim().length > 0;
  const tooLong = selectedChars > MAX_AI_TEXT_CHARS;

  async function run(action: string) {
    if (!hasSelection || tooLong || busy) return;
    const snapshot = { start: selection.start, end: selection.end, text: selected };
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/documents/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          instruction: action === "custom" ? instruction : undefined,
          text: snapshot.text,
          title,
          documentId,
          before: value.slice(Math.max(0, snapshot.start - 1500), snapshot.start),
          after: value.slice(snapshot.end, snapshot.end + 1500),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!alive.current) return;
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "פעולת ה-AI נכשלה.");
      setResult({ ...snapshot, suggestion: String(data.suggestion ?? ""), warnings: warningsFrom(data.warnings) });
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : "פעולת ה-AI נכשלה.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  // הטקסט שסומן כשהבקשה נשלחה עדיין נמצא באותו מקום? אם המסמך השתנה בינתיים — לא מחליפים טווח לא נכון
  function stillThere(p: Pending) {
    return value.slice(p.start, p.end) === p.text;
  }

  async function replace() {
    if (!result) return;
    if (!stillThere(result)) {
      setError("הטקסט המסומן השתנה בזמן שה-AI עבד. סמנו אותו שוב ונסו מחדש.");
      return;
    }
    setBusy(true);
    const saved = await beforeReplace();
    if (!alive.current) return;
    setBusy(false);
    if (!saved) {
      setError("לא הצלחנו לשמור גרסה לפני ההחלפה, ולכן הטקסט לא הוחלף. נסו שוב בעוד רגע.");
      return;
    }
    // ייתכן שהמסמך השתנה בזמן השמירה
    if (!stillThere(result)) {
      setError("הטקסט המסומן השתנה בזמן השמירה. סמנו אותו שוב ונסו מחדש.");
      return;
    }
    const { start, end, suggestion } = result;
    if (apply({ start, end, text: suggestion, selectStart: start, selectEnd: start + suggestion.length })) {
      setResult(null);
      onClose();
    }
  }

  function insertAfter() {
    if (!result) return;
    if (!stillThere(result)) {
      setError("הטקסט המסומן השתנה בזמן שה-AI עבד. סמנו אותו שוב ונסו מחדש.");
      return;
    }
    const at = result.end;
    const text = "\n\n" + result.suggestion;
    if (apply({ start: at, end: at, text, selectStart: at + 2, selectEnd: at + text.length })) {
      setResult(null);
      onClose();
    }
  }

  return (
    <div className="mk-ai-block mk-unfold mt-2.5 p-3 md:p-4" role="region" aria-label="כלי AI">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-mk-ai/10 text-mk-ai">
            <Sparkles size={16} className="mk-twinkle" aria-hidden />
          </span>
          <div>
            <p className="text-[13.5px] font-semibold text-mk-fg">כלי AI על הטקסט המסומן</p>
            <p className="text-[12.5px] leading-snug text-mk-muted-ink">
              {hasSelection
                ? tooLong
                  ? `סומנו ${selectedChars.toLocaleString("he-IL")} תווים — יותר מדי לפעולה אחת (עד ${MAX_AI_TEXT_CHARS.toLocaleString("he-IL")}).`
                  : `סומנו ${selectedChars.toLocaleString("he-IL")} תווים. התוצאה תוצג כהצעה, ושום דבר לא יוחלף בלי אישור.`
                : "סמנו בעורך את הקטע שעליו תרצו לעבוד."}
            </p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="mk-icon-btn -me-1 -mt-1" aria-label="סגירת כלי ה-AI"><X size={17} /></button>
      </div>

      <div className="flex flex-wrap gap-2">
        {ACTIONS.map((a) => (
          <button key={a.id} type="button" disabled={!hasSelection || tooLong || busy} onClick={() => void run(a.id)} className="mk-btn mk-btn-secondary mk-btn-sm rounded-full">
            <a.icon size={14} className="text-mk-ai" aria-hidden />{a.label}
          </button>
        ))}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void run("custom"); }} className="mt-2.5 flex flex-wrap gap-2">
        <input
          aria-label="בקשה חופשית"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          maxLength={MAX_AI_INSTRUCTION_CHARS}
          placeholder="או כתבו בקשה משלכם, למשל: הפוך לרשימת נקודות"
          className="mk-input min-w-[220px] flex-1"
        />
        <button type="submit" disabled={!hasSelection || tooLong || busy || !instruction.trim()} className="mk-btn mk-btn-primary">
          {busy ? <Spinner /> : <Sparkles size={15} aria-hidden />}ביצוע
        </button>
      </form>

      {busy && !result && <p className="mk-fade-in mt-3 flex items-center gap-2.5 text-sm text-mk-muted-ink"><span className="mk-pulse-dot" />ה-AI עובד על הקטע…</p>}
      {error && <Notice tone="error" role="alert" className="mt-3">{error}</Notice>}

      {result && (
        <div className="mk-pop mt-3 rounded-xl border border-mk-border bg-mk-card">
          <div className="border-b border-mk-border px-4 py-2.5"><AiHeading>הצעת ה-AI</AiHeading></div>
          <AiWarnings warnings={result.warnings} title="שווה לבדוק לפני שמחליפים:" className="mx-4 mt-3" />
          <div className="max-h-[40vh] overflow-auto px-4 py-3">
            <MarkdownPreview source={result.suggestion} label="הצעת ה-AI" />
          </div>
          <div className="flex flex-wrap gap-2 border-t border-mk-border px-4 py-3">
            <button type="button" disabled={busy} onClick={() => void replace()} className="mk-btn mk-btn-primary">{busy ? <Spinner /> : null}החלפת הטקסט המסומן</button>
            <button type="button" disabled={busy} onClick={insertAfter} className="mk-btn mk-btn-secondary">הוספה אחרי</button>
            <button type="button" disabled={busy} onClick={() => setResult(null)} className="mk-btn mk-btn-ghost">ביטול</button>
          </div>
        </div>
      )}
    </div>
  );
}
