/*
 * ה-runner של ערכת הבדיקות של שכבת ה-AI (שלב 2 במפרט שכבת האינטליגנציה V2: "runner שעובר דרך textRequest, שומר את
 * התוצרים ומריץ בדיקות דטרמיניסטיות").
 *
 * לכל מקרה ב-evals/fixtures: בונה את הבקשה מאותן פונקציות שהנתיבים משתמשים בהן (lib/evals/requests.ts), שולח אותה
 * למודל עם textRequest (lib/ai/model.ts) — אותו מודל, אותה רמת חשיבה ואותה תקרה כמו בפרודקשן — ובודק את מה שהנתיב
 * היה מחזיר למשתמש. בתמונות אין קריאה: נבדקת הבקשה שהנתיב היה שולח לספק. התוצאות נשמרות ב-evals/runs/<תאריך>-<label>:
 *   results.json — הכול: הבקשה המלאה, התשובה, הטוקנים, הבדיקות, ותמונת מצב של הוראות המערכת שנשלחו.
 *   report.md    — דוח קריא בעברית.
 *
 * הרצה (צריך OPENAI_API_KEY; ‏OPENAI_TEXT_MODEL אופציונלי, כמו ב-Render):
 *     OPENAI_API_KEY=... npm run eval -- --label baseline
 *     npm run eval -- --dry-run                      # בלי קריאות למודל: בודק את המקרים ובונה את הבקשות
 *     npm run eval -- --label x --only cop-001,doc-002
 *     npm run eval -- --label x --suite document
 *     npm run eval -- --recheck evals/runs/2026-12-09-baseline   # הבדיקות מחדש על התשובות השמורות, בלי מודל
 *     npm run eval -- --label he --variant hebrew-instructions    # ניסוי: הוראות שונות, רק בערכות של הווריאנט
 *     npm run eval -- --label professional --profile professional # העוזרים עם פרופיל עבודה (בדיקת ההשפעה, 6.4)
 *
 * עולה כסף: כל מקרה הוא קריאה אחת למודל לפחות (48 בערכה המלאה), ומקרה של העוזרים — עד שלוש, כשהמודל קורא לכלים (שלב 6). ריצה לא דורסת תיקייה קיימת — כך baseline שמור לא
 * נמחק בטעות.
 *
 * --recheck: מריץ את הבדיקות של הערכה הנוכחית על התשובות ששמורות בריצה קיימת, וכותב מחדש את results.json ואת
 * report.md שלה — בלי שום קריאה למודל. בשביל זה: כשבדיקה מתוקנת או נוספת, ה-baseline והריצה החדשה צריכים להיבדק באותן
 * בדיקות, אחרת ההשוואה ביניהן לא תקפה. הכול או כלום: אם הקלט של מקרה כלשהו השתנה מאז הריצה, או שמקרה נמחק, הוא מסרב —
 * התשובה השמורה כבר לא תשובה לקלט הנוכחי, וצריך להריץ מחדש.
 *
 * קוד יציאה: 0 — כל הקריאות חזרו (בדיקה שנכשלה היא תוצאה, לא תקלה); 1 — לפחות קריאה אחת למודל נכשלה; 2 — לא רץ:
 * דגל לא תקין, מקרה לא תקין, תיקייה קיימת, או OPENAI_API_KEY חסר (ואז אין שום פנייה לרשת).
 */
