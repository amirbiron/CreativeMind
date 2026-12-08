"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bold, Check, Code, Columns2, Copy, Eye, Heading2, Highlighter, Italic, Link as LinkIcon, List, ListChecks,
  ListOrdered, Minus, PenLine, Quote, Sparkles, SquareCode, Strikethrough, Table,
} from "lucide-react";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { AiTools, type AiToolsProps } from "@/components/documents/AiTools";
import { codeBlock, horizontalRule, link, prefixLines, table, wrapSelection, type Edit, type Selection } from "@/lib/documents/format";
import { MAX_CONTENT_CHARS, charCount } from "@/lib/documents/limits";
import { setTaskChecked } from "@/lib/markdown/plugins/task-list";
import { linkScroll, type ScrollLink } from "@/lib/documents/scroll-sync";
import { copyText } from "@/lib/browser/clipboard";

/**
 * עורך Markdown אחד בשני מצבים, כמו שהוצע במסמך התכנון: קומפקטי בתוך הפרויקט (משטח היצירה), ומלא בסטודיו
 * המסמכים — כדי שלא יהיו שני עורכים לתחזק.
 *
 * - compact: עריכה / תצוגה, ומונה תווים.
 * - full: סרגל עריכה, עריכה / מפוצל / תצוגה, כלי AI, מונה תווים והעתקה.
 *
 * תיבת הטקסט מבוקרת (value/onChange). פעולות הסרגל והחלפות של AI עוברות דרך `insertText`, כך ש-Ctrl+Z מבטל אותן.
 *
 * במצב מפוצל במסך רחב לשני הצדדים יש גובה קבוע וגלילה משלהם, והם נגללים יחד לפי אחוזים (lib/documents/scroll-sync.ts).
 * כל עוד שני הצדדים גדלו עם התוכן ונגללו עם העמוד, הם היו מיושרים רק בהתחלה: כל בלוק שגבוה בתצוגה יותר מאשר במקור
 * (תרשים, טבלה, קוד ארוך) הזיז את כל מה שמתחתיו. במסך צר, שבו החלונות זה מתחת לזה, אין גובה קבוע ואין סנכרון.
 */

type View = "edit" | "split" | "preview";

export type MarkdownEditorProps = {
  value: string;
  onChange: (next: string) => void;
  mode: "compact" | "full";
  label: string;
  placeholder?: string;
  /** כלי AI — רק במצב המלא */
  ai?: Omit<AiToolsProps, "value" | "selection" | "apply" | "onClose">;
  footer?: ReactNode;
  className?: string;
};

/**
 * מחליף טווח בתיבת הטקסט כמו הקלדה: `execCommand('insertText')` שומר את היסטוריית הביטול של הדפדפן ומפעיל
 * אירוע input, ש-React מתרגם ל-onChange. ההגדרה של execCommand מסומנת כמיושנת, אבל זו הדרך היחידה להכניס טקסט
 * לתיבה בלי למחוק את ה-Undo; כשהיא לא נתמכת — setRangeText ואירוע input ידני (בלי היסטוריית ביטול).
 */
function applyToTextarea(textarea: HTMLTextAreaElement, edit: Edit) {
  textarea.focus();
  textarea.setSelectionRange(edit.start, edit.end);
  let inserted = false;
  try {
    inserted = edit.text === "" && edit.start === edit.end ? true : document.execCommand("insertText", false, edit.text);
  } catch {
    inserted = false;
  }
  if (!inserted) {
    textarea.setRangeText(edit.text, edit.start, edit.end, "end");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }
  textarea.setSelectionRange(edit.selectStart, edit.selectEnd);
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="mk-icon-btn h-11 w-11 rounded-[9px] md:h-9 md:w-9">
      {children}
    </button>
  );
}

