"use client";

import { ChatMessage } from "./ChatMessage";
import { ProposalCard } from "./ProposalCard";
import type { PendingTurn } from "./useStreamingReply";

/**
 * התור שבדרך: ההודעה שנשלחה, ומתחתיה התשובה כפי שהיא נכתבת — או "העוזר חושב..." עד שמגיע הטקסט הראשון (מודל חשיבה לא
 * כותב כלום עד שסיים לחשוב). הצעות שנוצרו בתור (שלב 6) מוצגות כבר עכשיו, אבל לא פעילות: אם התור לא יישמר (שגיאה, ביטול),
 * הן לא יקושרו להודעה ולא יופיעו בשיחה — ולכן אסור שיתבצעו לפני שהתשובה הסתיימה. אחרי שהתור נשמר, הדף מחליף את זה בהודעות
 * האמיתיות מהשרת ובכרטיסים הפעילים.
 */
export function PendingReply({ pending }: { pending: PendingTurn | null }) {
  if (!pending) return null;
  return (
    <>
      <ChatMessage message={{ id: "pending-user", role: "user", content: pending.prompt }} />
      {pending.text
        ? <div aria-busy="true"><ChatMessage message={{ id: "pending-reply", role: "assistant", content: pending.text }} streaming>
          {pending.proposals.map((p) => <ProposalCard key={p.id} proposal={p} onChange={() => {}} disabled />)}
        </ChatMessage></div>
        : <>
          <p role="status" className="mk-fade-in flex items-center gap-2.5 px-1 text-sm text-mk-muted-ink"><span className="mk-pulse-dot" /> העוזר חושב...</p>
          {pending.proposals.map((p) => <ProposalCard key={p.id} proposal={p} onChange={() => {}} disabled />)}
        </>}
    </>
  );
}
