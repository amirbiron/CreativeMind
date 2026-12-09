"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isRunView, type RunView } from "@/lib/runs/view";

/**
 * הנהג של עמוד הריצה (שלב 7): טוען את הריצה, ומקדם אותה שלב אחרי שלב — POST advance בלולאה (app/api/runs/[id]) — כל עוד היא
 * פעילה. המצב כולו בשרת: הדף רק מבקש "השלב הבא", ולכן אם הוא נסגר הריצה מחכה, ופתיחה מחדש ממשיכה מאותו מקום (המפרט V2: "הריצה
 * מהדפדפן, המצב בשרת"). שתי לשוניות על אותה ריצה לא מריצות שלב פעמיים: התפיסה במסד נועלת (claim_workflow_step), והשנייה מקבלת busy.
 *
 * - ran / lease_lost — ממשיכים מיד לשלב הבא.
 * - busy — שלב רץ במקום אחר (לשונית אחרת, או בקשה קודמת שעוד לא חזרה): מחכים POLL_MS ומנסים שוב, עד MAX_POLLS (כ-10 דקות — יותר
 *   מהשלב הארוך ביותר: תמונה, עד 4 דקות), ואז עוצרים ומציעים לרענן.
 * - awaiting_approval, succeeded, failed, cancelled, blocked — עוצרים. בחירת שם או ניסיון חוזר מתחילים את הלולאה מחדש (restart).
 *
 * הלולאה רצה בתוך effect עם דגל ביטול: כשהדף יורד או שהלולאה מתחילה מחדש, אף setState לא קורה אחרי await (U2). פעולה של המשתמש
 * (בחירה, עצירה, ניסיון חוזר) מחזירה את הריצה העדכנית, והיא נכנסת דרך apply — מקור אחד למצב.
 */

const POLL_MS = 3000;
const MAX_POLLS = 200;
const ACTIVE: ReadonlySet<string> = new Set(["queued", "running"]);

export type DriverState = {
  run: RunView | null;
  /** הלולאה מחכה לתשובה מהשרת (שלב רץ) */
  driving: boolean;
  error: string;
  /** הלולאה עצרה על busy יותר מדי זמן — הדף מציע לרענן */
  stalled: boolean;
};

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const data: unknown = await res.json().catch(() => null);
  return { ok: res.ok, data: typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {} };
}

const errorOf = (data: Record<string, unknown>, fallback: string) => (typeof data.error === "string" ? data.error : fallback);

export function useRunDriver(id: string) {
  const [state, setState] = useState<DriverState>({ run: null, driving: false, error: "", stalled: false });
  // עולה כדי להתחיל את הלולאה מחדש (אחרי בחירה, ניסיון חוזר, או רענון אחרי stalled)
  const [rev, setRev] = useState(0);
  const url = `/api/runs/${encodeURIComponent(id)}`;
  // הדף עדיין מוצג — לפעולות של המשתמש, שהתשובה שלהן יכולה לחזור אחרי שהדף ירד (U2)
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    let cancelled = false;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      try {
        const loaded = await call(url);
        if (cancelled) return;
        if (!loaded.ok || !isRunView(loaded.data.run)) {
          setState((s) => ({ ...s, error: errorOf(loaded.data, "טעינת הריצה נכשלה."), driving: false }));
          return;
        }
        let run: RunView = loaded.data.run;
        setState({ run, driving: false, error: "", stalled: false });
        let polls = 0;
        while (!cancelled && ACTIVE.has(run.status)) {
          setState((s) => ({ ...s, driving: true }));
          const res = await call(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "advance" }) });
          if (cancelled) return;
          if (isRunView(res.data.run)) run = res.data.run;
          if (!res.ok) {
            setState({ run, driving: false, error: errorOf(res.data, "לא הצלחנו להתקדם בריצה. נסו שוב בעוד רגע."), stalled: false });
            return;
          }
          const outcome = typeof res.data.outcome === "object" && res.data.outcome !== null ? String((res.data.outcome as { status?: unknown }).status) : "";
          setState({ run, driving: false, error: "", stalled: false });
          if (outcome === "ran" || outcome === "lease_lost") { polls = 0; continue; }
          if (outcome !== "busy") break;
          polls += 1;
          if (polls >= MAX_POLLS) { setState((s) => ({ ...s, stalled: true })); return; }
          await wait(POLL_MS);
        }
      } catch {
        // תקלת רשת: הריצה בשרת לא נפגעת (השלב, אם רץ, נרשם שם); הדף מציג שגיאה ומציע לנסות שוב
        if (!cancelled) setState((s) => ({ ...s, driving: false, error: "החיבור לשרת נכשל. נסו שוב בעוד רגע." }));
      }
    })();
    return () => { cancelled = true; };
  }, [url, rev]);

  const restart = useCallback(() => setRev((n) => n + 1), []);

  /** פעולה של המשתמש (choose, cancel, retry). הריצה שחוזרת — גם בשגיאה — נכנסת למצב; אחרי בחירה וניסיון חוזר הלולאה מתחילה מחדש */
  const act = useCallback(async (body: Record<string, unknown>): Promise<boolean> => {
    try {
      const res = await call(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!alive.current) return res.ok;
      const run = isRunView(res.data.run) ? res.data.run : null;
      setState((s) => ({ ...s, run: run ?? s.run, error: res.ok ? "" : errorOf(res.data, "הפעולה נכשלה. נסו שוב.") }));
      if (res.ok && body.action !== "cancel") setRev((n) => n + 1);
      return res.ok;
    } catch {
      if (alive.current) setState((s) => ({ ...s, error: "החיבור לשרת נכשל. נסו שוב בעוד רגע." }));
      return false;
    }
  }, [url]);

  return { ...state, act, restart };
}
