import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAiError } from "@/lib/ai/model";
import { isFail, isUuid, readBody } from "@/lib/documents/server";
import { executeNextStep, type AdvanceOutcome } from "@/lib/runs/execute";
import { parseNameChoice } from "@/lib/runs/steps";
import { approveStep, cancelRun, loadRun, retryStep } from "@/lib/runs/store";
import { toRunView } from "@/lib/runs/view";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * ריצה אחת (שלב 7; lib/runs) — לעמוד הריצה (app/runs/[id]). המצב כולו במסד, והדף מקדם את הריצה צעד אחרי צעד.
 *
 * - GET — הריצה והשלבים שלה (RunView, ‏lib/runs/view.ts): סטטוס, תוצרים, הצעות השמות, דוח הביקורת, הודעות כשל.
 * - POST {action:"advance"} — מריץ את השלב הבא (executeNextStep), שלב אחד בכל בקשה. שלב תמונה יכול להימשך כמה דקות, כמו בסטודיו
 *   התמונות. התשובה: מה קרה (outcome — ran, busy, awaiting_approval, succeeded...) והריצה אחרי זה. אם הדפדפן התנתק באמצע, השלב
 *   ממשיך ונרשם בשרת, והדף רואה את התוצאה בטעינה הבאה.
 * - POST {action:"choose", stepId, name} — הבחירה בנקודת העצירה של השמות: שם מההצעות או שם אחר שהמשתמש כתב (parseNameChoice).
 * - POST {action:"cancel"} — עצירה: שלבים שלא התחילו מבוטלים; שלב שכבר רץ מסתיים ונרשם (cancel_workflow_run).
 * - POST {action:"retry", stepId} — ניסיון חוזר של שלב שנכשל או שתוצאתו לא ידועה, בלחיצה של המשתמש.
 *
 * הבעלות נאכפת במסד (כל הפונקציות בודקות auth.uid(), וה-RLS על הטבלאות), וגם כאן כל טעינה מסוננת לפי המשתמש (K12). ריצה שלא
 * של המשתמש — 404, בלי להבדיל מריצה שלא קיימת.
 */

type Ctx = { params: Promise<{ id: string }> };

const log = (where: string, err: unknown) => logAiError("runs", where, err);
const notFound = () => NextResponse.json({ error: "הריצה לא נמצאה." }, { status: 404 });

async function session(ctx: Ctx) {
  const db = await createSupabaseServerClient();
  const { data: { user } } = await db.auth.getUser();
  const { id } = await ctx.params;
  return { db, user, id };
}

async function view(db: SupabaseClient, userId: string, id: string) {
  const loaded = await loadRun(db, userId, id);
  return loaded ? toRunView(loaded.run, loaded.steps) : null;
}

/**
 * השלב שייך לריצה שבכתובת (ולמשתמש — loadRun מסנן לפיו). הפונקציות במסד בודקות רק שהשלב של המשתמש, ובלי הבדיקה הזו מזהה של שלב
 * מריצה אחרת שלו היה מאושר דרך הכתובת של ריצה זו, והתשובה הייתה מציגה ריצה שלא השתנתה
 */
async function stepOfRun(db: SupabaseClient, userId: string, runId: string, stepId: unknown, kind?: string): Promise<boolean> {
  if (!isUuid(stepId)) return false;
  const loaded = await loadRun(db, userId, runId);
  return !!loaded?.steps.some((s) => s.id === stepId && (!kind || s.kind === kind));
}

export async function GET(_: NextRequest, ctx: Ctx) {
  try {
    const { db, user, id } = await session(ctx);
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    const run = await view(db, user.id, id);
    return run ? NextResponse.json({ run }) : notFound();
  } catch (err) {
    log("GET /api/runs/[id]", err);
    return NextResponse.json({ error: "טעינת הריצה נכשלה." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const { db, user, id } = await session(ctx);
    if (!user) return NextResponse.json({ error: "יש להתחבר." }, { status: 401 });
    if (!isUuid(id)) return notFound();
    const body = await readBody(req);
    if (isFail(body)) return body.response;

    if (body.action === "advance") {
      let outcome: AdvanceOutcome | null;
      try {
        outcome = await executeNextStep(db, user.id, id);
      } catch (err) {
        // תקלה בתפיסה או בסיום (המסד). השלב, אם נתפס, חוזר לתור כשה-lease פג (claim_workflow_step), והדף יכול לנסות שוב
        log("advance", err);
        const run = await view(db, user.id, id).catch(() => null);
        return NextResponse.json({ error: "לא הצלחנו להתקדם בריצה. נסו שוב בעוד רגע.", run }, { status: 500 });
      }
      if (!outcome) return notFound();
      return NextResponse.json({ outcome, run: await view(db, user.id, id) });
    }

    if (body.action === "choose") {
      if (!(await stepOfRun(db, user.id, id, body.stepId, "names"))) return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
      const choice = parseNameChoice({ name: body.name });
      if (!choice.ok) return NextResponse.json({ error: "צריך לבחור שם, או לכתוב שם של עד 60 תווים." }, { status: 400 });
      const approved = await approveStep(db, body.stepId as string, { name: choice.name });
      const run = await view(db, user.id, id);
      if (!run) return notFound();
      // השלב לא מחכה לבחירה (כבר נבחר שם בלשונית אחרת, או שהריצה נעצרה) — מחזירים את המצב העדכני, והדף מציג אותו
      if (!approved) return NextResponse.json({ error: "השלב כבר לא מחכה לבחירה.", run }, { status: 409 });
      return NextResponse.json({ run });
    }

    if (body.action === "cancel") {
      const status = await cancelRun(db, id);
      if (status === null) return notFound();
      return NextResponse.json({ run: await view(db, user.id, id) });
    }

    if (body.action === "retry") {
      if (!(await stepOfRun(db, user.id, id, body.stepId))) return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
      const retried = await retryStep(db, body.stepId as string);
      const run = await view(db, user.id, id);
      if (!run) return notFound();
      if (!retried) return NextResponse.json({ error: "אי אפשר לנסות שוב את השלב הזה.", run }, { status: 409 });
      return NextResponse.json({ run });
    }

    return NextResponse.json({ error: "בקשה לא תקינה." }, { status: 400 });
  } catch (err) {
    log("POST /api/runs/[id]", err);
    return NextResponse.json({ error: "הפעולה נכשלה. נסו שוב." }, { status: 500 });
  }
}