import OpenAI, { APIError } from "openai";
import { EnvHttpProxyAgent, fetch as undiciFetch } from "undici";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readChatConfig } from "../lib/ai/chat-config.ts";
import { REASONING_ALLOWANCE_TOKENS, aiUsage, logAiUsage, responsesRequest, textModel, textRequest, type AiUsage } from "../lib/ai/model.ts";
import { runToolRounds, toolChoiceFor } from "../lib/ai/tool-rounds.ts";
import { copilotTools } from "../lib/ai/tools/definitions.ts";
import { prepareToolCall, proposedOutput } from "../lib/ai/tools/gateway.ts";
import { PLAYBOOKS } from "../lib/prompts/playbooks.ts";
import { runChecks, type ToolCallRecord } from "../lib/evals/checks.ts";
import { FixtureError, SUITES, type Fixture, type Suite } from "../lib/evals/fixtures.ts";
import { loadFixtures } from "../lib/evals/load.ts";
import { renderReport, type CaseResult, type RunResult } from "../lib/evals/report.ts";
import { buildRequest, imageOutcome, routeOutcome, type ChatRequest, type EvalRequest, type ResponsesRequest } from "../lib/evals/requests.ts";
import { imageModel } from "../lib/studio/image.ts";
import { blockKey } from "../lib/prompts/compose.ts";
import { blockHash } from "../lib/prompts/lock.ts";
import { PROMPT_BLOCKS } from "../lib/prompts/registry.ts";
import { VARIANTS, isVariantName, type VariantName } from "../lib/evals/variants.ts";
import { WORK_PROFILES, type WorkProfile } from "../lib/ai/work-profiles.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function usageError(message: string): never {
  console.error(`לא רץ: ${message}`);
  process.exit(2);
}

// ---- הדגלים

const OPTIONS = {
  label: { type: "string" },
  only: { type: "string" },
  suite: { type: "string" },
  "dry-run": { type: "boolean" },
  concurrency: { type: "string" },
  fixtures: { type: "string" },
  out: { type: "string" },
  recheck: { type: "string" },
  variant: { type: "string" },
  profile: { type: "string" },
} as const;

function readArgs() {
  try {
    return parseArgs({ options: OPTIONS, strict: true }).values;
  } catch (err) {
    // דגל לא מוכר (ERR_PARSE_ARGS_UNKNOWN_OPTION) או ערך חסר — שגיאת שימוש, עם ההודעה של Node
    usageError(err instanceof Error ? err.message : String(err));
  }
}
const args = readArgs();
const resolve = (p: string) => (isAbsolute(p) ? p : join(ROOT, p));

if (args.recheck !== undefined) {
  const conflicting = (["label", "only", "suite", "dry-run", "concurrency", "out", "variant", "profile"] as const).filter((k) => args[k] !== undefined);
  if (conflicting.length) usageError(`--recheck לא הולך עם: ${conflicting.map((k) => `--${k}`).join(", ")}`);
  recheck(resolve(args.recheck), resolve(args.fixtures ?? "evals/fixtures"));
  process.exit(0);
}

const dryRun = args["dry-run"] === true;
const label = args.label ?? (dryRun ? "dry-run" : "");
if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(label)) usageError("צריך --label: אותיות לטיניות קטנות, ספרות ומקפים (למשל --label baseline)");
const concurrency = args.concurrency === undefined ? 3 : Number(args.concurrency);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) usageError("--concurrency: מספר שלם בין 1 ל-8");
if (args.suite !== undefined && !(SUITES as readonly string[]).includes(args.suite)) usageError(`--suite: ${SUITES.join(", ")}`);
if (args.variant !== undefined && !isVariantName(args.variant)) usageError(`--variant: ${Object.keys(VARIANTS).join(", ")}`);
const variant: VariantName | null = args.variant !== undefined && isVariantName(args.variant) ? args.variant : null;
if (variant && args.suite && !(VARIANTS[variant].suites as readonly string[]).includes(args.suite)) {
  usageError(`--variant ${variant} חל רק על: ${VARIANTS[variant].suites.join(", ")}`);
}

