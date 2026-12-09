"use client";

import { useEffect, useRef } from "react";
import type { MarkdownProfile } from "@/lib/markdown/renderer";

/**
 * תצוגה של מסמך Markdown מרונדר. הרינדור קורה רק בדפדפן (DOMPurify צריך DOM), אחרי כל שינוי במקור, עם השהיה
 * קצרה בזמן הקלדה כדי לא לרנדר על כל תו. מנוע הרינדור (markdown-it, highlight.js, DOMPurify) נטען בפעם הראשונה
 * שתצוגה מוצגת, ולא עם העמוד — במשטח היצירה, למשל, העורך נפתח במצב עריכה.
 *
 * - `onToggleTask(line, checked)` — סימון משימה בתצוגה. בלעדיו תיבות הסימון מושבתות.
 * - `onRendered()` — נקרא כשהרינדור, כולל דיאגרמות, הסתיים. משמש להדפסה.
 * - `profile` — `document` (ברירת המחדל) או `chat` לתשובות העוזר; `docId` — מזהה המסמך בתוך העמוד, כשיש בו כמה
 *   מסמכים מרונדרים (lib/markdown/renderer.ts).
 * - `throttle` — לתשובה שמגיעה בזרם. בברירת המחדל ההשהיה מתחילה מחדש בכל שינוי (debounce): מתאים להקלדה, שבה מחכים
 *   להפסקה. בזרם השינויים מגיעים בתדירות גבוהה מההשהיה (עדכון לכל פריים), ואז debounce לא מרנדר אף פעם עד שהזרם נעצר —
 *   הטקסט נשאר תקוע בחתיכה הראשונה. עם throttle שינוי לא דוחה רינדור שכבר תוזמן: רינדור אחד לכל `delay` לכל היותר,
 *   תמיד של המקור האחרון.
 */
export function MarkdownPreview({
  source,
  onToggleTask,
  onRendered,
  delay = 120,
  className = "",
  label = "תצוגה מקדימה של המסמך",
  profile = "document",
  docId,
  throttle = false,
}: {
  source: string;
  onToggleTask?: (line: number, checked: boolean) => void;
  onRendered?: () => void;
  delay?: number;
  className?: string;
  label?: string;
  profile?: MarkdownProfile;
  docId?: string;
  throttle?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // מתי התחיל הרינדור האחרון — במצב throttle ההשהיה נמדדת ממנו, ולא מהשינוי האחרון
  const lastRun = useRef(0);
  // הפונקציות האחרונות שהתקבלו, כדי שהמאזין והרינדור לא ייקשרו לסגירה ישנה
  const toggleRef = useRef(onToggleTask);
  const renderedRef = useRef(onRendered);
  useEffect(() => {
    toggleRef.current = onToggleTask;
    renderedRef.current = onRendered;
  });

  const interactive = Boolean(onToggleTask);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // דגל ביטול לכל ריצה: רינדור שהוחלף (או שהרכיב ירד מהעמוד) לא כותב יותר — גם לא החלק האסינכרוני של הדיאגרמות
    let cancelled = false;
    const isStale = () => cancelled;
    const run = async () => {
      if (isStale()) return;
      lastRun.current = Date.now();
      try {
        const { renderInto } = await import("@/lib/markdown/render-into");
        if (isStale()) return;
        await renderInto(el, source, { interactiveTasks: interactive, isStale, profile, docId });
        if (!isStale()) renderedRef.current?.();
      } catch (err) {
        // חריגה בצינור עצמו (לא בבלוק בודד — אלה נתפסים בתוכו), או מנוע שלא נטען: מציגים את המקור כטקסט, ולא עמוד ריק
        console.warn("markdown render failed", err);
        if (!isStale()) el.textContent = source;
      }
    };
    // רינדור ראשון מיד, ושינויים אחריו בהשהיה. ב-throttle — מה שנשאר מההשהיה מאז הרינדור האחרון, כך שהטיימר שמתבטל
    // בשינוי הבא מתוזמן מחדש לאותה נקודה, ולא נדחה
    const wait = throttle ? Math.max(0, delay - (Date.now() - lastRun.current)) : delay;
    const timer = el.childNodes.length === 0 ? (void run(), null) : window.setTimeout(() => void run(), wait);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [source, interactive, delay, profile, docId, throttle]);

  // סימון משימה: מאזין אחד על המכל, כי התוכן מתחלף בכל רינדור
  useEffect(() => {
    const el = ref.current;
    if (!el || !interactive) return;
    const onChange = (event: Event) => {
      const box = event.target;
      if (!(box instanceof HTMLInputElement) || !box.classList.contains("task-list-item-checkbox")) return;
      const line = Number(box.dataset.taskLine);
      if (!Number.isInteger(line)) return;
      toggleRef.current?.(line, box.checked);
    };
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, [interactive]);

  return <div ref={ref} className={`md-content ${className}`} role="document" aria-label={label} />;
}
