/**
 * חוזה האירועים של שיחה עם ה-Copilot בזמן אמת (המפרט V2, "Streaming"; ‏Copilot-Master-Specification.md ב-Ck, סעיף 5).
 * השרת שולח שורות NDJSON — אובייקט JSON אחד בכל שורה — והדפדפן קורא אותן אחת-אחת. קובץ אחד לשני הצדדים, בלי תלויות:
 * מנוע השיחה (lib/ai/chat.ts) בונה את האירועים, ו-lib/ai/chat-stream-client.ts בודק ומפענח אותם.
 *
 * האירועים, לפי החוזה, ומה שונה ממנו:
 * - started — בחוזה יש גם runId. עוד אין טבלת ריצות (copilot_runs), ולכן רק conversationId.
 * - status — רק "thinking": מודל חשיבה לא כותב טקסט עד שסיים לחשוב, ובלי זה המשתמש רואה מסך ריק. הדפדפן מציג רק קודים
 *   שהוא מכיר (allowlist), כמו בחוזה.
 * - text_delta — חלק מהתשובה, לפי הסדר.
 * - completed — נשלח רק אחרי שהשאלה והתשובה נשמרו. בחוזה יש messageId; כאן שתי ההודעות שנשמרו (מזהה, תפקיד, תוכן,
 *   שעה), כי הדפדפן מחליף בהן את מה שהציג בזמן הכתיבה. משלב 6 גם proposals — ההצעות של התור שקושרו להודעת העוזר (עם
 *   messageId), לפי השרת ולא לפי מה שהדפדפן קיבל בזרם — ו-unattachedProposals: כמה הצעות נוצרו בתור ולא קושרו (תקלה במסד),
 *   כדי שהדף יגיד את זה במפורש ולא יציג כרטיס שלא יופיע בשיחה אחרי טעינה.
 * - error — קוד ו-retryable, כמו בחוזה. ההודעה בעברית לפי הקוד, כאן (CHAT_ERROR_MESSAGES), ולא מהשרת.
 * - proposal (שלב 6) — הצעת פעולה שנשמרה בשרת (action_proposals), "לא פקודה מהטקסט". בחוזה: actionId, ‏label
 *   ו-requiresApproval; כאן ההצעה כולה (ProposalView) — המזהה, הכותרת, הפרטים שהכרטיס מציג, רמת האישור וה-hash של
 *   הפרמטרים שהאישור נקשר אליו. requiresApproval תמיד נכון: כלי אוטומטי (use_playbook) לא יוצר הצעה ולא אירוע.
 * artifact לא נשלח בזרם: תוצר נוצר רק אחרי אישור, בבקשה נפרדת (app/api/proposals/[id]), שמחזירה את ההצעה עם הקישור.
 * הדפדפן מדלג על סוג אירוע שהוא לא מכיר, כדי שגרסה חדשה של השרת לא תשבור דף ישן; שורה שאינה JSON תקין היא שגיאה.
 */

import { PROPOSAL_TOOLS, type ApprovalLevel, type ProposalTool } from "./tools/catalog.ts";

export const CHAT_STREAM_CONTENT_TYPE = "application/x-ndjson; charset=utf-8";