// --profile: פרופיל עבודה לכל מקרי העוזרים (lib/ai/work-profiles.ts) — בשביל בדיקת ההשפעה של הפרופילים (6.4 בספריית
// הפרומפטים): אותן בקשות, פרופיל אחר, ומשווים. רץ רק על העוזרים, כי רק להם יש פרופיל
if (args.profile !== undefined && !(WORK_PROFILES as readonly string[]).includes(args.profile)) usageError(`--profile: ${WORK_PROFILES.join(", ")}`);
const profile = (args.profile ?? null) as WorkProfile | null;
if (profile && args.suite && args.suite !== "copilot") usageError("--profile חל רק על copilot");
const fixturesDir = resolve(args.fixtures ?? "evals/fixtures");
const startedAt = new Date();
const outDir = resolve(args.out ?? join("evals", "runs", `${startedAt.toISOString().slice(0, 10)}-${label}`));
if (existsSync(outDir)) usageError(`התיקייה ${relative(ROOT, outDir)} כבר קיימת — ריצה לא דורסת תוצאות קודמות. בחרו --label אחר.`);

// ---- המקרים

let fixtures: Fixture[];
try {
  fixtures = loadFixtures(fixturesDir);
} catch (err) {
  if (err instanceof FixtureError) usageError(`מקרה לא תקין — ${err.message}`);
  throw err;
}
if (args.suite) fixtures = fixtures.filter((f) => f.suite === (args.suite as Suite));
// וריאנט רץ רק על הערכות שלו: בשאר הערכות הוא לא משנה כלום, וריצה שלהן הייתה סתם עולה כסף
if (variant) fixtures = fixtures.filter((f) => (VARIANTS[variant].suites as readonly string[]).includes(f.suite));
if (profile) {
  fixtures = fixtures.flatMap((f) => f.input.suite === "copilot" ? [{ ...f, input: { suite: "copilot" as const, value: { ...f.input.value, profile } } }] : []);
}
if (args.only) {
  const ids = args.only.split(",").map((s) => s.trim()).filter(Boolean);
  const unknown = ids.filter((id) => !fixtures.some((f) => f.id === id));
  if (unknown.length) usageError(`--only: לא נמצאו ${unknown.join(", ")}`);
  fixtures = fixtures.filter((f) => ids.includes(f.id));
}
if (!fixtures.length) usageError("אין מקרים להריץ");

// משלב 5 גם התמונות קוראות למודל הטקסט (מוח התמונות)
const needsModel = fixtures.length > 0;
if (!dryRun && needsModel && !process.env.OPENAI_API_KEY) {
  usageError("חסר OPENAI_API_KEY. הרצה: OPENAI_API_KEY=... npm run eval -- --label <שם>, או --dry-run בלי קריאות למודל");
}

// ---- הרצה

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const prompts: Record<string, string> = {};

function describeError(err: unknown): string {
  if (err instanceof APIError) return `OpenAI ${err.status ?? "-"} ${err.code ?? ""} ${err.param ? `param=${err.param} ` : ""}${err.message}`.replace(/\s+/g, " ").trim();
  return err instanceof Error ? err.message : String(err);
}

