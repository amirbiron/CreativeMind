import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAiError } from "../ai/model.ts";
import { charCount } from "../documents/limits.ts";
import { loadOwnedProject, type ProjectContext } from "../projects/context.ts";
import { deckWarnings } from "../studio/checks.ts";
import { createImageAsset } from "../studio/image-service.ts";
import { deckFromColumns, isDeckOutline, outlineColumns, outlineForModel, type DeckOutlineInput } from "../studio/deck-outline.ts";
import { contentHash } from "../provenance/build.ts";
import { generatePresentation } from "../studio/presentation-service.ts";
import { isUuid } from "../uuid.ts";
import { callJsonModel } from "./model-call.ts";
import { parsePlan, type WorkPlan } from "./plan.ts";
import { REVIEW_ANSWER_TOKENS, parseReview, reviewerMessages } from "./reviewer-prompt.ts";
import { MAX_SOURCE_DOCUMENT_CHARS, deckTopic, fixList, imageStepInput, parseNameChoice, reviewedDeck } from "./steps.ts";
import {
  claimStep, finishStep, loadProjectDocument, loadRun, markDispatched,
  type ClaimOutcome, type ClaimedStep, type StepResult, type StepRow,
} from "./store.ts";
import { WRITER_ANSWER_TOKENS, namesDocument, namesMessages, parseNames } from "./writer-prompt.ts";

/**
 * הרצה של השלב הבא בריצה — שלב אחד בכל קריאה (שלב 7). הדפדפן קורא לזה בלולאה מעמוד הריצה (POST /api/runs/[id]/advance), והמצב
 * כולו במסד: אם הדף נסגר, הריצה מחכה, ופתיחה מחדש ממשיכה מאותו מקום (המפרט V2: "הריצה מהדפדפן, המצב בשרת"). קוד שרת.
 *
 * הסדר: תפיסת השלב (claim_workflow_step — נעילת שורת הריצה ו-lease של 5 דקות, עם מזהה אקראי לכל קריאה), טעינת ההקשר (התוכנית,
 * הפרויקט, השלבים הקודמים), הביצוע לפי הסוג, והסיום (finish_workflow_step — התוצאה והתוצר באותה טרנזקציה).
 *
 * כל שלב עובר דרך שירות הדומיין שהסטודיו משתמש בו: מצגת ותיקון — generatePresentation (אותה מכסה, אותו תקציב, אותו מוח ואותה
 * בדיקה), תמונה — createImageAsset (אותן מכסות ומוח התמונות), ושמות וביקורת — callJsonModel עם התקציב היומי.
 *
 * ערוצי הכשל: כשל שיש לו הודעה (תקציב, מכסה, מסמך שנמחק, תשובה לא תקינה של המודל) נרשם בשלב כקוד (RUN_FAILURE_MESSAGES ב-steps.ts);
 * חריגה — נרשמת בלוג ובשלב כ-internal. הריצה נעצרת בשלב שנכשל, והמשתמש מחליט אם לנסות שוב (retry_workflow_step).
 */

export type AdvanceOutcome =
  /** שלב רץ, והתוצאה שלו נרשמה */
  | { status: "ran"; key: string; ok: boolean }
  /** השלב רץ, אבל ה-lease כבר לא של הקריאה הזו (פג באמצע — קריאה אחרת תפסה אותו), ולכן התוצאה לא נרשמה */
  | { status: "lease_lost"; key: string }
  | { status: Exclude<ClaimOutcome["status"], "claimed"> };

