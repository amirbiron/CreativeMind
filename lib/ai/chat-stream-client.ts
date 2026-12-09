import { CHAT_ERROR_MESSAGES, ChatStreamError, lineSplitter, parseChatEvent, type ChatMessageWire, type ChatStatusCode, type ProposalView } from "./chat-events.ts";

/**
 * שליחת הודעה לעוזר וקריאת התשובה בזמן אמת — פונקציה אחת לעמוד הבית ולעמוד הפרויקט (חוזה האירועים ב-chat-events.ts).
 *
 * - תשובה שאינה זרם (סטטוס שגיאה, או JSON) היא שגיאה שקרתה לפני שהתחילה התשובה: ההודעה בעברית מהשרת נזרקת כמו שהיא.
 * - בזמן הזרם: onStatus כשהעוזר חושב, ו-onDelta עם כל הטקסט שהצטבר עד עכשיו (לא רק החתיכה האחרונה), כדי שהדף פשוט
 *   יציג אותו. onProposal — הצעת פעולה שנוצרה בתור (שלב 6), כדי שהכרטיס יופיע כבר בזמן שהתשובה נכתבת.
 * - completed — מחזירה את שתי ההודעות שנשמרו, ואת ההצעות שקושרו להודעת העוזר (ומספר ההצעות שלא קושרו). ‏error — זורקת את
 *   ההודעה לפי הקוד. זרם שנגמר בלי אחד מהם (החיבור נקטע)
 *   — זורקת. בשום מקרה טקסט חלקי לא מוחזר כתשובה סופית (החוזה: "אל תציג פלט חלקי כתוצר סופי").
 *
 * signal — לביטול מהדף (למשל כשעוברים לשיחה אחרת באמצע). ביטול זורק AbortError, והדף לא מציג אותו כשגיאה.
 */
export type ChatTurnResult = { messages: ChatMessageWire[]; proposals: ProposalView[]; unattachedProposals: number };

export async function sendChatTurn(
  url: string,
  body: Record<string, unknown>,
  handlers: { onStatus?: (code: ChatStatusCode) => void; onDelta?: (text: string) => void; onProposal?: (proposal: ProposalView) => void } = {},
  signal?: AbortSignal,
): Promise<ChatTurnResult> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("application/x-ndjson") || !res.body) {
    const data: unknown = await res.json().catch(() => null);
    const error = typeof data === "object" && data !== null && typeof (data as { error?: unknown }).error === "string" ? (data as { error: string }).error : "";
    throw new Error(error || "הפעולה נכשלה. נסו שוב.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const lines = lineSplitter();
  let text = "";
  const handle = (line: string): ChatTurnResult | null => {
    const event = parseChatEvent(line);
    if (!event) return null;
    if (event.type === "status") handlers.onStatus?.(event.code);
    if (event.type === "text_delta") {
      text += event.text;
      handlers.onDelta?.(text);
    }
    if (event.type === "proposal") handlers.onProposal?.(event.proposal);
    if (event.type === "error") throw new Error(CHAT_ERROR_MESSAGES[event.code]);
    return event.type === "completed" ? { messages: event.messages, proposals: event.proposals, unattachedProposals: event.unattachedProposals } : null;
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      const chunk = done ? decoder.decode() : decoder.decode(value, { stream: true });
      for (const line of [...lines.push(chunk), ...(done ? lines.end() : [])]) {
        const saved = handle(line);
        if (saved) return saved;
      }
      if (done) break;
    }
  } catch (err) {
    if (err instanceof ChatStreamError) throw new Error("התשובה הגיעה פגומה. נסו שוב.");
    throw err;
  } finally {
    // ביטול ולא רק שחרור: כשהקריאה נעצרה באמצע (שגיאה, אירוע error), השרת מקבל ביטול ועוצר את הקריאה למודל. אחרי
    // completed הזרם כבר נגמר, והביטול לא עושה כלום. כשל בביטול לא מעניין — אין יותר מה לקרוא ממנו.
    void reader.cancel().catch(() => {});
  }
  throw new Error("החיבור נקטע לפני שהתשובה הסתיימה. נסו שוב.");
}
