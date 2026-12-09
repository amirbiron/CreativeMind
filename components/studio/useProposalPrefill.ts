"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { isStudioPrefill, type Studio, type StudioPrefill } from "@/lib/ai/tools/catalog";
import { isUuid } from "@/lib/uuid";

/**
 * מילוי הטופס של סטודיו מהצעה של ה-Copilot (שלב 6, הכלי open_studio): המשתמש אישר בכרטיס, והסטודיו נפתח עם ?proposal=<id>.
 * כאן הטופס נטען מהשרת (app/api/proposals/[id]) — רק הצעה שאושרה מחזירה טופס — ונכנס לשדות. **החלטה של אמיר (9.12.2026):**
 * מילוי בלבד; "צור" נשאר לחיצה של המשתמש.
 *
 * הפרמטר נקרא דרך useSearchParams ולא מ-window.location: בניווט בתוך האפליקציה (router.push מהכרטיס) זה המקור שמסונכרן
 * עם הנתיב החדש. לכן העמוד שמשתמש ב-hook עטוף ב-Suspense, כמו עמוד המסמכים (Next דורש את זה בעמוד שנבנה מראש).
 *
 * apply ו-onError נשמרים ב-ref: ה-effect רץ רק כשהמזהה משתנה, ולא בכל רינדור שבו הדף מעביר פונקציה חדשה. תשובה שמגיעה אחרי
 * שהדף ירד או שהמזהה התחלף — לא נכנסת (U2).
 */
export function useProposalPrefill<S extends Studio>(
  studio: S,
  apply: (prefill: Extract<StudioPrefill, { studio: S }>, projectId: string | null) => void,
  onError: (message: string) => void,
) {
  const id = useSearchParams().get("proposal");
  const handlers = useRef({ apply, onError });
  useEffect(() => { handlers.current = { apply, onError }; });

  useEffect(() => {
    if (!id) return;
    if (!isUuid(id)) {
      handlers.current.onError("הקישור להצעה לא תקין, ולכן הטופס לא מולא.");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/proposals/${encodeURIComponent(id)}`, { cache: "no-store" });
        const data: unknown = await res.json().catch(() => null);
        if (cancelled) return;
        const d = (typeof data === "object" && data !== null ? data : {}) as { prefill?: unknown; projectId?: unknown; error?: unknown };
        if (!res.ok) throw new Error(typeof d.error === "string" ? d.error : "");
        // הצעה של סטודיו אחר, הצעה שעוד לא אושרה (prefill: null), או טופס בצורה לא צפויה — לא ממלאים
        if (!isStudioPrefill(d.prefill) || d.prefill.studio !== studio) throw new Error("");
        handlers.current.apply(d.prefill as Extract<StudioPrefill, { studio: S }>, typeof d.projectId === "string" ? d.projectId : null);
      } catch (e) {
        if (!cancelled) handlers.current.onError(e instanceof Error && e.message ? e.message : "לא הצלחנו למלא את הטופס מההצעה. אפשר למלא אותו ידנית.");
      }
    })();
    return () => { cancelled = true; };
  }, [id, studio]);
}