async function runCase(ai: OpenAI | null, fixture: Fixture): Promise<CaseResult> {
  const request = buildRequest(fixture, variant);
  const base = { id: fixture.id, suite: fixture.suite, note: fixture.note, tags: fixture.tags, pairwise: fixture.pairwise, input: fixture.input.value, request };

  if (request.kind === "image") {
    const outcome = imageOutcome(request);
    const checks = runChecks({ fixture, output: outcome.output, systemPrompt: null, toolEvents: [], toolCalls: [] });
    return { ...base, systemPromptHash: null, response: null, error: null, durationMs: null, route: { accepted: outcome.accepted, reason: outcome.reason }, output: outcome.output.text, checks };
  }

  const system = systemOf(request);
  const systemPromptHash = system === null ? null : sha(system).slice(0, 12);
  if (system !== null && systemPromptHash) prompts[systemPromptHash] = system;
  if (!ai) return { ...base, systemPromptHash, response: null, error: null, durationMs: null, route: null, output: null, checks: null };

  const started = Date.now();
  // מה שקרה בתוך התור עד עכשיו — הקריאות לכלים והבלוקים שנשלחו כתוצאה — נרשם גם כשסבב מאוחר יותר נכשל
  const trace: TurnTrace = { toolCalls: [], sentBlocks: [] };
  const traced = () => (request.kind === "responses" ? { toolCalls: trace.toolCalls, sentBlocks: [...new Set(trace.sentBlocks)] } : {});
  let turn: { content: string; usage: AiUsage; rounds: number };
  try {
    if (request.kind === "responses") {
      turn = await callResponses(ai, request, fixture.id, trace);
    } else {
      const completion = await callModel(ai, request, fixture.id);
      // aiUsage מכיר את שתי הצורות, ונותן finish_reason באותם ערכים (lib/ai/model.ts)
      turn = { content: completion.choices[0]?.message?.content ?? "", usage: aiUsage(completion), rounds: 1 };
    }
  } catch (err) {
    return { ...base, systemPromptHash, response: null, error: describeError(err), durationMs: Date.now() - started, route: null, output: null, checks: null, ...traced() };
  }
  const durationMs = Date.now() - started;
  const outcome = routeOutcome(fixture, turn.content, turn.usage.finish_reason);
  // toolEvents ריק גם כשהיו הצעות: הצעה לא מתבצעת בתוך התור (lib/evals/checks.ts, CheckContext)
  const checks = runChecks({ fixture, output: outcome.output, systemPrompt: system, toolEvents: [], toolCalls: trace.toolCalls });
  // הבקשה נשמרת בדיוק כפי שנבנתה (lib/evals/requests.ts) — היא הזהות של המקרה, וההשוואה בין ריצות נשענת עליה (sameRequest
  // ב-lib/evals/compare.ts). מה שנשלח בתוך התור לפי בחירת המודל (Playbook) נשמר בנפרד, ב-sentBlocks
  return {
    ...base, systemPromptHash, response: { content: turn.content, usage: turn.usage }, error: null, durationMs,
    route: { accepted: outcome.accepted, reason: outcome.reason }, output: outcome.output.text, checks,
    ...traced(), ...(request.kind === "responses" ? { rounds: turn.rounds } : {}),
  };
}

/** הוראות המערכת של בקשה: ב-chat.completions הודעת system הראשונה, ב-Responses הודעת developer הראשונה */
function systemOf(request: EvalRequest): string | null {
  if (request.kind === "responses") return request.input[0]?.role === "developer" ? request.input[0].content : null;
  if (request.kind === "chat") return request.messages[0]?.role === "system" ? request.messages[0].content : null;
  return null;
}

/**
 * תור של העוזרים (משלב 6), באותה צורה של המנוע (lib/ai/chat.ts): responsesRequest, input, הכלים של עמוד הבית או הפרויקט,
 * ואותם סבבים (runToolRounds ב-lib/ai/tool-rounds.ts) — תקרה, tool_choice בסבב האחרון, הקלט שחוזר למודל, והמפריד בין
 * הטקסטים. בלי זרם: התשובה שה-runner בודק היא הטקסט המלא, וזה מה שהזרם מצטבר אליו.
 *
 * קריאה לכלי עוברת את אותה בדיקה של שער הכלים (prepareToolCall), בלי מסד: Playbook מחזיר את הטקסט שלו, הצעה מחזירה למודל
 * בדיוק את מה שהוא מקבל בפרודקשן ("הוצע", עם מזהה מדומה), ושגיאה — את השגיאה. בפרויקט הגרסה של הבריף מדומה (1): במקרים אין
 * מסד, וה-runner לא מבצע הצעות.
 *
 * השימוש בטוקנים — סכום של כל הסבבים, וה-finish_reason של האחרון (שלפיו המנוע מחליט אם לשמור). trace — הקריאות לכלים
 * והגרסאות של ה-Playbooks שהטקסט שלהם חזר למודל, נרשמים בזמן התור, כדי שיישארו גם כשסבב מאוחר יותר נכשל. תשובה בסטטוס
 * failed נזרקת, כמו response.failed בזרם של המנוע (lib/ai/chat.ts, ‏readAnswer), ונרשמת כקריאה שנכשלה — ולא כ"תשובה ריקה"
 */
