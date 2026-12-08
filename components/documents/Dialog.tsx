"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/**
 * חלון מודאלי בסגנון מודאל ה-Capture של Mark_Design: scrim כהה עם טשטוש, משטח card ברדיוס 16px וצל המודאל.
 * הפוקוס נלכד בתוכו (Tab ו-Shift+Tab), Esc ולחיצה על הרקע סוגרים, והפוקוס חוזר לאלמנט שפתח אותו.
 */
export function Dialog({ title, onClose, children, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const root = panel.current;
    root?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !root) return;
      const focusable = Array.from(root.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"))
        .filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-8">
      <button type="button" aria-label="סגירה" tabIndex={-1} onClick={() => closeRef.current()} className="mk-fade-in absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        className="mk-pop relative flex max-h-[calc(100dvh-54px)] w-full max-w-3xl flex-col rounded-t-[22px] border border-b-0 border-mk-border bg-mk-card shadow-mk-modal md:max-h-[calc(100dvh-4rem)] md:rounded-2xl md:border-b"
      >
        <div className="flex items-center justify-between gap-3 border-b border-mk-border px-4 py-3 md:px-[22px]">
          <h2 className="min-w-0 text-[17px] text-mk-fg">{title}</h2>
          <button type="button" data-autofocus onClick={() => closeRef.current()} className="mk-icon-btn" aria-label="סגירה"><X size={18} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-4 py-4 md:px-[22px]">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-mk-border px-4 py-3 md:px-[22px]">{footer}</div>}
      </div>
    </div>
  );
}