/** null — הריצה לא של המשתמש (או לא קיימת) */
export async function executeNextStep(db: SupabaseClient, userId: string, runId: string): Promise<AdvanceOutcome | null> {
  if (!isUuid(runId)) return null;
  const leaseOwner = randomUUID();
  const claim = await claimStep(db, runId, leaseOwner);
  if (!claim) return null;
  if (claim.status !== "claimed") return { status: claim.status };
  const { step } = claim;
  const route = `run ${step.key}`;

  let result: StepResult | "lease_lost";
  try {
    result = await runStep(db, userId, runId, step, leaseOwner, route);
  } catch (err) {
    logAiError("runs", route, err);
    result = { ok: false, errorCode: "internal", cost: null };
  }
  if (result === "lease_lost") return { status: "lease_lost", key: step.key };
  const finished = await finishStep(db, step.id, leaseOwner, result);
  if (!finished) {
    // ה-lease פג בזמן הביצוע (מעל 5 דקות), וקריאה אחרת כבר החזירה את השלב לתור או סימנה אותו. התוצאה לא נרשמת כאן — כדי לא
    // לדרוס את מה שהקריאה האחרת רשמה. תמונה שכבר נוצרה נשארת בגלריה (שורה ב-assets), ומסמך או מצגת לא נוצרו (הם נוצרים בסיום)
    console.warn(`[runs] ${route}: התוצאה לא נרשמה — ה-lease כבר לא של הקריאה הזו`);
    return { status: "lease_lost", key: step.key };
  }
  return { status: "ran", key: step.key, ok: result.ok };
}

const fail = (errorCode: string, cost: number | null = null): StepResult => ({ ok: false, errorCode, cost });

type StepContext = { plan: WorkPlan; project: ProjectContext; steps: StepRow[] };

async function runStep(db: SupabaseClient, userId: string, runId: string, step: ClaimedStep, leaseOwner: string, route: string): Promise<StepResult | "lease_lost"> {
  const loaded = await loadRun(db, userId, runId);
  if (!loaded) return fail("internal");
  // התוכנית נשמרה אחרי בדיקה; נבדקת שוב כאן, כי ביצוע לא נשען על בדיקה שקרתה בזמן אחר (כמו בהצעות, execute.ts)
  const parsed = parsePlan(loaded.run.plan);
  if (!parsed.ok) {
    console.error(`[runs] ${route}: התוכנית השמורה לא עוברת בדיקה (${parsed.error})`);
    return fail("internal");
  }
  const project = await loadOwnedProject(db, userId, loaded.run.project_id);
  if (!project) return fail("project_missing");
  const ctx: StepContext = { plan: parsed.value, project, steps: loaded.steps };

  switch (step.kind) {
    case "names": return namesStep(db, userId, step, ctx, route);
    case "presentation": return deckStep(db, userId, ctx, route);
    case "image": return imageStep(db, userId, step, ctx, leaseOwner, route);
    case "review": return reviewStep(db, userId, ctx, route);
    case "fix": return fixStep(db, userId, ctx, route);
  }
}

const byKey = (steps: readonly StepRow[], key: string) => steps.find((s) => s.key === key);

/** ה-hash של מצגת כפי שהיא נשלחת למודל (בלי מזהים) — מה שהביקורת רואה, ומה שסבב התיקון משווה אליו (D6) */
const deckHash = (deck: DeckOutlineInput) => contentHash(outlineForModel(deck));

/** שמות — הכותב בזרימה עם ה-Playbook של השמות. התוצר: מסמך בפרויקט. אחריו הריצה עוצרת עד שהמשתמש בוחר (requires_approval) */
async function namesStep(db: SupabaseClient, userId: string, step: ClaimedStep, ctx: StepContext, route: string): Promise<StepResult> {
  if (ctx.plan.template !== "launch") return fail("internal");
  const count = ctx.plan.names.count;
  const called = await callJsonModel(db, userId, {
    kind: "writer", answerTokens: WRITER_ANSWER_TOKENS, route,
    messages: namesMessages({ goal: ctx.plan.goal, brief: ctx.plan.brief, count, acceptance: ctx.plan.acceptance.names, project: { title: ctx.project.title } }),
  });
  if (!called.ok) return fail(called.reason === "user" ? "budget" : "global_quota");
  const reply = parseNames(called.content, called.finishReason);
  if (!reply.ok) {
    console.error(`[runs] ${route}: השמות לא תקינים (${reply.reason})`);
    return fail("invalid_output", called.cost);
  }
  const warnings = reply.names.length === count ? [] : [`התבקשו ${count} שמות, והתקבלו ${reply.names.length}.`];
  return {
    ok: true, cost: called.cost,
    output: { names: reply.names, assumptions: reply.assumptions, warnings },
    artifact: { type: "document", ...namesDocument(ctx.project.title, reply.names) },
  };
}