type TurnTrace = { toolCalls: ToolCallRecord[]; sentBlocks: string[] };
async function callResponses(ai: OpenAI, request: ResponsesRequest, fixtureId: string, trace: TurnTrace) {
  const scope = request.tools ?? null;
  const tools = scope ? copilotTools(scope) : null;
  const usages: AiUsage[] = [];
  const { toolCalls, sentBlocks } = trace;
  const result = await runToolRounds({
    input: request.input,
    withTools: tools !== null,
    call: async (input, { round }) => {
      const response = await ai.responses.create({
        ...responsesRequest(request.answerTokens),
        input,
        ...(tools ? { tools, ...toolChoiceFor(round) } : {}),
      });
      logAiUsage(`script eval-run (${fixtureId})`, response);
      if (response.status === "failed") throw new Error(`response.failed: ${response.error?.code ?? "-"} ${response.error?.message ?? ""}`.trim());
      const usage = aiUsage(response);
      usages.push(usage);
      return { text: response.output_text, response: response as unknown as Record<string, unknown>, finishReason: usage.finish_reason, model: response.model };
    },
    handle: async (call) => {
      if (!scope) throw new Error("קריאה לכלי בתור בלי כלים");
      const prepared = prepareToolCall({ scope, projectId: scope === "project" ? "eval-project" : null, briefVersion: scope === "project" ? 1 : null }, call);
      if (prepared.kind === "output") {
        toolCalls.push({ name: call.name, arguments: call.arguments, result: prepared.error ? "error" : "output" });
        if (prepared.playbook) sentBlocks.push(blockKey(PLAYBOOKS[prepared.playbook].block));
        return prepared.output;
      }
      toolCalls.push({ name: call.name, arguments: call.arguments, result: "proposed" });
      return proposedOutput(`eval-proposal-${toolCalls.length}`);
    },
  });
  // בלי זרם אין ביטול באמצע, ולכן runToolRounds תמיד מחזיר תוצאה
  if (!result) throw new Error("runToolRounds החזיר null בלי ביטול");
  return { content: result.text, usage: sumUsage(usages), rounds: result.rounds };
}

/** סכום השימוש בטוקנים של כמה סבבים. שדה שחסר בכל הסבבים — null; ה-finish_reason והמודל — של הסבב האחרון */
function sumUsage(usages: readonly AiUsage[]): AiUsage {
  const total = (key: "prompt_tokens" | "completion_tokens" | "reasoning_tokens" | "cached_tokens" | "cache_write_tokens") => {
    const values = usages.map((u) => u[key]).filter((v): v is number => typeof v === "number");
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  };
  const last = usages.at(-1);
  return {
    model: last?.model ?? null, prompt_tokens: total("prompt_tokens"), completion_tokens: total("completion_tokens"),
    reasoning_tokens: total("reasoning_tokens"), cached_tokens: total("cached_tokens"), cache_write_tokens: total("cache_write_tokens"),
    finish_reason: last?.finish_reason ?? null,
  };
}

/** נקודת הקריאה של הסטודיו והעורך ב-runner, באותה צורה של הנתיבים */
async function callModel(ai: OpenAI, request: ChatRequest, fixtureId: string) {
  const completion = await ai.chat.completions.create({
    ...textRequest(request.answerTokens),
    ...(request.responseFormat ? { response_format: request.responseFormat } : {}),
    messages: request.messages,
  });
  logAiUsage(`script eval-run (${fixtureId})`, completion);
  return completion;
}

async function pool<T>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  }));
}

