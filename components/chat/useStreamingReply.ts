"use client";

import { useEffect, useRef, useState } from "react";
import { sendChatTurn } from "@/lib/ai/chat-stream-client";
import type { ChatMessageWire, ProposalView } from "@/lib/ai/chat-events";

/** מה שמוצג בזמן שהתשובה נכתבת: ההודעה שנשלחה, הטקסט שהגיע עד עכשיו, וההצעות שנוצרו בתור (שלב 6) */
export type PendingTurn = { prompt: string; text: string; proposals: ProposalView[] };

/** תור שנשמר: שתי ההודעות, וההצעות של התור — מקושרות כבר להודעת העוזר (messageId), כמו כשהשיחה נטענת מהשרת */
export type SavedTurn = { messages: ChatMessageWire[]; proposals: ProposalView[] };

/**
 * שליחת הודעה לעוזר עם תשובה בזמן אמת — hook אחד לעמוד הבית ולעמוד הפרויקט.
 *
 * pending — מה שמוצג בזמן שהתשובה נכתבת: ההודעה שנשלחה, הטקסט שהגיע עד עכשיו ("" — העוזר עדיין חושב), וכרטיסי ההצעות
 * של התור (עדיין לא פעילים — PendingReply). כשהתשובה הושלמה, send מחזיר את שתי ההודעות שנשמרו ואת ההצעות, מקושרות להודעת
 * העוזר, והדף מוסיף אותן לשיחה; pending מתנקה בכל מקרה, גם בשגיאה, כך שטקסט חלקי לא נשאר על המסך כאילו הוא תשובה — וגם
 * הכרטיסים של תור שלא נשמר נעלמים: הם לא קושרו להודעה, ולא יופיעו בשיחה גם אחרי טעינה (lib/ai/tools/proposals.ts).
 *
 * העדכון של הטקסט על המסך מוגבל לפעם אחת לכל פריים (requestAnimationFrame): תשובה ארוכה מגיעה במאות חתיכות, וכל
 * עדכון מרנדר מחדש את ה-Markdown. ביציאה מהדף הבקשה מבוטלת (AbortController), והשרת עוצר את הקריאה למודל.
 */
export function useStreamingReply() {
  const [pending, setPending] = useState<PendingTurn | null>(null);
  const latest = useRef("");
  const frame = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelAnimationFrame(frame.current);
      abort.current?.abort();
    };
  }, []);

  async function send(url: string, body: Record<string, unknown>, prompt: string): Promise<SavedTurn> {
    // הדף כבר ירד (למשל, המשתמש יצא בזמן שהשיחה נפתחה, לפני השליחה): לא מתחילים בקשה שאף אחד לא יבטל.
    // אותו ביטול כמו ביציאה באמצע — AbortError, שהדף לא מציג כשגיאה (isAbort)
    if (!mounted.current) throw new DOMException("הדף נסגר לפני השליחה", "AbortError");
    abort.current = new AbortController();
    latest.current = "";
    setPending({ prompt, text: "", proposals: [] });
    const proposals: ProposalView[] = [];
    try {
      const messages = await sendChatTurn(url, body, {
        onProposal: (proposal) => {
          proposals.push(proposal);
          if (mounted.current) setPending((p) => (p ? { ...p, proposals: [...proposals] } : p));
        },
        onDelta: (text) => {
          latest.current = text;
          if (frame.current) return;
          frame.current = requestAnimationFrame(() => {
            frame.current = 0;
            if (mounted.current) setPending((p) => (p ? { ...p, text: latest.current } : p));
          });
        },
      }, abort.current.signal);
      // השרת קישר את ההצעות להודעת העוזר אחרי השמירה (attach_action_proposals); כאן אותו קישור, כדי שהכרטיסים יופיעו
      // מתחת לתשובה בלי לטעון את השיחה מחדש
      const reply = messages.find((m) => m.role === "assistant");
      return { messages, proposals: reply ? proposals.map((p) => ({ ...p, messageId: reply.id })) : [] };
    } finally {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      abort.current = null;
      if (mounted.current) setPending(null);
    }
  }

  return { pending, send };
}

/** ביטול (יציאה מהדף) — לא שגיאה שמציגים */
export function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}
