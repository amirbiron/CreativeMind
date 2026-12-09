"use client";

import { useEffect, useRef, useState } from "react";
import { sendChatTurn } from "@/lib/ai/chat-stream-client";
import type { ChatMessageWire } from "@/lib/ai/chat-events";

/**
 * שליחת הודעה לעוזר עם תשובה בזמן אמת — hook אחד לעמוד הבית ולעמוד הפרויקט.
 *
 * pending — מה שמוצג בזמן שהתשובה נכתבת: ההודעה שנשלחה, והטקסט שהגיע עד עכשיו ("" — העוזר עדיין חושב). כשהתשובה
 * הושלמה, send מחזיר את שתי ההודעות שנשמרו, והדף מוסיף אותן לשיחה; pending מתנקה בכל מקרה, גם בשגיאה, כך שטקסט חלקי
 * לא נשאר על המסך כאילו הוא תשובה.
 *
 * העדכון של הטקסט על המסך מוגבל לפעם אחת לכל פריים (requestAnimationFrame): תשובה ארוכה מגיעה במאות חתיכות, וכל
 * עדכון מרנדר מחדש את ה-Markdown. ביציאה מהדף הבקשה מבוטלת (AbortController), והשרת עוצר את הקריאה למודל.
 */
export function useStreamingReply() {
  const [pending, setPending] = useState<{ prompt: string; text: string } | null>(null);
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

  async function send(url: string, body: Record<string, unknown>, prompt: string): Promise<ChatMessageWire[]> {
    // הדף כבר ירד (למשל, המשתמש יצא בזמן שהשיחה נפתחה, לפני השליחה): לא מתחילים בקשה שאף אחד לא יבטל.
    // אותו ביטול כמו ביציאה באמצע — AbortError, שהדף לא מציג כשגיאה (isAbort)
    if (!mounted.current) throw new DOMException("הדף נסגר לפני השליחה", "AbortError");
    abort.current = new AbortController();
    latest.current = "";
    setPending({ prompt, text: "" });
    try {
      return await sendChatTurn(url, body, {
        onDelta: (text) => {
          latest.current = text;
          if (frame.current) return;
          frame.current = requestAnimationFrame(() => {
            frame.current = 0;
            if (mounted.current) setPending((p) => (p ? { ...p, text: latest.current } : p));
          });
        },
      }, abort.current.signal);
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