function gitInfo(): RunResult["git"] {
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
    // "מלוכלך" = הקוד או המקרים שונים מהקומיט. התוצאות עצמן (evals/runs) לא נחשבות, אחרת כל ריצה הייתה מסמנת את
    // עצמה כמלוכלכת בגלל התיקייה שהיא כותבת. ":(exclude)" הוא pathspec של git (gitglossary, "pathspec"); נבדק ב-git 2.43.
    const dirty = execFileSync("git", ["status", "--porcelain", "--", ".", ":(exclude)evals/runs"], { cwd: ROOT, encoding: "utf8" }).trim().length > 0;
    return { commit, dirty };
  } catch (err) {
    // בלי git (למשל העתק של הקבצים בלי תיקיית .git) הריצה עדיין תקפה; בדוח יירשם "לא ידוע"
    console.warn("[eval] לא הצלחתי לקרוא את מצב git:", err instanceof Error ? err.message : String(err));
    return { commit: null, dirty: null };
  }
}

/** --recheck: הבדיקות של הערכה הנוכחית על התשובות השמורות בריצה קיימת. בלי קריאות למודל */
/**
 * הקלט של מקרה, להשוואה בין ריצה שמורה לערכה הנוכחית. בשלב 4 נוספו לקלט של העוזרים שדות עם ברירת מחדל — profile
 * ו-addressForm (null), ובריף ריק בפרויקט — ובריצות ישנות הם חסרים. שדה כזה בערך ברירת המחדל שלו מושמט משני הצדדים,
 * כך שריצה ישנה עדיין נבדקת מחדש; כל ערך אחר (פרופיל שנבחר, בריף שמולא) נשאר בהשוואה, וריצה עם קלט אחר נדחית.
 */
function comparableInput(value: unknown): string {
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  const v = { ...(value as Record<string, unknown>) };
  if (v.profile === null) delete v.profile;
  // project נוסף לערכת התמונות בשלב 5; ‏null שקול להיעדר השדה בריצה ישנה
  if (v.project === null) delete v.project;
  if (v.addressForm === null) delete v.addressForm;
  // מצב התיקון של ה-Slide Designer (שלב 3ב): בלי השדה — עיצוב רגיל. הריצה stage3b-slide-designer (13.12.2026) שמרה אותו כ-null, לפני
  // שהשדה הפך לאופציונלי
  if (v.fix === null) delete v.fix;
  if (typeof v.project === "object" && v.project !== null) {
    const project = { ...(v.project as Record<string, unknown>) };
    const brief = project.brief;
    if (typeof brief === "object" && brief !== null && Object.values(brief).every((x) => x === "")) delete project.brief;
    v.project = project;
  }
  return JSON.stringify(v);
}

