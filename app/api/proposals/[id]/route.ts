import { NextRequest, NextResponse } from "next/server";
import { logAiError } from "@/lib/ai/model";
import { PARSE, proposalFailureMessage } from "@/lib/ai/tools/catalog";
import { executeProposal, type ExecuteOutcome } from "@/lib/ai/tools/execute";
import { claimProposal, finishProposal, loadProposal, rejectProposal, releaseProposal, type ProposalDto } from "@/lib/ai/tools/proposals";
import { isFail, isUuid, readBody } from "@/lib/documents/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * הצעת פעולה אחת של ה-Copilot (שלב 6; lib/ai/tools): טעינה, אישור ודחייה. ההצעה נוצרה בשרת כשהמודל קרא לכלי, והמשתמש
 * רואה אותה ככרטיס מתחת לתשובה (components/chat/ProposalCard.tsx).
 *
 * - GET — ההצעה לתצוגה, ובהצעה לפתוח סטודיו שאושרה גם הטופס הממולא (prefill) והפרויקט של השיחה (projectId — לשדה הפרויקט
 *   שבטופס): הסטודיו נפתח עם ?proposal=<id> וטוען אותם מכאן. לפני אישור אין prefill — "רץ רק אחרי אישור", גם כשמה שרץ הוא
 *   רק מילוי טופס.
 * - POST {action:"approve", argsHash} — claim_action_proposal (אטומי: אישור כפול מבצע פעם אחת, ובפרמטרים שהמשתמש ראה בלבד),
 *   ביצוע דרך שירות הדומיין (lib/ai/tools/execute.ts), וסימון התוצאה. הביצוע לא מתבטל כשהדפדפן מתנתק: ההצעה כבר נתפסה,
 *   והתוצאה חייבת להירשם.
 * - POST {action:"reject"} — ההצעה נסגרת בלי שרץ כלום.
 * - next — הצעת ההמשך של propose_plan שבוצע (run_workflow), כשיש; הכרטיס מוסיף אותה לשיחה (onAdd ב-ProposalCard).
 *
 * כל תשובה מחזירה את ההצעה בצורתה העדכנית (ProposalView), והכרטיס מציג לפי הסטטוס שבה — לא לפי קוד ה-HTTP לבד (K11).
 */

type Ctx = { params: Promise<{ id: string }> };

const ARGS_HASH = /^[0-9a-f]{64}$/;

/**
 * כשלים שבהם לא נוצר כלום, ולכן ההצעה משתחררת ל-pending (release_action_proposal): מכסת התמונות, התקציב היומי והתקרה הכללית נבדקים לפני
 * כל עבודה, וכשל של ספק התמונות לא שומר תוצר (lib/studio/image-service.ts). **הנחה שלי** — המפרט לא מגדיר מה קורה לכרטיס
 * אחרי כשל כזה; ניסיון חוזר הוא לחיצה של המשתמש, לא שליחה אוטומטית. כשל של ספק התמונות כבר ניצל תמונה מהמכסה, כמו בסטודיו,
 * והכרטיס מציג כמה נשארו לפני הלחיצה הבאה
 */
const RELEASABLE: ReadonlySet<string> = new Set(["image_quota", "budget", "global_quota", "provider_failed"]);

/** ההודעה כשההצעה כבר לא פתוחה לאישור, לפי הסטטוס שלה */
const NOT_PENDING: Record<string, string> = {
  executing: "ההצעה כבר בביצוע.",
  done: "ההצעה כבר בוצעה.",
  failed: "ההצעה כבר טופלה.",
  rejected: "ההצעה בוטלה.",
  expired: "פג התוקף של ההצעה. בקשו מהעוזר שוב.",
};

async function session(ctx: Ctx) {
  const db = await createSupabaseServerClient();
  const { data: { user } } = await db.auth.getUser();
  const { id } = await ctx.params;
  return { db, user, id };
}

const log = (where: string, err: unknown) => logAiError("proposals", where, err);

/**
 * הצעת ההמשך של propose_plan שבוצע (run_workflow, שלב 7) — כדי שהכרטיס שלה יופיע מיד, בלי לטעון את השיחה מחדש: גם בתשובה לאישור
 * וגם ברענון של כרטיס שאושר בלשונית אחרת. null — אין המשך, או שההצעה כבר לא נטענת (נמחקה עם השיחה)
 */
async function nextProposal(db: Awaited<ReturnType<typeof createSupabaseServerClient>>, userId: string, view: ProposalDto | null): Promise<ProposalDto | null> {
  if (!view?.nextProposalId) return null;
  return (await loadProposal(db, userId, view.nextProposalId))?.view ?? null;
}

