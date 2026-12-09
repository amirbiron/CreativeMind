import type { SupabaseClient } from "@supabase/supabase-js";
import { PLAYBOOKS, PLAYBOOK_NAMES, type PlaybookName } from "../../prompts/playbooks.ts";
import type { ProposalView } from "../chat-events.ts";
import { PARSE, isProposalTool, type ProposalTool } from "./catalog.ts";
import { toolsFor, type ToolScope } from "./definitions.ts";
import { createProposal } from "./proposals.ts";

/**
 * שער הכלים (Tool Gateway) — מה קורה כשהמודל קורא לכלי באמצע תור. קוד שרת; המנוע (lib/ai/chat.ts) קורא לכאן לכל קריאה,
 * ושולח למודל את התוצאה כ-function_call_output (Responses API).
 *
 * - use_playbook — אוטומטי: הטקסט של ה-Playbook חוזר כתוצאה, והמודל ממשיך באותו תור (המפרט V2, "איך נבחר Playbook").
 * - כל כלי אחר — לא רץ: נוצרת הצעה (action_proposals), הדפדפן מקבל אירוע proposal ומציג כרטיס, והמודל מקבל "הוצע, עוד לא
 *   בוצע" — כדי שלא יטען שהפעולה בוצעה ("עד שמגיעה תוצאה מהכלי, ה-Copilot מתאר את הפעולה כהצעה").
 * - קריאה שלא עוברת בדיקה (כלי לא מוכר, כלי שלא זמין בהקשר, פרמטרים לא תקינים) — שגיאה כתוצאה, באנגלית, כדי שהמודל יתקן.
 *
 * הבדיקות כאן לא נשענות על הסכמה שהמודל קיבל: "הרשאות, מכסות ואישורים נאכפים בשרת, ואף פעם לא נשענים על ציות של המודל".
 */

export type ToolContext = {
  db: SupabaseClient;
  userId: string;
  conversationId: string;
  /** הפרויקט של השיחה (נבדק בנתיב), או null בעמוד הבית */
  projectId: string | null;
  scope: ToolScope;
  /**
   * הגרסה של הבריף שנשלח בהקשר של התור (lib/projects/brief-db.ts, ‏storedBriefOrNull) — מה שהעוזר ראה כשהציע. הצעה לעדכן את
   * הבריף נקשרת אליה, ולא לגרסה שבמסד ברגע הקריאה לכלי: אם המשתמש שמר את הבריף בלשונית אחרת בזמן שהעוזר חשב, ההצעה
   * מבוססת על מה שהעוזר לא ראה, והאישור שלה ייכשל ב-brief_changed במקום לדרוס. null — בעמוד הבית, או כשהבריף לא נטען
   */
  briefVersion: number | null;
};

/** מה שהנתיב מעביר למנוע (lib/ai/chat.ts); את המסד ואת השיחה המנוע כבר מכיר */
export type ToolTurnOptions = Omit<ToolContext, "db" | "conversationId">;

export type ToolCallOutcome = { output: string; proposal: ProposalView | null };

/**
 * מה שקריאה לכלי צריכה, אחרי הבדיקה ובלי מסד: תוצאה מוכנה למודל (use_playbook, או שגיאה שהמודל יתקן), או הצעה ליצירה —
 * הכלי, הפרמטרים כפי שהמודל שלח (אחרי PARSE) ומה שהשרת קבע. ה-runner של ערכת הבדיקות (scripts/eval-run.ts) משתמש באותה
 * פונקציה, כדי שהמודל יקבל בבדיקות את אותן תוצאות ואותן שגיאות כמו בפרודקשן.
 */
export type PreparedCall =
  /** playbook — ה-Playbook שהטקסט שלו חוזר כתוצאה (בשביל רשימת הגרסאות שנשלחו בערכת הבדיקות); null בשגיאה */
  | { kind: "output"; output: string; error: boolean; playbook: PlaybookName | null }
  | { kind: "proposal"; tool: ProposalTool; args: Record<string, unknown>; serverContext: Record<string, unknown> };

const errorCall = (error: string): PreparedCall => ({ kind: "output", output: JSON.stringify({ status: "error", error }), error: true, playbook: null });

export function prepareToolCall(ctx: Pick<ToolContext, "scope" | "projectId" | "briefVersion">, call: { name: string; arguments: string }): PreparedCall {
  if (!(toolsFor(ctx.scope) as string[]).includes(call.name)) return errorCall(`unknown tool: ${call.name}`);
  let raw: unknown;
  try {
    raw = JSON.parse(call.arguments || "{}");
  } catch {
    return errorCall("arguments are not valid JSON");
  }

  if (call.name === "use_playbook") {
    const name = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).name : undefined;
    if (typeof name !== "string" || !(PLAYBOOK_NAMES as string[]).includes(name)) return errorCall(`unknown playbook; available: ${PLAYBOOK_NAMES.join(", ")}`);
    return { kind: "output", output: PLAYBOOKS[name as PlaybookName].block.text, error: false, playbook: name as PlaybookName };
  }

  const tool = call.name;
  if (!isProposalTool(tool)) return errorCall(`unknown tool: ${tool}`);
  const parsed = PARSE[tool](raw);
  if (!parsed.ok) return errorCall(parsed.error);

  // מה שהשרת קובע ולא המודל: בעדכון בריף — הגרסה של הבריף שהעוזר ראה בתור הזה. הביצוע משווה אליה (lib/ai/tools/execute.ts)
  let serverContext: Record<string, unknown> = {};
  if (tool === "update_brief") {
    if (!ctx.projectId) return errorCall("update_brief is available only in a project conversation");
    if (ctx.briefVersion === null) return errorCall("the project brief could not be loaded right now, so it cannot be updated in this turn");
    serverContext = { briefVersion: ctx.briefVersion };
  }
  // PARSE מקבל רק אובייקט, ולכן כאן raw הוא אובייקט. הוא מה שנשמר (createProposal), ולא הצורה המעובדת
  return { kind: "proposal", tool, args: raw as Record<string, unknown>, serverContext };
}

/** מה שהמודל מקבל אחרי שנוצרה הצעה: "הוצע, עוד לא בוצע" — כדי שלא יטען שהפעולה בוצעה */
export function proposedOutput(proposalId: string): string {
  return JSON.stringify({
    status: "proposed",
    proposal_id: proposalId,
    note: "Shown to the user as a card. Nothing has run yet; it runs only if the user approves it in the interface.",
  });
}

/**
 * תוצאה של קריאה אחת. לא זורקת על קריאה לא תקינה (זו תוצאה למודל); תקלה במסד ביצירת ההצעה כן נזרקת — המנוע מסיים את התור
 * בשגיאה, כמו בכל תקלת מסד אחרת.
 */
export async function handleToolCall(ctx: ToolContext, call: { name: string; arguments: string }): Promise<ToolCallOutcome> {
  const prepared = prepareToolCall(ctx, call);
  if (prepared.kind === "output") return { output: prepared.output, proposal: null };
  const proposal = await createProposal(ctx.db, {
    userId: ctx.userId, conversationId: ctx.conversationId, projectId: ctx.projectId,
    tool: prepared.tool, args: prepared.args, serverContext: prepared.serverContext,
  });
  return { output: proposedOutput(proposal.id), proposal };
}