function recheck(dir: string, fixturesRoot: string) {
  const file = join(dir, "results.json");
  if (!existsSync(file)) usageError(`אין ${relative(ROOT, file)}`);
  const run = JSON.parse(readFileSync(file, "utf8")) as RunResult;
  if (!Array.isArray(run.cases)) usageError(`${relative(ROOT, file)} אינו תוצאה של ריצה`);
  let fixtures: Fixture[];
  try {
    fixtures = loadFixtures(fixturesRoot);
  } catch (err) {
    if (err instanceof FixtureError) usageError(`מקרה לא תקין — ${err.message}`);
    throw err;
  }
  // ריצה עם --profile שמרה את הפרופיל בקלט של כל מקרה עוזר. כדי להשוות לערכה, הוא מוחל גם כאן על המקרים — רק להשוואה
  // ולבדיקות, בלי לבדוק אם הוא עוד קיים (‏quick הוסר, אבל התשובות שלו שמורות ונבדקות). שאר הקלט — ההודעה, הבריף, צורת
  // הפנייה — עדיין חייב להיות זהה
  const runProfile = typeof run.profile === "string" ? run.profile : null;
  if (runProfile) {
    fixtures = fixtures.map((f) => f.input.suite === "copilot"
      ? { ...f, input: { suite: "copilot" as const, value: { ...f.input.value, profile: runProfile as WorkProfile } } }
      : f);
  }
  const byId = new Map(fixtures.map((f) => [f.id, f]));
  const stale = run.cases.flatMap((c) => {
    const f = byId.get(c.id);
    if (!f) return [`${c.id} (נמחק מהערכה)`];
    return comparableInput(f.input.value) === comparableInput(c.input) ? [] : [`${c.id} (הקלט השתנה)`];
  });
  if (stale.length) usageError(`אי אפשר לבדוק מחדש — ${stale.join(", ")}. התשובות השמורות לא שייכות לקלט הנוכחי; צריך להריץ מחדש.`);

  run.cases = run.cases.map((c) => {
    const fixture = byId.get(c.id)!;
    const base = { ...c, note: fixture.note, tags: fixture.tags, pairwise: fixture.pairwise };
    if (c.request.kind === "image") {
      const outcome = imageOutcome(c.request);
      return { ...base, route: { accepted: outcome.accepted, reason: outcome.reason }, output: outcome.output.text, checks: runChecks({ fixture, output: outcome.output, systemPrompt: null, toolEvents: [], toolCalls: [] }) };
    }
    // קריאה שנכשלה או ריצה יבשה: אין תשובה לבדוק
    if (!c.response) return base;
    const system = systemOf(c.request);
    const outcome = routeOutcome(fixture, c.response.content, c.response.usage.finish_reason);
    // הקריאות לכלים שנשמרו בריצה (משלב 6); בריצה ישנה — אין
    const checks = runChecks({ fixture, output: outcome.output, systemPrompt: system, toolEvents: [], toolCalls: c.toolCalls ?? [] });
    return { ...base, route: { accepted: outcome.accepted, reason: outcome.reason }, output: outcome.output.text, checks };
  });
  run.recheck = { at: new Date().toISOString(), fixturesSha256: fixturesHash(fixturesRoot), git: gitInfo() };
  writeFileSync(file, JSON.stringify(run, null, 2) + "\n");
  writeFileSync(join(dir, "report.md"), renderReport(run));
  const checked = run.cases.filter((c) => c.checks);
  console.log(`נבדק מחדש: ${relative(ROOT, dir)} — ${checked.filter((c) => c.checks!.every((r) => r.pass)).length}/${checked.length} מקרים עברו את כל הבדיקות (בלי קריאות למודל)`);
}

/**
 * הבלוקים שהריצה השתמשה בהם, עם ה-sha256 של הטקסט שלהם (lib/prompts/lock.ts) — תמונת המצב של הגרסאות (המפרט V2:
 * "כל ריצה שומרת snapshot של הגרסאות שהשתמשה בהן"). כך אפשר להוכיח ששתי ריצות שלחו בדיוק אותם בלוקים, גם אם קובץ
 * הנעילה ישתנה אחר כך.
 */
function blocksUsed(cases: readonly CaseResult[]): Record<string, string> {
  const byKey = new Map(PROMPT_BLOCKS.map((b) => [blockKey(b), b]));
  // מה שהבקשה נבנתה ממנו, ומה שנשלח בתוך התור (Playbook) — שניהם הגיעו למודל
  const used = new Set(cases.flatMap((c) => [...(c.request.promptVersions ?? []), ...(c.sentBlocks ?? [])]));
  return Object.fromEntries([...used].sort().map((key) => {
    const block = byKey.get(key);
    if (!block) throw new Error(`בלוק ${key} נשלח אבל לא רשום ב-lib/prompts/registry.ts`);
    return [key, blockHash(block)];
  }));
}

function fixturesHash(dir: string): string {
  const hash = createHash("sha256");
  for (const suite of readdirSync(dir).sort()) {
    for (const file of readdirSync(join(dir, suite)).sort()) {
      hash.update(`${suite}/${file}\n`).update(readFileSync(join(dir, suite, file)));
    }
  }
  return hash.digest("hex");
}