export function MarkdownEditor({ value, onChange, mode, label, placeholder, ai, footer, className = "" }: MarkdownEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewPaneRef = useRef<HTMLDivElement>(null);
  const scrollLinkRef = useRef<ScrollLink | null>(null);
  const [wide, setWide] = useState(false);
  const [view, setView] = useState<View>(mode === "full" ? "split" : "edit");
  const [selection, setSelection] = useState<Selection>({ start: 0, end: 0 });
  const [aiOpen, setAiOpen] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  // הערך העדכני, לפונקציות שנקראות מתוך מאזינים (סימון משימה בתצוגה)
  const valueRef = useRef(value);
  useEffect(() => { valueRef.current = value; }, [value]);

  // במסך צר שני חלונות זה לצד זה צפופים מדי: המצב המלא מתחיל שם בעריכה
  useEffect(() => {
    if (mode === "full" && window.matchMedia("(max-width: 767px)").matches) setView("edit");
  }, [mode]);

  // אותו גבול כמו md של Tailwind (--breakpoint-md: 48rem), שממנו שני החלונות עומדים זה לצד זה
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 48rem)");
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const syncScroll = mode === "full" && view === "split" && wide;
  useEffect(() => {
    const editor = textareaRef.current;
    const pane = previewPaneRef.current;
    if (!syncScroll || !editor || !pane) return;
    const link = linkScroll(editor, pane);
    scrollLinkRef.current = link;
    link.alignPreview();
    return () => {
      link.dispose();
      scrollLinkRef.current = null;
    };
  }, [syncScroll]);

  // כל שינוי במקור מפעיל רינדור של התצוגה. אחרי האפקט של הסנכרון, כדי שגם הרינדור הראשון אחרי החיבור ייספר
  useEffect(() => {
    scrollLinkRef.current?.renderStarted();
  }, [value]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(""), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function currentSelection(): Selection {
    const t = textareaRef.current;
    return t ? { start: t.selectionStart, end: t.selectionEnd } : selection;
  }

  function apply(make: (value: string, sel: Selection) => Edit) {
    const t = textareaRef.current;
    if (!t) return;
    if (view === "preview") setView(mode === "full" ? "split" : "edit");
    applyToTextarea(t, make(t.value, currentSelection()));
    setSelection(currentSelection());
  }

  function applyEdit(edit: Edit) {
    const t = textareaRef.current;
    if (!t) return false;
    applyToTextarea(t, edit);
    setSelection(currentSelection());
    return true;
  }

  function toggleTask(line: number, checked: boolean) {
    const next = setTaskChecked(valueRef.current, line, checked);
    // השורה כבר אינה משימה (המקור השתנה מאז הרינדור) — לא נוגעים במקור, והרינדור הבא יחזיר את התיבה למצבה
    if (next !== null) onChange(next);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "b") { e.preventDefault(); apply((v, s) => wrapSelection(v, s, "**", "טקסט מודגש")); }
    else if (key === "i") { e.preventDefault(); apply((v, s) => wrapSelection(v, s, "_", "טקסט נטוי")); }
    else if (key === "k") { e.preventDefault(); apply(link); }
  }

  const count = charCount(value);
  const tooLong = count > MAX_CONTENT_CHARS;
  const showEditor = view !== "preview";
  const showPreview = view !== "edit";
  const split = view === "split";
  // גובה לכל חלון. במצב מפוצל במסך רחב הגובה בא מהרשת (גובה קבוע), ולכן התיבה לא נמתחת ביד — זה היה שובר את היישור
  const paneHeight = mode === "full" ? "min-h-[58vh]" : "min-h-72";
  const splitPane = split ? "md:min-h-0" : "";

  const views: { id: View; label: string; icon: ReactNode }[] = mode === "full"
    ? [
      { id: "edit", label: "עריכה", icon: <PenLine size={15} aria-hidden /> },
      { id: "split", label: "מפוצל", icon: <Columns2 size={15} aria-hidden /> },
      { id: "preview", label: "תצוגה", icon: <Eye size={15} aria-hidden /> },
    ]
    : [
      { id: "edit", label: "עריכה", icon: <PenLine size={15} aria-hidden /> },
      { id: "preview", label: "תצוגה", icon: <Eye size={15} aria-hidden /> },
    ];

  return (
    <div className={`flex min-w-0 flex-col ${className}`}>
      {mode === "full" && (
        <div className="flex items-center gap-2 border-b border-mk-border pb-2">
          {/* במסך צר הכלים נגללים לרוחב בשורה אחת, במקום שלוש שורות; כפתור ה-AI נשאר גלוי מחוץ לגלילה */}
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto md:flex-wrap md:overflow-visible" role="toolbar" aria-label="עיצוב טקסט">
            <ToolButton label="מודגש (Ctrl+B)" onClick={() => apply((v, s) => wrapSelection(v, s, "**", "טקסט מודגש"))}><Bold size={16} /></ToolButton>
            <ToolButton label="נטוי (Ctrl+I)" onClick={() => apply((v, s) => wrapSelection(v, s, "_", "טקסט נטוי"))}><Italic size={16} /></ToolButton>
            <ToolButton label="קו חוצה" onClick={() => apply((v, s) => wrapSelection(v, s, "~~", "טקסט מחוק"))}><Strikethrough size={16} /></ToolButton>
            <ToolButton label="מרקר" onClick={() => apply((v, s) => wrapSelection(v, s, "==", "טקסט מודגש במרקר"))}><Highlighter size={16} /></ToolButton>
            <span className="mx-1 h-6 w-px shrink-0 bg-mk-border" aria-hidden />
            <ToolButton label="כותרת" onClick={() => apply((v, s) => prefixLines(v, s, "heading"))}><Heading2 size={16} /></ToolButton>
            <ToolButton label="רשימה" onClick={() => apply((v, s) => prefixLines(v, s, "bullet"))}><List size={16} /></ToolButton>
            <ToolButton label="רשימה ממוספרת" onClick={() => apply((v, s) => prefixLines(v, s, "numbered"))}><ListOrdered size={16} /></ToolButton>
            <ToolButton label="רשימת משימות" onClick={() => apply((v, s) => prefixLines(v, s, "task"))}><ListChecks size={16} /></ToolButton>
            <ToolButton label="ציטוט" onClick={() => apply((v, s) => prefixLines(v, s, "quote"))}><Quote size={16} /></ToolButton>
            <span className="mx-1 h-6 w-px shrink-0 bg-mk-border" aria-hidden />
            <ToolButton label="קוד בשורה" onClick={() => apply((v, s) => wrapSelection(v, s, "`", "קוד"))}><Code size={16} /></ToolButton>
            <ToolButton label="בלוק קוד" onClick={() => apply(codeBlock)}><SquareCode size={16} /></ToolButton>
            <ToolButton label="קישור (Ctrl+K)" onClick={() => apply(link)}><LinkIcon size={16} /></ToolButton>
            <ToolButton label="טבלה" onClick={() => apply(table)}><Table size={16} /></ToolButton>
            <ToolButton label="קו מפריד" onClick={() => apply(horizontalRule)}><Minus size={16} /></ToolButton>
          </div>
          {ai && (
            <button
              type="button"
              onClick={() => { setSelection(currentSelection()); setAiOpen((o) => !o); }}
              aria-expanded={aiOpen}
              className="mk-btn mk-btn-sm shrink-0 rounded-full border border-mk-ai/20 bg-mk-ai-bg text-mk-ai-ink hover:bg-mk-ai/10"
            >
              <Sparkles size={14} className="mk-twinkle text-mk-ai" aria-hidden /> כלי AI
            </button>
          )}
        </div>
      )}

      {ai && aiOpen && (
        <AiTools
          {...ai}
          value={value}
          selection={selection}
          apply={applyEdit}
          onClose={() => setAiOpen(false)}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
        <div className="mk-seg" role="group" aria-label="מצב תצוגה">
          {views.map((v) => (
            <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)} className="mk-seg-item">
              {v.icon}{v.label}
            </button>
          ))}
        </div>
        {split && <span className="hidden text-xs text-mk-muted-ink md:inline">Markdown מימין · תצוגה משמאל</span>}
      </div>

      {/*
        הגובה הקבוע במצב מפוצל: גובה המסך פחות 8rem — הכותרת הדביקה של העמוד (4rem), התוויות מעל החלונות ושורת המונה
        מתחתם — כך שכשהעורך בראש המסך, שני החלונות ושורת המונה נכנסים בו. לא פחות מ-26rem במסך נמוך.
        flex-none: הרשת היא פריט flex, ו-flex-1 קובע flex-basis שגובר על height — בלעדיו הגובה הקבוע לא חל, והחלונות גדלו
        לגובה המסמך כולו (נמדד: 7,895px).
      */}
      <div data-editor-grid className={`grid min-h-0 flex-1 gap-3 ${split ? "md:h-[calc(100dvh-8rem)] md:min-h-[26rem] md:flex-none md:grid-cols-2" : ""}`}>
        <div className={showEditor ? "flex min-h-0 min-w-0 flex-col" : "hidden"}>
          {split && <p className="mb-1.5 text-xs text-mk-muted-ink">Markdown</p>}
          {/*
            כיוון לכל שורה בנפרד — השיטה של Markdown-Docs (editorPane ב-index.html שם): dir="auto" ו-unicode-bidi:
            plaintext. כל שורה מקבלת את הכיוון של התו החזק הראשון שבה, ולכן שורות קוד (def foo():, flowchart LR,
            ```python) משמאל לימין, ושורות עבריות מימין לשמאל. שורה בלי תו חזק — גדר סוגרת ```, סוגר }, מספרים, שורה
            ריקה — מקבלת בכרומיום משמאל לימין, בלי קשר לכיוון התיבה (נמדד; התקן, CSS Text 3 סעיף 8.3, אומר להמשיך את
            השורה שמעליה, וכרומיום לא מממש את זה). לכן גדר סוגרת נשארת בצד של הקוד, אבל בשורה ריקה הסמן עומד משמאל עד
            שמקלידים בה אות עברית.

            עד דצמבר 2026 הכיוון היה rtl קבוע לכל התיבה, וכל הקוד במקור היה מיושר לימין. plaintext נמדד אז ונפסל בגלל
            המחיר שלו, וזה עדיין המחיר: שורה עברית שהתו החזק הראשון בה לטיני — מילה באנגלית, קוד בשורה, `- [x]`,
            `::: info` — מיושרת לשמאל. ההחלטה: יישור נכון של הקוד חשוב יותר מזה. עורך עם כיוון לפי סוג התוכן (כל
            בלוק קוד משמאל, כל השאר מימין, כמו rtlExceptCodeBlocks ב-Ck) דורש CodeMirror, ונדחה בשביל עורך קליל.

            dir="auto" ולא rtl, כמו ב-Markdown-Docs: הכיוון של התיבה כולה נקבע מהתו החזק הראשון במסמך. על השורות הוא לא
            משפיע (נמדד: אותן תוצאות עם rtl). הוא קובע את הצד של פס הגלילה ואת ה-placeholder: במסמך ריק הכיוון ltr (HTML,
            "auto directionality" של textarea), ולכן ה-placeholder מיושר לשמאל עד האות העברית הראשונה.
          */}
          <textarea
            ref={textareaRef}
            aria-label={label}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onSelect={(e) => setSelection({ start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd })}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            spellCheck
            dir="auto"
            style={{ unicodeBidi: "plaintext" }}
            className={`mk-input flex-1 resize-y text-[15px] leading-[1.8] md:text-[15px] ${paneHeight} ${splitPane} ${split ? "md:resize-none" : ""}`}
          />
        </div>
        {showPreview && (
          <div className="flex min-h-0 min-w-0 flex-col">
            {split && <p className="mb-1.5 text-xs text-mk-muted-ink">תצוגה מקדימה</p>}
            <div ref={previewPaneRef} data-preview-pane className={`flex-1 overflow-auto rounded-[10px] border border-mk-border bg-mk-card px-4 py-3.5 md:px-5 ${paneHeight} ${splitPane}`}>
              {value.trim()
                ? <MarkdownPreview source={value} onToggleTask={toggleTask} onRendered={() => scrollLinkRef.current?.renderDone()} />
                : <p className="text-sm text-mk-muted">אין עדיין מה להציג.</p>}
            </div>
          </div>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className={`mk-meta ${tooLong ? "text-mk-accent-ink" : ""}`} aria-live="polite">
          {count.toLocaleString("he-IL")} תווים
          {tooLong && ` · מעל התקרה של ${MAX_CONTENT_CHARS.toLocaleString("he-IL")}, ולכן לא יישמר`}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {footer}
          <button
            type="button"
            disabled={!value}
            onClick={async () => setCopied((await copyText(value)) ? "ok" : "fail")}
            className="mk-btn mk-btn-ghost mk-btn-sm"
          >
            {copied === "ok" ? <Check size={14} className="text-mk-success" /> : <Copy size={14} />}
            {copied === "ok" ? "הועתק" : copied === "fail" ? "ההעתקה נכשלה" : "העתקה"}
          </button>
        </div>
      </div>
    </div>
  );
}
