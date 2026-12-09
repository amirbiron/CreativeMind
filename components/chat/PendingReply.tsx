"use client";

import { ChatMessage } from "./ChatMessage";

/**
 * התור שבדרך: ההודעה שנשלחה, ומתחתיה התשובה כפי שהיא נכתבת — או "העוזר חושב..." עד שמגיע הטקסט הראשון (מודל חשיבה לא
 * כותב כלום עד שסיים לחשוב). אחרי שהתור נשמר, הדף מחליף את זה בהודעות האמיתיות מהשרת.
 */
export function PendingReply({ pending }: { pending: { prompt: string; text: string } | null }) {
  if (!pending) return null;
  return (
    <>
      <ChatMessage message={{ id: "pending-user", role: "user", content: pending.prompt }} />
      {pending.text
        ? <div aria-busy="true"><ChatMessage message={{ id: "pending-reply", role: "assistant", content: pending.text }} streaming /></div>
        : <p role="status" className="mk-fade-in flex items-center gap-2.5 px-1 text-sm text-mk-muted-ink"><span className="mk-pulse-dot" /> העוזר חושב...</p>}
    </>
  );
}