// הפרוקסי של הסביבה (NODE_USE_ENV_PROXY, ‏evals/README.md) — דרך fetch משלו ללקוח, ולא דרך ה-fetch הגלובלי. jsdom, שנטען דרך הבדיקות של
// העיצוב (lib/studio/design, שלב 2ב), מביא עותק משלו של undici (8.x), ובטעינה העותק הזה מציב את ה-dispatcher הגלובלי של Node
// (node_modules/undici/lib/global.js): ה-fetch המובנה עוקף את הפרוקסי, ובקשת POST שקובעת content-length בעצמה — כמו של ה-SDK —
// נכשלת ב-UND_ERR_INVALID_ARG ("Connection error"). כאן ה-fetch וה-dispatcher מאותו עותק של undici, ו-EnvHttpProxyAgent קורא
// HTTPS_PROXY ו-NO_PROXY, כמו NODE_USE_ENV_PROXY. בלי הדגל — כמו קודם. ההמרה של הטיפוס: ה-Response של undici הוא אותו ממשק
// של fetch, אבל לא אותו טיפוס של TypeScript כמו ב-lib.dom
type ClientFetch = NonNullable<NonNullable<ConstructorParameters<typeof OpenAI>[0]>["fetch"]>;
const envProxy = process.env.NODE_USE_ENV_PROXY === "1" ? new EnvHttpProxyAgent() : null;
const proxiedFetch = envProxy
  ? ((url: Parameters<typeof undiciFetch>[0], init?: Parameters<typeof undiciFetch>[1]) => undiciFetch(url, { ...init, dispatcher: envProxy })) as unknown as ClientFetch
  : null;
const ai = dryRun || !needsModel ? null : new OpenAI({ apiKey: process.env.OPENAI_API_KEY, ...(proxiedFetch ? { fetch: proxiedFetch } : {}) });
const chatConfig = readChatConfig(process.env);
console.log(`${dryRun ? "ריצה יבשה" : "ריצה"} "${label}"${variant ? ` (וריאנט ${variant})` : ""}: ${fixtures.length} מקרים, מודל ${textModel()}, עד ${concurrency} במקביל\n`);

const cases: CaseResult[] = new Array(fixtures.length);
await pool(fixtures, concurrency, async (fixture, i) => {
  const result = await runCase(ai, fixture);
  cases[i] = result;
  const status = result.error ? `⚠️ ${result.error}`
    : result.checks ? `${result.checks.filter((r) => r.pass).length}/${result.checks.length} בדיקות${result.route && !result.route.accepted ? " · הנתיב לא היה מחזיר" : ""}`
    : "נבנתה בקשה";
  console.log(`${fixture.id}: ${status}${result.durationMs !== null ? ` (${(result.durationMs / 1000).toFixed(1)}s)` : ""}`);
});

const run: RunResult = {
  label,
  dryRun,
  variant,
  profile,
  startedAt: startedAt.toISOString(),
  finishedAt: new Date().toISOString(),
  git: gitInfo(),
  node: process.version,
  textModel: textModel(),
  reasoningEffort: textRequest(0).reasoning_effort,
  reasoningAllowanceTokens: REASONING_ALLOWANCE_TOKENS,
  imageModel: imageModel(),
  chatConfig: { historyMessages: chatConfig.historyMessages, historyMaxChars: chatConfig.historyMaxChars },
  fixturesSha256: fixturesHash(fixturesDir),
  prompts,
  promptBlocks: blocksUsed(cases),
  cases,
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "results.json"), JSON.stringify(run, null, 2) + "\n");
writeFileSync(join(outDir, "report.md"), renderReport(run));

const errors = cases.filter((c) => c.error).length;
const checked = cases.filter((c) => c.checks);
console.log(`\nנשמר ב-${relative(ROOT, outDir)} (results.json, report.md)`);
console.log(`סיכום: ${checked.filter((c) => c.checks!.every((r) => r.pass)).length}/${checked.length} מקרים עברו את כל הבדיקות; קריאות שנכשלו: ${errors}`);
process.exit(errors ? 1 : 0);