/**
 * המצגת. בהשקה — מהבריף ומהשם שהמשתמש בחר בנקודת העצירה; במצגת ממסמך — מהבריף וממסמך המקור, שנטען כאן מהמסד (של המשתמש ובפרויקט
 * של הריצה, K12) ונבדק שוב: הוא יכול היה להימחק או להתארך מאז שהריצה נוצרה. התוצר: מצגת בפרויקט
 */
async function deckStep(db: SupabaseClient, userId: string, ctx: StepContext, route: string): Promise<StepResult> {
  const { plan } = ctx;
  let name: string | null = null;
  let source: { id: string; revision: number; title: string; content: string } | undefined;
  if (plan.template === "launch") {
    const choice = parseNameChoice(byKey(ctx.steps, "names")?.approval);
    if (!choice.ok) return fail("name_missing");
    name = choice.name;
  } else {
    const doc = await loadProjectDocument(db, userId, ctx.project.id, plan.document.id);
    if (!doc) return fail("document_missing");
    if (charCount(doc.content) > MAX_SOURCE_DOCUMENT_CHARS) return fail("document_too_long");
    source = doc;
  }
  const made = await generatePresentation(db, userId, {
    topic: deckTopic(plan, name), count: plan.deck.count, audience: plan.deck.audience, project: ctx.project, source,
  }, route);
  if (!made.ok) return fail(made.code);
  return {
    ok: true, cost: made.cost,
    output: { title: made.deck.title, slides: made.deck.slides.length, warnings: made.warnings },
    // מה שנשלח למודל כהקשר (D3) — הבריף, ובמצגת ממסמך גם המסמך — נשמר עם המצגת, באותה פעולה של הסיום
    artifact: { type: "presentation", ...outlineColumns(made.deck), source_manifest: made.manifest },
  };
}

/**
 * תמונה. השלב מסומן dispatched **לפני** שירות התמונות — לפני המכסה, המוח והמחולל: אם השרת נופל באמצע, לא ידוע אם תמונה נוצרה
 * (ונספרה במכסה ובתקציב), ולכן השלב לא ינוסה שוב אוטומטית (outcome_unknown, ‏claim_workflow_step) — המשתמש בודק בגלריה ומחליט.
 * התוצר: תמונה בפרויקט (שורה ב-assets שהשירות יצר; הסיום רק רושם אותה)
 */
async function imageStep(db: SupabaseClient, userId: string, step: ClaimedStep, ctx: StepContext, leaseOwner: string, route: string): Promise<StepResult | "lease_lost"> {
  const spec = imageStepInput(step.input);
  if (!spec) return fail("internal");
  if (!(await markDispatched(db, step.id, leaseOwner))) return "lease_lost";
  const created = await createImageAsset(db, userId, { ...spec, project: ctx.project }, route);
  if (!created.ok) return fail(created.code);
  return { ok: true, cost: created.cost, output: { warnings: created.warnings }, artifact: { type: "asset", id: created.assetId } };
}