export async function GET(_: NextRequest, ctx: Ctx) {
  try {
    const { db, user, id } = await session(ctx);
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    const loaded = await loadProposal(db, user.id, id);
    if (!loaded) return NextResponse.json({ error: "ההצעה לא נמצאה." }, { status: 404 });
    const { view, args, projectId } = loaded;
    if (view.tool === "open_studio" && view.status === "done") {
      const parsed = PARSE.open_studio(args);
      if (parsed.ok) return NextResponse.json({ proposal: view, prefill: parsed.args, projectId });
    }
    return NextResponse.json({ proposal: view, prefill: null, projectId: null, next: await nextProposal(db, user.id, view) });
  } catch (err) {
    log("GET /api/proposals/[id]", err);
    return NextResponse.json({ error: "טעינת ההצעה נכשלה." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const { db, user, id } = await session(ctx);
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    if (!isUuid(id)) return NextResponse.json({ error: "ההצעה לא נמצאה." }, { status: 404 });
    const body = await readBody(req);
    if (isFail(body)) return body.response;

    const current = async (): Promise<ProposalDto | null> => (await loadProposal(db, user.id, id))?.view ?? null;

    if (body.action === "reject") {
      const status = await rejectProposal(db, id);
      if (status === null) return NextResponse.json({ error: "ההצעה לא נמצאה." }, { status: 404 });
      const proposal = await current();
      if (status !== "rejected") return NextResponse.json({ error: NOT_PENDING[status] ?? "ההצעה כבר טופלה.", proposal }, { status: 409 });
      return NextResponse.json({ proposal });
    }

    if (body.action !== "approve") return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
    if (typeof body.argsHash !== "string" || !ARGS_HASH.test(body.argsHash)) return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });

    const claim = await claimProposal(db, id, body.argsHash);
    if (claim.kind === "not_found") return NextResponse.json({ error: "ההצעה לא נמצאה." }, { status: 404 });
    if (claim.kind === "not_claimed") {
      const error = claim.mismatch ? "ההצעה השתנתה מאז שהוצגה. טענו את השיחה מחדש." : NOT_PENDING[claim.status] ?? "ההצעה כבר טופלה.";
      // "כבר בוצעה" (בלשונית אחרת) — גם הצעת ההמשך שנוצרה שם, כדי שהכרטיס שלה יופיע גם כאן
      const proposal = await current();
      return NextResponse.json({ error, proposal, next: await nextProposal(db, user.id, proposal) }, { status: 409 });
    }

    let outcome: ExecuteOutcome | { ok: false; errorCode: "internal" };
    try {
      outcome = await executeProposal(db, user.id, {
        id, tool: claim.tool, args: claim.args, serverContext: claim.serverContext, projectId: claim.projectId,
        conversationId: claim.conversationId, execToken: claim.execToken,
      });
    } catch (err) {
      log(`execute ${claim.tool}`, err);
      outcome = { ok: false, errorCode: "internal" };
    }

    // ביצוע שנעצר בלי תוצר (מכסת התמונות, המכסה הכללית, ספק התמונות שנכשל) — ההצעה חוזרת ל-pending, והכרטיס נשאר פעיל:
    // אפשר לאשר שוב אחר כך, במקום שהכרטיס "יישרף" על מכסה. אם השחרור נכשל — ממשיכים לסימון כ-failed, כמו בכל כשל
    if (!outcome.ok && RELEASABLE.has(outcome.errorCode)) {
      let released = false;
      try {
        released = await releaseProposal(db, id, claim.execToken);
      } catch (err) {
        log("release", err);
      }
      if (released) {
        return NextResponse.json({ error: proposalFailureMessage(outcome.errorCode), proposal: await current() }, { status: outcome.errorCode === "provider_failed" ? 502 : 429 });
      }
      log("release", { message: `ההצעה לא שוחררה (הקוד: ${outcome.errorCode}), ומסומנת כנכשלה` });
    }

    // הסימון חייב להצליח כדי שהמשתמש יראה את התוצאה האמיתית. כשהוא נכשל, ההצעה נשארת ב-executing, ואחרי STUCK_AFTER_MS
    // מוצגת "לא ידוע" — לא מבוצעת שוב (lib/ai/tools/proposals.ts). התשובה אומרת את זה במפורש, ולא מדווחת הצלחה
    let finished = false;
    try {
      finished = await finishProposal(db, id, claim.execToken, outcome.ok ? { ok: true, result: outcome.result } : { ok: false, errorCode: outcome.errorCode });
    } catch (err) {
      log("finish", err);
    }
    if (!finished) {
      if (!outcome.ok) log("finish", { message: `השורה לא סומנה (הקוד: ${outcome.errorCode})` });
      else log("finish", { message: `השורה לא סומנה אחרי ביצוע מוצלח של ${claim.tool}` });
      return NextResponse.json({ error: "לא הצלחנו לשמור את תוצאת הפעולה. טענו את השיחה מחדש בעוד כמה דקות.", proposal: await current() }, { status: 500 });
    }
    const proposal = await current();
    if (!proposal) throw new Error("ההצעה לא נטענה אחרי הביצוע");
    return outcome.ok
      ? NextResponse.json({ proposal, next: await nextProposal(db, user.id, proposal) })
      : NextResponse.json({ error: proposalFailureMessage(outcome.errorCode), proposal }, { status: outcome.errorCode === "internal" ? 500 : 409 });
  } catch (err) {
    log("POST /api/proposals/[id]", err);
    return NextResponse.json({ error: "הפעולה נכשלה. נסו שוב." }, { status: 500 });
  }
}