export const PROPOSAL_STATUSES = ["pending", "executing", "done", "failed", "rejected", "expired", "unknown"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/**
 * הצעת פעולה כפי שהיא יוצאת לדפדפן — בזרם, בטעינת שיחה ובתשובה לאישור. שדות במפורש (K6): בלי server_context ובלי
 * הפרמטרים הגולמיים (הכרטיס מציג את details, שנבנו בשרת מהפרמטרים אחרי בדיקה — lib/ai/tools/catalog.ts).
 * unknown — הצעה שנתקעה בביצוע (lib/ai/tools/proposals.ts, ‏STUCK_AFTER_MS).
 */
export type ProposalView = {
  id: string;
  tool: ProposalTool;
  level: ApprovalLevel;
  label: string;
  details: { label: string; value: string }[];
  argsHash: string;
  status: ProposalStatus;
  messageId: string | null;
  /** לאן התוצאה מובילה (מסמך, הגלריה, סטודיו עם טופס ממולא) — רק כשהביצוע הצליח */
  url: string | null;
  /** הערות מהביצוע (למשל: התמונה נוצרה מהתיאור המקורי) */
  warnings: string[];
  errorCode: string | null;
  expiresAt: string;
  /**
   * תוצאה של propose_plan שבוצע (שלב 7): ready — התוכנית מוכנה, והצעת run_workflow (nextProposalId) מחכה לאישור; blocked — חסר
   * מידע, ו-notes הן השאלות; no_template — אף תבנית לא מתאימה, ו-notes היא הסיבה. בשאר הכלים: null, ‏[] ו-null
   */
  planStatus: PlanStatus | null;
  notes: string[];
  nextProposalId: string | null;
};

export const PLAN_STATUSES = ["ready", "blocked", "no_template"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export type ChatMessageWire = { id: string; role: "user" | "assistant"; content: string; created_at: string };

export const CHAT_STATUS_CODES = ["thinking"] as const;
export type ChatStatusCode = (typeof CHAT_STATUS_CODES)[number];

export const CHAT_ERROR_MESSAGES = {
  model_failed: "העוזר לא הצליח לענות כרגע. נסו שוב בעוד רגע.",
  empty_answer: "העוזר החזיר תשובה ריקה. נסו שוב.",
  length: "העוזר הגיע למגבלת האורך של תשובה לפני שכתב טקסט. נסו שוב.",
  save_failed: "התשובה לא נשמרה. נסו שוב.",
} as const;
export type ChatErrorCode = keyof typeof CHAT_ERROR_MESSAGES;

export type ChatEvent =
  | { type: "started"; conversationId: string }
  | { type: "status"; code: ChatStatusCode }
  | { type: "text_delta"; text: string }
  | { type: "proposal"; proposal: ProposalView }
  | { type: "completed"; messages: ChatMessageWire[]; proposals: ProposalView[]; unattachedProposals: number }
  | { type: "error"; code: ChatErrorCode; retryable: boolean };

/** שורה אחת בזרם */
export function encodeChatEvent(event: ChatEvent): string {
  return JSON.stringify(event) + "\n";
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function isMessage(v: unknown): v is ChatMessageWire {
  return isRecord(v) && typeof v.id === "string" && (v.role === "user" || v.role === "assistant")
    && typeof v.content === "string" && typeof v.created_at === "string";
}

/** ההצעה בצורה הנכונה — גם בזרם וגם בתשובות של app/api/proposals ו-app/api/conversations (הדפדפן לא נשען על השרת) */
export function isProposalView(v: unknown): v is ProposalView {
  if (!isRecord(v)) return false;
  return typeof v.id === "string" && (PROPOSAL_TOOLS as readonly string[]).includes(String(v.tool))
    && (v.level === "click" || v.level === "explicit") && typeof v.label === "string"
    && Array.isArray(v.details) && v.details.every((d) => isRecord(d) && typeof d.label === "string" && typeof d.value === "string")
    && typeof v.argsHash === "string" && (PROPOSAL_STATUSES as readonly string[]).includes(String(v.status))
    && (v.messageId === null || typeof v.messageId === "string") && (v.url === null || typeof v.url === "string")
    && Array.isArray(v.warnings) && v.warnings.every((w) => typeof w === "string")
    && (v.errorCode === null || typeof v.errorCode === "string") && typeof v.expiresAt === "string"
    && (v.planStatus === null || (PLAN_STATUSES as readonly string[]).includes(String(v.planStatus)))
    && Array.isArray(v.notes) && v.notes.every((n) => typeof n === "string")
    && (v.nextProposalId === null || typeof v.nextProposalId === "string");
}

export class ChatStreamError extends Error {}

/**
 * אירוע אחד מתוך שורה. שורה ריקה — null. סוג לא מוכר — null (מדלגים). שורה שאינה JSON, או אירוע מוכר בלי השדות שלו —
 * ChatStreamError: זו תקלה בשרת, ולא משהו שמדלגים עליו בשקט.
 */
export function parseChatEvent(line: string): ChatEvent | null {
  if (!line.trim()) return null;
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    throw new ChatStreamError("שורה שאינה JSON בזרם התשובה");
  }
  if (!isRecord(v) || typeof v.type !== "string") throw new ChatStreamError("אירוע בלי type בזרם התשובה");
  switch (v.type) {
    case "started":
      if (typeof v.conversationId === "string") return { type: "started", conversationId: v.conversationId };
      break;
    case "status":
      // קוד שהדף לא מכיר — מדלגים, לפי ה-allowlist
      if (typeof v.code !== "string") break;
      return (CHAT_STATUS_CODES as readonly string[]).includes(v.code) ? { type: "status", code: v.code as ChatStatusCode } : null;
    case "text_delta":
      if (typeof v.text === "string") return { type: "text_delta", text: v.text };
      break;
    case "proposal":
      if (isProposalView(v.proposal)) return { type: "proposal", proposal: v.proposal };
      break;
    case "completed": {
      if (!Array.isArray(v.messages) || !v.messages.every(isMessage)) break;
      // שרת מלפני שלב 6 לא שולח את השדות של ההצעות: בלי הצעות. שדה שקיים בצורה לא נכונה — שגיאה, כמו בשאר האירועים
      const proposals = v.proposals === undefined ? [] : v.proposals;
      const unattached = v.unattachedProposals === undefined ? 0 : v.unattachedProposals;
      if (!Array.isArray(proposals) || !proposals.every(isProposalView)) break;
      if (typeof unattached !== "number" || !Number.isInteger(unattached) || unattached < 0) break;
      return { type: "completed", messages: v.messages, proposals, unattachedProposals: unattached };
    }
    case "error":
      if (typeof v.code === "string" && typeof v.retryable === "boolean") {
        const code = Object.hasOwn(CHAT_ERROR_MESSAGES, v.code) ? (v.code as ChatErrorCode) : "model_failed";
        return { type: "error", code, retryable: v.retryable };
      }
      break;
    default:
      return null;
  }
  throw new ChatStreamError(`אירוע ${v.type} בלי השדות שלו בזרם התשובה`);
}

/**
 * מפרק טקסט שמגיע בחתיכות לשורות שלמות: push מחזיר את השורות שהושלמו, end את מה שנשאר. חתיכה יכולה להסתיים באמצע
 * שורה — ואף באמצע תו: את הפענוח מבייטים לטקסט עושה TextDecoder עם stream: true, אצל מי שקורא.
 */
export function lineSplitter() {
  let buffer = "";
  return {
    push(chunk: string): string[] {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      return lines;
    },
    end(): string[] {
      const rest = buffer;
      buffer = "";
      return rest ? [rest] : [];
    },
  };
}
