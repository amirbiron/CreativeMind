/*
 * בדיקות ל-runner של ערכת הבדיקות (scripts/eval-run.ts), מול שרת OpenAI מדומה — כמו tests/ai/check-json-object.test.ts.
 * נבדק: שהבקשה זהה לבקשה של הנתיבים (textRequest, ‏response_format וההודעות מהפונקציות של lib), שהתוצאות נשמרות עם
 * הבדיקות, שקריאה שנכשלה נרשמת ומשנה את קוד היציאה, שתשובה קטועה של העורך נרשמת כ"הנתיב לא היה מחזיר", ושבלי מפתח או
 * בריצה יבשה אין שום פנייה לרשת. מה שלא נבדק כאן: המודל האמיתי.
 *     npm test        (או: node --test "tests/evals/*.test.ts")
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { responsesRequest, textRequest } from "../../lib/ai/model.ts";
import { loadFixtures } from "../../lib/evals/load.ts";
import type { RunResult } from "../../lib/evals/report.ts";
import { buildRequest } from "../../lib/evals/requests.ts";
import { homeSystemPrompt } from "../../lib/ai/assistants.ts";
import { DOCUMENT_SYSTEM } from "../../lib/documents/ai-actions.ts";
import { PRESENTATION_ROLE } from "../../lib/studio/presentation-prompt.ts";
import { STORYBOARD_ROLE } from "../../lib/studio/storyboard-prompt.ts";
import { IMAGE_ENGINEER_ROLE } from "../../lib/studio/image-prompt.ts";
import { HEBREW_LAYERS } from "../../lib/prompts/experiments/hebrew-instructions.ts";
import { LAYERS } from "../../lib/prompts/roles.ts";
import { copilotTools } from "../../lib/ai/tools/definitions.ts";
import { PLAYBOOKS } from "../../lib/prompts/playbooks.ts";

// משלב 6: התיאורים של הכלים של עמוד הבית נכנסים לגרסאות של כל מקרה עוזר. Playbook — רק כשהטקסט שלו נשלח בפועל
const HOME_TOOL_VERSIONS = ["tool-use-playbook@1", "tool-open-studio@1", "tool-save-document@1", "tool-generate-image@1"];

const SCRIPT = fileURLToPath(new URL("../../scripts/eval-run.ts", import.meta.url));
const FIXTURES = fileURLToPath(new URL("../../evals/fixtures", import.meta.url));
// מקרה אחד מכל ערכה — מספיק כדי לעבור בכל מסלול של ה-runner
const PICK = ["copilot/cop-001.yaml", "document/doc-001.yaml", "presentation/pres-005.yaml", "storyboard/story-001.yaml", "image/img-003.yaml"];

let server: Server;
let url = "";
let tmp = "";
let fixturesDir = "";
let mode: "ok" | "bad-image" | "error-doc" | "truncated-doc" | "tool" | "failed" | "playbook-fail" = "ok";
let bodies: Record<string, unknown>[] = [];

// מצגת במבנה DeckOutline v2 (presentation@4), שש שקופיות — מהדוגמה המשותפת (tests/fixtures/deck-outline.json)
const outline = JSON.parse(readFileSync(fileURLToPath(new URL("../fixtures/deck-outline.json", import.meta.url)), "utf8"));
const deck = { ...outline, title: "השקה", slides: Array.from({ length: 6 }, (_, i) => ({ ...outline.slides[0], title: `אדמה ${i + 1}` })) };
const story = { title: "נועה", characters: "נועה", scenes: Array.from({ length: 4 }, (_, i) => ({ title: `סצנה ${i}`, description: "תחנה", dialogue: "אוי", visual: "נועה במעיל צהוב בגשם" })) };
const IMAGE_ANSWER = 'Minimalist poster for a clothing store, plain light background, large bold Hebrew headline reading "מבצע סוף עונה" centered';
const DOC_ANSWER = "## מה חדש ב-Taskly\n\nהשקנו תזכורות חכמות ב-Taskly: הן לומדות מתי אתם מסיימים משימות ומזכירות בזמן הנכון. זמין בתוכנית Pro (₪39 לחודש). מדריך: https://taskly.example/smart-reminders";

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const body = JSON.parse(raw);
      bodies.push({ path: req.url, ...body });
      const send = (status: number, b: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
      // העוזרים (משלב 6) ב-Responses API: תשובה בצורה של Response (openai 4.104, resources/responses/responses.d.ts)
      if (req.url === "/v1/responses") {
        const text = "1. **שורש** — לחם חם\n2. **קמח וחלום**\n3. **המאפייה של המדבר**\n4. **בצק ירוק**";
        // שלב 6: במצב tool הסבב הראשון הוא קריאה ל-Playbook ולכלי שמחייב אישור, והשני — התשובה (כשהקלט כבר כולל את התוצאות)
        const hasOutput = (body.input as { type?: string }[]).some((i) => i.type === "function_call_output");
        // במצב failed: תשובה בסטטוס failed עם error (Response ב-resources/responses/responses.d.ts), בלי שגיאת HTTP
        // playbook-fail: סבב ראשון — קריאה ל-Playbook; השני (אחרי התוצאה) — failed
        if (mode === "playbook-fail" && !hasOutput) {
          return send(200, {
            id: "resp_p", object: "response", created_at: 0, model: `${body.model}-fake`, status: "completed", error: null, incomplete_details: null,
            output: [{ type: "function_call", id: "fc_1", call_id: "call_1", name: "use_playbook", arguments: '{"name":"naming"}', status: "completed" }],
            usage: { input_tokens: 50, input_tokens_details: { cached_tokens: 0 }, output_tokens: 10, output_tokens_details: { reasoning_tokens: 5 }, total_tokens: 60 },
          });
        }
        if (mode === "failed" || mode === "playbook-fail") {
          return send(200, {
            id: "resp_f", object: "response", created_at: 0, model: `${body.model}-fake`, status: "failed", incomplete_details: null,
            error: { code: "server_error", message: "The model failed for test" }, output: [],
            usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 0 }, output_tokens: 0, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 100 },
          });
        }
        if (mode === "tool" && !hasOutput) {
          return send(200, {
            id: "resp_t", object: "response", created_at: 0, model: `${body.model}-fake`, status: "completed", error: null, incomplete_details: null,
            output: [
              { type: "function_call", id: "fc_1", call_id: "call_1", name: "use_playbook", arguments: '{"name":"naming"}', status: "completed" },
              { type: "function_call", id: "fc_2", call_id: "call_2", name: "save_document", arguments: '{"title":"שמות","content":"1. שורש"}', status: "completed" },
            ],
            usage: { input_tokens: 50, input_tokens_details: { cached_tokens: 10 }, output_tokens: 30, output_tokens_details: { reasoning_tokens: 20 }, total_tokens: 80 },
          });
        }
        return send(200, {
          id: "resp_x", object: "response", created_at: 0, model: `${body.model}-fake`, status: "completed", error: null, incomplete_details: null,
          output: [{ type: "message", id: "msg_x", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] }],
          usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 0 }, output_tokens: 900, output_tokens_details: { reasoning_tokens: 700 }, total_tokens: 1000 },
        });
      }
      const system = String(body.messages[0].content);
      // הזיהוי לפי כרטיס התפקיד שבתוך ההוראות, ולא לפי תחילתן: משלב 3 רוב ההוראות מתחילות בשכבות המשותפות
      const isDoc = system === DOCUMENT_SYSTEM.text;
      if (isDoc && mode === "error-doc") {
        return send(400, { error: { message: "Bad request for test", type: "invalid_request_error", param: "messages", code: "bad_thing" } });
      }
      let content = "1. **שורש** — לחם חם\n2. **קמח וחלום**\n3. **המאפייה של המדבר**\n4. **בצק ירוק**";
      if (isDoc) content = DOC_ANSWER;
      else if (system.endsWith(PRESENTATION_ROLE.text)) content = JSON.stringify(deck);
      else if (system.endsWith(STORYBOARD_ROLE.text)) content = JSON.stringify(story);
      // מוח התמונות (שלב 5): הנחיה באנגלית שמשאירה את הכיתוב המבוקש כמו שהוא; ב-bad-image — תשובה בלי prompt
      else if (system.endsWith(IMAGE_ENGINEER_ROLE.text)) content = mode === "bad-image" ? JSON.stringify({ text: "x" }) : JSON.stringify({ prompt: IMAGE_ANSWER });
      send(200, {
        id: "x", object: "chat.completion", created: 0, model: `${body.model}-fake`,
        choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: isDoc && mode === "truncated-doc" ? "length" : "stop" }],
        usage: { prompt_tokens: 100, completion_tokens: 900, total_tokens: 1000, completion_tokens_details: { reasoning_tokens: 700 }, prompt_tokens_details: { cached_tokens: 0 } },
      });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  tmp = mkdtempSync(join(tmpdir(), "eval-runner-"));
  fixturesDir = join(tmp, "fixtures");
  for (const rel of PICK) {
    mkdirSync(join(fixturesDir, rel.split("/")[0]), { recursive: true });
    cpSync(join(FIXTURES, rel), join(fixturesDir, rel));
  }
});
after(() => {
  server.close();
  rmSync(tmp, { recursive: true, force: true });
});

let outCounter = 0;
function runScript(args: string[], env: Record<string, string | undefined>): Promise<{ code: number; out: string; dir: string }> {
  bodies = [];
  const dir = join(tmp, `out-${++outCounter}`);
  const childEnv = { ...process.env, OPENAI_BASE_URL: url, ...env };
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, "--fixtures", fixturesDir, "--out", dir, ...args], { env: childEnv as NodeJS.ProcessEnv }, (err, stdout, stderr) => {
      const code = err ? Number((err as { code?: number }).code ?? 1) : 0;
      resolve({ code, out: stdout + stderr, dir });
    });
  });
}

const results = (dir: string) => JSON.parse(readFileSync(join(dir, "results.json"), "utf8")) as RunResult;

test("ריצה מלאה: הבקשות זהות לבקשות של הנתיבים, התוצאות והדוח נשמרים, ושורת [ai-usage] לכל קריאה", async () => {
  mode = "ok";
  const { code, out, dir } = await runScript(["--label", "t"], { OPENAI_API_KEY: "fake" });
  assert.equal(code, 0, out);
  // חמש קריאות למודל — משלב 5 גם התמונה, דרך מוח התמונות
  assert.equal(bodies.length, 5);
  assert.equal((out.match(/^\[ai-usage\] /gm) ?? []).length, 5);
  for (const f of loadFixtures(fixturesDir)) {
    const req = buildRequest(f);
    if (req.kind === "image") assert.fail(`${f.id}: בקשת תמונה בלי המוח`);
    // העוזרים: Responses API, באותה צורה של המנוע (responsesRequest, ‏instructions ו-input); השאר: chat.completions
    // משלב 6 גם הכלים של ההקשר (copilotTools), אחרי input — באותו סדר שהמנוע שולח
    const expected = req.kind === "responses"
      ? { path: "/v1/responses", ...responsesRequest(req.answerTokens), input: req.input, ...(req.tools ? { tools: copilotTools(req.tools) } : {}) }
      : { path: "/v1/chat/completions", ...textRequest(req.answerTokens), ...(req.responseFormat ? { response_format: req.responseFormat } : {}), messages: req.messages };
    assert.ok(bodies.some((b) => JSON.stringify(b) === JSON.stringify(expected)), `${f.id}: הבקשה לא זהה לזו של הנתיב`);
  }
  const run = results(dir);
  assert.equal(run.cases.length, 5);
  assert.equal(run.dryRun, false);
  assert.ok(Object.values(run.prompts).includes(homeSystemPrompt("chat").text), "תמונת המצב של הוראות המערכת נשמרה");
  const cop = run.cases.find((c) => c.id === "cop-001")!;
  assert.equal(cop.route?.accepted, true);
  assert.equal(cop.response?.usage.reasoning_tokens, 700);
  assert.equal(cop.checks?.find((r) => r.name === "list_items_count")?.pass, true);
  const img = run.cases.find((c) => c.id === "img-003")!;
  assert.equal(img.route?.accepted, true);
  assert.equal(img.output, IMAGE_ANSWER, "הפלט שנבדק הוא ההנחיה של המוח, כמו שהייתה נשלחת למחולל");
  assert.ok(img.checks?.every((r) => r.pass), JSON.stringify(img.checks));
  const pres = run.cases.find((c) => c.id === "pres-005")!;
  assert.equal(pres.route?.accepted, true);
  assert.ok(pres.checks?.every((r) => r.pass), JSON.stringify(pres.checks));
  const report = readFileSync(join(dir, "report.md"), "utf8");
  assert.match(report, /# ריצת ערכת הבדיקות: t/);
  assert.match(report, /### cop-001 — ✔ כל הבדיקות/);
});

test("קריאה שנכשלה: נרשמת עם ההודעה מה-API, שאר המקרים רצים, וקוד היציאה 1", async () => {
  mode = "error-doc";
  const { code, out, dir } = await runScript(["--label", "t"], { OPENAI_API_KEY: "fake" });
  assert.equal(code, 1, out);
  const run = results(dir);
  const docCase = run.cases.find((c) => c.id === "doc-001")!;
  assert.match(docCase.error ?? "", /OpenAI 400 bad_thing param=messages/);
  assert.equal(docCase.checks, null);
  assert.equal(run.cases.filter((c) => c.error).length, 1);
  assert.ok(run.cases.find((c) => c.id === "cop-001")!.checks);
});

test("עורך: תשובה שנקטעה (finish_reason=length) נרשמת כתשובה שהנתיב לא היה מחזיר", async () => {
  mode = "truncated-doc";
  const { code, dir } = await runScript(["--label", "t", "--only", "doc-001"], { OPENAI_API_KEY: "fake" });
  assert.equal(code, 0);
  const docCase = results(dir).cases[0];
  assert.equal(docCase.route?.accepted, false);
  assert.match(docCase.route?.reason ?? "", /finish_reason=length/);
});

test("ריצה יבשה: בלי מפתח ובלי פנייה לרשת; הבקשות נבנות — גם של התמונות, שמשלב 5 עוברות דרך המוח", async () => {
  const { code, out, dir } = await runScript(["--dry-run"], { OPENAI_API_KEY: "" });
  assert.equal(code, 0, out);
  assert.equal(bodies.length, 0);
  const run = results(dir);
  assert.equal(run.dryRun, true);
  assert.equal(run.cases.find((c) => c.id === "cop-001")!.checks, null);
  const img = run.cases.find((c) => c.id === "img-003")!;
  assert.equal(img.checks, null);
  assert.equal(img.request.kind, "chat");
});

test("תמונה: כשהמוח מחזיר תשובה לא תקינה — לא מתקבלת, והבדיקות רצות על הבקשה שהייתה נשלחת (התיאור המקורי)", async () => {
  mode = "bad-image";
  const { code, dir } = await runScript(["--label", "t", "--only", "img-003"], { OPENAI_API_KEY: "fake" });
  assert.equal(code, 0);
  const img = results(dir).cases[0];
  assert.equal(img.route?.accepted, false);
  assert.match(img.route?.reason ?? "", /ההנחיה של המוח לא התקבלה \(missing prompt\)/);
  assert.match(img.output ?? "", /^פוסטר לחנות בגדים[\s\S]*\nסגנון: מינימליסטי$/);
});

test("בלי OPENAI_API_KEY: לא רץ, לא פונה לרשת, לא יוצר תיקייה, וקוד היציאה 2", async () => {
  const { code, out, dir } = await runScript(["--label", "t"], { OPENAI_API_KEY: "" });
  assert.equal(code, 2);
  assert.match(out, /חסר OPENAI_API_KEY/);
  assert.equal(bodies.length, 0);
  assert.equal(existsSync(dir), false);
});

test("לא דורס ריצה קיימת, ודגל לא מוכר — קוד יציאה 2 בלי קריאות", async () => {
  const existing = join(tmp, "existing");
  mkdirSync(existing);
  const r1 = await new Promise<{ code: number; out: string }>((resolve) => {
    execFile(process.execPath, [SCRIPT, "--fixtures", fixturesDir, "--out", existing, "--label", "t"], { env: { ...process.env, OPENAI_BASE_URL: url, OPENAI_API_KEY: "fake" } }, (err, stdout, stderr) => {
      resolve({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, out: stdout + stderr });
    });
  });
  assert.equal(r1.code, 2);
  assert.match(r1.out, /כבר קיימת/);
  const r2 = await runScript(["--label", "t", "--bogus"], { OPENAI_API_KEY: "fake" });
  assert.equal(r2.code, 2);
  assert.equal(bodies.length, 0);
});

test("--recheck על ריצה עם --profile: הפרופיל השמור מוחל על הערכה להשוואה, ולכן הריצה נבדקת מחדש ולא נדחית", async () => {
  mode = "ok";
  const first = await runScript(["--label", "t", "--profile", "professional"], { OPENAI_API_KEY: "fake" });
  assert.equal(first.code, 0, first.out);
  const run = results(first.dir);
  assert.equal(run.profile, "professional");
  assert.equal((run.cases[0].input as { profile?: string }).profile, "professional");
  const re = await runRecheck(first.dir, {});
  assert.equal(re.code, 0, re.out);
  assert.equal(bodies.length, 0);
  assert.ok(results(first.dir).recheck?.at);
  // פרופיל שכבר הוסר מהקוד (כמו quick): התשובות השמורות עדיין נבדקות
  const saved = JSON.parse(readFileSync(join(first.dir, "results.json"), "utf8"));
  saved.profile = "quick";
  for (const c of saved.cases) c.input.profile = "quick";
  writeFileSync(join(first.dir, "results.json"), JSON.stringify(saved));
  const old = await runRecheck(first.dir, {});
  assert.equal(old.code, 0, old.out);
});

test("--recheck: הבדיקות מחושבות מחדש על התשובות השמורות, בלי קריאות למודל; קלט שהשתנה — סירוב", async () => {
  mode = "ok";
  const first = await runScript(["--label", "t"], { OPENAI_API_KEY: "fake" });
  assert.equal(first.code, 0, first.out);
  const before = results(first.dir).cases.find((c) => c.id === "cop-001")!;
  assert.equal(before.checks?.find((r) => r.name === "list_items_count")?.pass, true);

  // משנים בדיקה במקרה (4 פריטים ← 5) ובודקים מחדש: התוצאה מתעדכנת, התשובה נשארת, ואין פנייה לרשת
  const file = join(fixturesDir, "copilot", "cop-001.yaml");
  const original = readFileSync(file, "utf8");
  try {
    writeFileSync(file, original.replace("list_items_count: 4", "list_items_count: 5"));
    const re = await runRecheck(first.dir, {});
    assert.equal(re.code, 0, re.out);
    assert.equal(bodies.length, 0);
    const after = results(first.dir);
    const cop = after.cases.find((c) => c.id === "cop-001")!;
    assert.equal(cop.checks?.find((r) => r.name === "list_items_count")?.pass, false);
    assert.equal(cop.response?.content, before.response?.content);
    assert.ok(after.recheck?.at);
    assert.match(readFileSync(join(first.dir, "report.md"), "utf8"), /הבדיקות חושבו מחדש/);

    // קלט שהשתנה: התשובה השמורה לא שייכת אליו — סירוב, והקובץ לא משתנה
    writeFileSync(file, original.replace("4 שמות", "5 שמות"));
    const saved = readFileSync(join(first.dir, "results.json"), "utf8");
    const refused = await runRecheck(first.dir, {});
    assert.equal(refused.code, 2);
    assert.match(refused.out, /cop-001 \(הקלט השתנה\)/);
    assert.equal(readFileSync(join(first.dir, "results.json"), "utf8"), saved);
  } finally {
    writeFileSync(file, original);
  }
});

function runRecheck(dir: string, env: Record<string, string>): Promise<{ code: number; out: string }> {
  bodies = [];
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, "--fixtures", fixturesDir, "--recheck", dir], { env: { ...process.env, OPENAI_BASE_URL: url, OPENAI_API_KEY: "", ...env } }, (err, stdout, stderr) => {
      resolve({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, out: stdout + stderr });
    });
  });
}

test("--variant hebrew-instructions: רק העוזרים רצים, ההוראות מתחילות בתרגום, והריצה מסומנת כניסוי", async () => {
  mode = "ok";
  const { code, out, dir } = await runScript(["--label", "he", "--variant", "hebrew-instructions"], { OPENAI_API_KEY: "fake" });
  assert.equal(code, 0, out);
  assert.equal(bodies.length, 1, "רק מקרה העוזר מתוך החמישה");
  // משלב 6 העוזרים ב-Responses API: הוראות המערכת בהודעת developer הראשונה בקלט
  assert.equal(bodies[0].path, "/v1/responses");
  const system = String((bodies[0].input as { role: string; content: string }[])[0].content);
  assert.ok(system.startsWith(HEBREW_LAYERS.base.text + "\n\n" + HEBREW_LAYERS.voice.text + "\n\n" + HEBREW_LAYERS.conversation.text + "\n\n"));
  for (const layer of Object.values(LAYERS)) assert.ok(!system.includes(layer.text), layer.id);
  const run = results(dir);
  assert.equal(run.variant, "hebrew-instructions");
  assert.deepEqual(run.cases.map((c) => c.id), ["cop-001"]);
  assert.deepEqual(run.cases[0].request.promptVersions, ["base-he@1", "voice-he@1", "conversation-he@2", "copilot@2", ...HOME_TOOL_VERSIONS]);
  assert.deepEqual(Object.keys(run.promptBlocks ?? {}), ["base-he@1", "conversation-he@2", "copilot@2", ...[...HOME_TOOL_VERSIONS].sort(), "voice-he@1"]);
  assert.match(readFileSync(join(dir, "report.md"), "utf8"), /וריאנט של ניסוי: `hebrew-instructions`/);
});

test("--variant: שם לא מוכר, או ערכה שהווריאנט לא חל עליה — קוד יציאה 2, בלי קריאות", async () => {
  const bad = await runScript(["--label", "x", "--variant", "nope"], { OPENAI_API_KEY: "fake" });
  assert.equal(bad.code, 2);
  assert.match(bad.out, /--variant: hebrew-instructions/);
  const wrongSuite = await runScript(["--label", "x", "--variant", "hebrew-instructions", "--suite", "document"], { OPENAI_API_KEY: "fake" });
  assert.equal(wrongSuite.code, 2);
  assert.match(wrongSuite.out, /חל רק על: copilot/);
  assert.equal(bodies.length, 0);
});

test("ריצה רגילה: כל מקרה מתעד את הבלוקים שלו, והריצה — את ה-hash של כל בלוק שנשלח", async () => {
  mode = "ok";
  const { code, dir } = await runScript(["--label", "t"], { OPENAI_API_KEY: "fake" });
  assert.equal(code, 0);
  const run = results(dir);
  const byId = Object.fromEntries(run.cases.map((c) => [c.id, c.request.promptVersions]));
  assert.deepEqual(byId["cop-001"], ["base@1", "voice@1", "conversation@2", "copilot@2", ...HOME_TOOL_VERSIONS]);
  assert.deepEqual(byId["doc-001"], ["document-editor@3", "document-action-shorten@1"]);
  assert.deepEqual(byId["img-003"], ["base@1", "image-prompt-engineer@1"]);
  assert.equal(run.variant, null);
  assert.ok(run.promptBlocks && run.promptBlocks["copilot@2"]?.length === 64);
});

test("כלים (שלב 6): הסבבים כמו במנוע — Playbook חוזר עם הטקסט שלו, הצעה חוזרת כ'הוצע', השימוש מסוכם, והקריאות נשמרות", async () => {
  mode = "tool";
  const { code, out, dir } = await runScript(["--label", "tools", "--only", "cop-001"], { OPENAI_API_KEY: "fake" });
  mode = "ok";
  assert.equal(code, 0, out);
  assert.equal(bodies.length, 2, "שני סבבים");
  assert.equal((out.match(/^\[ai-usage\] /gm) ?? []).length, 2, "שורת שימוש לכל סבב");
  const first = bodies[0] as { input: unknown[]; tool_choice?: string };
  const second = bodies[1] as { input: { type?: string; call_id?: string; output?: string; name?: string }[]; tool_choice?: string };
  assert.ok(!("tool_choice" in first) && !("tool_choice" in second), "tool_choice רק בסבב השלישי");
  const added = second.input.slice(first.input.length);
  assert.deepEqual(added.map((i) => i.type), ["function_call", "function_call", "function_call_output", "function_call_output"]);
  assert.equal(added[2].output, PLAYBOOKS.naming.block.text, "use_playbook — הטקסט של ה-Playbook, כמו בשער הכלים");
  assert.deepEqual(JSON.parse(added[3].output ?? "{}").status, "proposed", "הצעה — 'הוצע', כמו בפרודקשן");
  const cop = results(dir).cases[0];
  assert.deepEqual(cop.toolCalls?.map((t) => [t.name, t.result]), [["use_playbook", "output"], ["save_document", "proposed"]]);
  assert.equal(cop.rounds, 2);
  assert.equal(cop.response?.usage.prompt_tokens, 150, "קלט: סכום שני הסבבים");
  assert.equal(cop.response?.usage.cached_tokens, 10);
  assert.equal(cop.response?.usage.finish_reason, "stop", "finish_reason של הסבב האחרון");
  assert.match(readFileSync(join(dir, "report.md"), "utf8"), /\*\*כלים \(2 סבבים\):\*\* `use_playbook` — תוצאה מיידית · `save_document` — הוצע/);
  // ה-Playbook שהטקסט שלו נשלח נרשם בנפרד מהבקשה (הבקשה היא הזהות של המקרה, ונשארת כפי שנבנתה), ונכנס לתמונת המצב של הריצה
  assert.deepEqual(cop.sentBlocks, ["playbook-naming@1"]);
  assert.ok(!cop.request.promptVersions.includes("playbook-naming@1"), "הבקשה לא השתנתה לפי בחירת המודל");
  assert.ok(results(dir).promptBlocks?.["playbook-naming@1"]?.length === 64);
  assert.match(readFileSync(join(dir, "report.md"), "utf8"), /\*\*נשלחו בתוך התור:\*\* `playbook-naming@1`/);
});

test("Playbook נשלח, והסבב הבא נכשל: הקריאה נרשמת כנכשלה — והקריאות לכלים והבלוק שנשלח נשמרים", async () => {
  mode = "playbook-fail";
  const { code, out, dir } = await runScript(["--label", "pbfail", "--only", "cop-001"], { OPENAI_API_KEY: "fake" });
  mode = "ok";
  assert.equal(code, 1, out);
  const cop = results(dir).cases[0];
  assert.match(cop.error ?? "", /^response\.failed/);
  assert.deepEqual(cop.toolCalls?.map((t) => t.name), ["use_playbook"]);
  assert.deepEqual(cop.sentBlocks, ["playbook-naming@1"]);
  assert.ok(results(dir).promptBlocks?.["playbook-naming@1"], "גם בריצה שנכשלה — תמונת המצב כוללת את מה שנשלח");
});

test("תשובה בסטטוס failed (Responses API, בלי זרם): נרשמת כקריאה שנכשלה, וקוד היציאה 1 — לא 'תשובה ריקה'", async () => {
  mode = "failed";
  const { code, out, dir } = await runScript(["--label", "failed", "--only", "cop-001"], { OPENAI_API_KEY: "fake" });
  mode = "ok";
  assert.equal(code, 1, out);
  const cop = results(dir).cases[0];
  assert.match(cop.error ?? "", /^response\.failed: server_error/);
  assert.equal(cop.checks, null);
});