/** המצגת שהריצה יצרה (התוצר של שלב deck), של המשתמש ובפרויקט של הריצה. סבב התיקון מעדכן את אותה שורה, ולכן גם הביקורת השנייה קוראת ממנה */
async function loadRunDeck(db: SupabaseClient, userId: string, ctx: StepContext): Promise<{ id: string; deck: DeckOutlineInput } | null> {
  const deckStep = byKey(ctx.steps, "deck");
  if (!deckStep || deckStep.artifact_type !== "presentation" || !isUuid(deckStep.artifact_id)) return null;
  const { data, error } = await db.from("presentations").select("id, title, slides, outline")
    .eq("id", deckStep.artifact_id).eq("user_id", userId).eq("project_id", ctx.project.id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as { id: unknown; title: unknown; slides: unknown; outline: unknown };
  // המצגת מהעמודות שלה (title, ‏slides, ‏outline); מצגת שלא עוברת את הבדיקה — כמו מצגת שלא נמצאה (deck_missing). השקופיות הן
  // אותו ערך שנקרא מהמסד, ולכן ה-base של סבב התיקון (D6) שווה בדיוק למה ששמור
  const deck = deckFromColumns(row);
  return isDeckOutline(deck) ? { id: String(row.id), deck } : null;
}

/**
 * ביקורת — ה-Reviewer בהקשר נקי (אמיר, 9.12.2026: אותו מודל, הקשר נקי): הבקשה, הקריטריונים, הבריף, המצגת ותוצאות הבדיקות בקוד.
 * הקריטריונים מהתוכנית (מקור אחד — גם ה-input של השלב נבנה מהם ב-planSteps), כך שהביקורת השנייה בודקת בדיוק את מה שהראשונה בדקה.
 * הפסיקה נגזרת מהמבנה (parseReview), ו-pass מדלג על סבב התיקון (finish_workflow_step). בלי תוצר משלה — הדוח נשמר בשלב (output)
 */
async function reviewStep(db: SupabaseClient, userId: string, ctx: StepContext, route: string): Promise<StepResult> {
  const run = await loadRunDeck(db, userId, ctx);
  if (!run) return fail("deck_missing");
  const name = ctx.plan.template === "launch" ? parseNameChoice(byKey(ctx.steps, "names")?.approval) : null;
  const task = name?.ok ? `A launch presentation for "${name.name}".` : ctx.plan.template === "launch" ? "A launch presentation." : `A presentation built from the project document "${ctx.plan.document.title}".`;
  const called = await callJsonModel(db, userId, {
    kind: "review", answerTokens: REVIEW_ANSWER_TOKENS, route,
    messages: reviewerMessages({ goal: ctx.plan.goal, task, acceptance: ctx.plan.acceptance.deck, brief: ctx.plan.brief, deck: run.deck, checks: deckWarnings(run.deck, ctx.plan.deck.count) }),
  });
  if (!called.ok) return fail(called.reason === "user" ? "budget" : "global_quota");
  const reply = parseReview(called.content, called.finishReason);
  if (!reply.ok) {
    console.error(`[runs] ${route}: הביקורת לא תקינה (${reply.reason})`);
    return fail("invalid_output", called.cost);
  }
  // D6: מה שנבדק — המצגת וה-hash של מה שנשלח ל-Reviewer. סבב התיקון משווה אליו, כדי לא לתקן לפי ביקורת על גרסה שכבר נערכה
  return { ok: true, cost: called.cost, output: { ...reply.report, reviewed: { artifact_id: run.id, content_hash: deckHash(run.deck) } }, artifact: null };
}

/**
 * סבב התיקון — רץ רק כשהביקורת ביקשה תיקון. הכותב (שירות המצגות) מקבל את המצגת ואת רשימת הבעיות בלבד (fixList — הבעיות
 * והקריטריונים שנכשלו), ומתבקש לתקן רק אותן (9.11 בספרייה). התוצר: אותה מצגת, מעודכנת (artifact עם id)
 */
async function fixStep(db: SupabaseClient, userId: string, ctx: StepContext, route: string): Promise<StepResult> {
  const run = await loadRunDeck(db, userId, ctx);
  if (!run) return fail("deck_missing");
  const review = byKey(ctx.steps, "review")?.output;
  // D6: המצגת נערכה אחרי הביקורת — לא מתקנים לפי ביקורת על גרסה אחרת, ולא קוראים למודל. השלב מדולג והריצה מסתיימת (החלטה של אמיר)
  const reviewed = reviewedDeck(review);
  if (reviewed && (reviewed.artifactId !== run.id || reviewed.contentHash !== deckHash(run.deck))) {
    return { ok: true, skip: "deck_changed", cost: null, output: { skipped: "deck_changed" }, artifact: null };
  }
  const issues = fixList(review);
  const name = ctx.plan.template === "launch" ? parseNameChoice(byKey(ctx.steps, "names")?.approval) : null;
  const made = await generatePresentation(db, userId, {
    topic: deckTopic(ctx.plan, name?.ok ? name.name : null), count: ctx.plan.deck.count, audience: ctx.plan.deck.audience, project: ctx.project,
    revise: { deck: run.deck, issues },
  }, route);
  if (!made.ok) return fail(made.code);
  return {
    ok: true, cost: made.cost,
    output: { title: made.deck.title, slides: made.deck.slides.length, warnings: made.warnings, fixed: issues.length },
    // base — המצגת כפי שנקראה: המסד מעדכן רק אם היא לא השתנתה בזמן שהמודל עבד (finish_workflow_step), ואחרת השלב מדולג
    artifact: { type: "presentation", id: run.id, ...outlineColumns(made.deck), base: { title: run.deck.title, slides: run.deck.slides } },
  };
}
