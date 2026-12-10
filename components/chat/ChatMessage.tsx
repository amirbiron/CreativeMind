"use client";

import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { plainTextDir } from "@/lib/markdown/plugins/block-dir";

/**
 * בועה אחת בשיחה עם העוזר — רכיב אחד לעמוד הבית ולעמוד הפרויקט, כדי ששני העמודים לא יתחילו להיראות אחרת.
 *
 * - תשובת העוזר (`role === "assistant"`) מוצגת כ-Markdown, דרך אותו צינור של עורך המסמכים (MarkdownPreview:
 *   markdown-it, ‏DOMPurify, כיוון לבלוקי קוד), בפרופיל `chat`. בפרופיל הזה לכל בלוק יש כיוון לפי האותיות שבו
 *   (lib/markdown/plugins/block-dir.ts). `docId` הוא מזהה ההודעה, כדי שמזהי הערות שוליים לא יתנגשו בין תשובות.
 * - הודעת המשתמש נשארת טקסט רגיל: מי שמקליד כוכבית לא מתכוון להדגשה. הכיוון שלה: `rtl` כשיש בה עברית, ו-`auto`
 *   כשאין (plainTextDir). `dir="auto"` לבדו היה מציג משמאל לימין הודעה עברית שמתחילה במילה באנגלית.
 *
 * `children` — פעולות מתחת לבועה (בעמוד הפרויקט: "הוספה למשטח היצירה", שמעתיק את ה-Markdown הגולמי).
 * `streaming` — התשובה עדיין נכתבת (PendingReply): הרינדור ב-throttle, כדי שהטקסט יגדל על המסך בזמן הזרם (MarkdownPreview).
 * `contentHidden` — תשובה של "תן לי השראה": הרעיונות מוצגים ככרטיסים ב-children (components/chat/IdeaCards.tsx), והטקסט —
 *   שנשמר בשביל ההיסטוריה של העוזר — לא מוצג פעמיים.
 */
export type ChatMessageData = { id: string; role: string; content: string };

export function ChatMessage({ message, children, streaming = false, contentHidden = false }: { message: ChatMessageData; children?: ReactNode; streaming?: boolean; contentHidden?: boolean }) {
  const mine = message.role === "user";
  return (
    <article className={"mk-pop rounded-xl border p-3.5 " + (mine ? "border-mk-border bg-mk-hover/60" : "border-mk-ai/20 bg-mk-ai-bg")}>
      <p className={"mb-1.5 flex items-center gap-1.5 text-xs " + (mine ? "text-mk-muted-ink" : "text-mk-ai-ink")}>
        {!mine && <Sparkles size={12} aria-hidden />}
        {mine ? "אני" : "העוזר"}
      </p>
      {contentHidden ? null : message.role === "assistant"
        ? <MarkdownPreview source={message.content} profile="chat" docId={message.id} label="תשובת העוזר" className="md-chat" throttle={streaming} />
        : <p dir={plainTextDir(message.content)} className="whitespace-pre-wrap break-words text-[14.5px] leading-7 text-mk-fg-body">{message.content}</p>}
      {children}
    </article>
  );
}
