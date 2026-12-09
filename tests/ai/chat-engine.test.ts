/*
 * בדיקות למנוע השיחה (lib/ai/chat.ts) — הקוד האמיתי, מול שרת HTTP מקומי שמחקה את OpenAI, כולל streaming. הבדיקה
 * קוראת את גוף הבקשה שהגיע לשרת בפועל (מה המודל מקבל), ואת האירועים שהמנוע הזרים בפועל — ולא את מה שהקוד "התכוון".
 *     npm test        (או: node --test "tests/ai/*.test.ts")
 *
 * ה-SDK של openai קורא את כתובת השרת מ-OPENAI_BASE_URL (node_modules/openai/index.js, הבנאי של OpenAI). משלב 6 המנוע
 * קורא ל-Responses API, והשרת המדומה עונה בפורמט ה-SSE שלו, כמו ש-SDK מפענח (node_modules/openai/streaming.js,
 * ‏fromSSEResponse): לכל אירוע "event: <type>" ו-"data: <json>" (ResponseStreamEvent ב-resources/responses/responses.d.ts) —
 * response.created, ‏response.output_text.delta, ובסוף response.completed או response.incomplete עם התשובה וה-usage.
 * אירוע בשם error ה-SDK זורק כשגיאה.
 * המסד כאן הוא דמה שרושמת את השאילתות ומחזירה שורות; סדר ההודעות ו-RLS נבדקים על Postgres אמיתי
 * ב-tests/db/conversations.sql.mjs. מה שלא נבדק כאן: supabase-js ו-PostgREST עצמם, והמודל האמיתי.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { runChatTurn, type ChatResult } from "../../lib/ai/chat.ts";
import { parseChatEvent, type ChatEvent } from "../../lib/ai/chat-events.ts";
import { BUDGET_ESTIMATES, BUDGET_MESSAGES } from "../../lib/ai/budget.ts";

type Row = { role: "user" | "assistant"; content: string };
/**
 * תשובת השרת המדומה: שגיאת HTTP (לפני הזרם), או זרם של אירועים. pauseAfter — עוצר אחרי אירוע, בשביל בדיקת ביטול;
 * cutAfter — מסיים את הגוף אחרי אירוע, בלי אירוע סיום (החיבור נקטע)
 */
type OpenAiReply =
  | { kind: "http"; status: number; body: unknown }
  | { kind: "sse"; events: Record<string, unknown>[]; pauseAfter?: number; cutAfter?: number };

let server: Server;
let requests: Record<string, unknown>[] = [];
let reply: OpenAiReply;
/** תשובות לסבבים הבאים של אותו תור (שלב 6, כלים): כל בקשה לוקחת את הראשונה בתור, ובלי תור — את reply */
let replyQueue: OpenAiReply[] = [];
/** האם השרת המדומה ראה את החיבור נסגר לפני שסיים לשלוח */
let clientClosedEarly = false;

/**
 * המודל שעונה בבדיקות — שונה במכוון מהמודל שהתבקש, כדי לבדוק שנשמר המודל שענה. אין לו מחיר במחירון (lib/ai/cost.ts מחפש שם
 * מדויק), ולכן בבדיקות האלה העלות לא ידועה וההזמנה לא נסגרת. הסגירה לפי עלות נבדקת עם PRICED_MODEL
 */
const MODEL = "gpt-6.2-sol-2026-11-01";
/** השם שה-API האמיתי מחזיר ("gpt-6.2-sol" בכל הקריאות שנשמרו בריצות של ערכת הבדיקות), ויש לו מחיר */
const PRICED_MODEL = "gpt-6.2-sol";
const BUDGET_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
/** התשובה הסופית, כמו באירוע response.completed / response.incomplete (Response ב-resources/responses/responses.d.ts) */
function finalResponse(status: "completed" | "incomplete", text: string, usage: Record<string, unknown>, model = MODEL) {
  return {
    id: "resp_test", object: "response", created_at: 0, model, status, error: null,
    incomplete_details: status === "incomplete" ? { reason: "max_output_tokens" } : null,
    output: text ? [{ type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] }] : [],
    usage,
  };
}

const delta = (text: string) => ({ type: "response.output_text.delta", item_id: "msg_1", output_index: 0, content_index: 0, delta: text });

/**
 * תשובה בזרם: response.created, כמה חתיכות טקסט, ובסוף response.completed (או response.incomplete עם max_output_tokens,
 * כש-finish הוא "length") עם ה-usage. finish הוא במונחים של chat.completions, כמו שהמנוע גוזר אותו (responseFinishReason)
 */
function answer(content: string, finish: "stop" | "length" = "stop", usage: Record<string, unknown> = { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, model = MODEL): OpenAiReply {
  const parts = content ? [content.slice(0, Math.ceil(content.length / 2)), content.slice(Math.ceil(content.length / 2))].filter(Boolean) : [];
  return {
    kind: "sse",
    events: [
      { type: "response.created", response: { id: "resp_test", object: "response", status: "in_progress", model } },
      ...parts.map(delta),
      finish === "stop"
        ? { type: "response.completed", response: finalResponse("completed", content, usage, model) }
        : { type: "response.incomplete", response: finalResponse("incomplete", content, usage, model) },
    ],
  };
}

/** מה שנשלח למודל בתור אחד: הקלט — הוראות המערכת כהודעת developer ראשונה, ואחריהן ההקשר, ההיסטוריה וההודעה */
function sentMessages(request: Record<string, unknown>): Row[] {
  return request.input as Row[];
}

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      requests.push({ path: req.url, ...JSON.parse(raw || "{}") });
      const r = replyQueue.length ? replyQueue.shift()! : reply;
      if (r.kind === "http") {
        res.writeHead(r.status, { "content-type": "application/json" });
        res.end(JSON.stringify(r.body));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      let finished = false;
      res.on("close", () => { if (!finished) clientClosedEarly = true; });
      const upto = r.pauseAfter ?? r.cutAfter ?? r.events.length;
      r.events.slice(0, upto).forEach((e, i) => res.write(`event: ${String(e.type)}\ndata: ${JSON.stringify({ ...e, sequence_number: i })}\n\n`));
      if (r.pauseAfter !== undefined) return; // ממתין — הבדיקה מבטלת מהצד של הדפדפן
      // r.cutAfter: החיבור נקטע — סוף הגוף בלי אירוע סיום. אחרת האירוע האחרון הוא הסיום. ב-Responses אין "[DONE]"
      finished = true;
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
after(() => { server.closeAllConnections(); server.close(); });

/** התוצאה של המנוע: זרם (כל האירועים, אחרי קריאה עד הסוף) או ChatResult (שגיאה לפני הזרם) */
type TurnOpts = Omit<Parameters<typeof runChatTurn>[0], "requestSignal" | "userId"> & { requestSignal?: AbortSignal; userId?: string };
/** המשתמש של הבדיקות. לא ב-ADMIN_USER_IDS, ולכן עובר דרך התקציב */
const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
async function run(opts: TurnOpts): Promise<{ status: number; events: ChatEvent[]; result: ChatResult | null }> {
  // בלי signal מהבדיקה — signal של בקשה שלא מתנתקת
  const res = await runChatTurn({ userId: USER, ...opts, requestSignal: opts.requestSignal ?? new AbortController().signal });
  if (!(res instanceof Response)) return { status: res.status, events: [], result: res };
  assert.match(res.headers.get("content-type") ?? "", /^application\/x-ndjson/);
  const text = await res.text();
  const events = text.split("\n").map(parseChatEvent).filter((e): e is ChatEvent => e !== null);
  return { status: res.status, events, result: null };
}
const deltas = (events: ChatEvent[]) => events.filter((e) => e.type === "text_delta").map((e) => (e as { text: string }).text).join("");
const CTX = "<context>הקשר</context>";
/** דמה של לקוח Supabase: שרשרת שאילתות שרושמת מה התבקש, ומחזירה היסטוריה מהחדשה לישנה לפי limit */
function fakeDb(opts: { history?: Row[]; allowed?: boolean; refusal?: "user" | "global"; failInsert?: boolean; attach?: (ids: string[]) => { data: unknown; error: unknown }; linked?: (ids: string[]) => string[] } = {}) {
  // הצעות שנוצרו (action_proposals, שלב 6): insert(...).select(...).single() מחזיר את השורה, כמו PostgREST
  const newestFirst = [...(opts.history ?? [])].reverse();
  const log = { historyQuery: null as null | Record<string, unknown>, inserts: [] as unknown[], updates: [] as unknown[], rpc: [] as string[], rpcArgs: [] as Record<string, unknown>[], linkedQueries: [] as Record<string, unknown>[] };
  let seq = 100;
  const db = {
    rpc(name: string, args?: Record<string, unknown>) {
      log.rpc.push(name);
      log.rpcArgs.push({ name, ...(args ?? {}) });
      // התקציב (supabase/schema.sql): שמירה בצד מחזירה מזהה, או סירוב עם סיבה; סגירה מחזירה true
      if (name === "reserve_ai_budget") {
        const refused = opts.refusal ?? (opts.allowed === false ? "user" : null);
        return Promise.resolve({ data: refused ? { ok: false, reason: refused } : { ok: true, id: BUDGET_ID }, error: null });
      }
      if (name === "settle_ai_budget") return Promise.resolve({ data: true, error: null });
      // attach_action_proposals מחזירה כמה הצעות קושרו (supabase/schema.sql); כברירת מחדל — כולן
      if (name === "attach_action_proposals") return Promise.resolve(opts.attach ? opts.attach(args?.p_ids as string[]) : { data: (args?.p_ids as string[]).length, error: null });
      return Promise.resolve({ data: opts.allowed ?? true, error: null });
    },
    from(table: string) {
      const q: Record<string, unknown> = { table, eq: [] as unknown[] };
      const chain = {
        select(cols: string) { q.select = cols; return chain; },
        eq(col: string, val: unknown) { (q.eq as unknown[]).push([col, val]); return chain; },
        in(col: string, vals: unknown[]) { q.in = [col, vals]; return chain; },
        order(col: string, o: { ascending: boolean }) { q.order = [col, o.ascending]; return chain; },
        limit(n: number) { q.limit = n; return chain; },
        insert(rows: Record<string, unknown>[]) { q.insert = rows; return chain; },
        single() { q.single = true; return chain; },
        update(values: unknown) { q.update = values; return chain; },
        then(resolve: (v: unknown) => void) {
          if (q.insert && table === "action_proposals") {
            log.inserts.push({ table, row: q.insert });
            const row = { id: `00000000-0000-4000-8000-00000000000${++seq % 10}`, status: "pending", message_id: null, result: null, error_code: null, decided_at: null, ...(q.insert as unknown as Record<string, unknown>) };
            return resolve({ data: row, error: null });
          }
          if (q.insert) {
            log.inserts.push(q.insert);
            if (opts.failInsert) return resolve({ data: null, error: { message: "insert failed for test", code: "XX000" } });
            // מוחזרות בסדר הפוך בכוונה: המנוע צריך למיין לפי seq ולא לסמוך על סדר התשובה
            const saved = (q.insert as Record<string, unknown>[]).map((r) => ({ id: `m${++seq}`, role: r.role, content: r.content, created_at: "2026-12-08T00:00:00Z", seq }));
            return resolve({ data: saved.reverse(), error: null });
          }
          if (q.update) { log.updates.push({ table, values: q.update, eq: q.eq }); return resolve({ data: null, error: null }); }
          // קריאת המצב אחרי כשל בקישור (linkedProposalIds): אילו מההצעות מקושרות בפועל — לפי opts.linked; ברירת מחדל — אף אחת
          if (table === "action_proposals") {
            log.linkedQueries.push(q);
            const ids = (q.in as [string, string[]])[1];
            return resolve({ data: (opts.linked ? opts.linked(ids) : []).map((id) => ({ id })), error: null });
          }
          log.historyQuery = q;
          return resolve({ data: newestFirst.slice(0, q.limit as number), error: null });
        },
      };
      return chain;
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { db: db as any, log };
}

function setEnv(env: Record<string, string | undefined>) {
  replyQueue = [];
  for (const k of ["OPENAI_API_KEY", "OPENAI_TEXT_MODEL", "AI_CHAT_HISTORY_MESSAGES", "AI_CHAT_HISTORY_MAX_CHARS", "ADMIN_USER_IDS"]) delete process.env[k];
  Object.assign(process.env, { OPENAI_API_KEY: "test-key", OPENAI_TEXT_MODEL: "gpt-6.2-sol", ...env });
  requests = [];
}

const pairs = (n: number): Row[] => Array.from({ length: n }, (_, i) => [
  { role: "user" as const, content: `שאלה ${i + 1}` }, { role: "assistant" as const, content: `תשובה ${i + 1}` },
]).flat();

test("תור ראשון: מה נשלח למודל, האירועים שהוזרמו, מה נשמר, ושם השיחה", async () => {
  setEnv({});
  reply = answer("שלום! איך אפשר לעזור?");
  const { db, log } = fakeDb();
  const { status, events } = await run({ route: "test", db, conversationId: "c1", prompt: "  כתוב לי\nשיר קצר  ", system: "הוראות", context: CTX });
  assert.equal(status, 200);

  assert.equal(requests.length, 1);
  const sent = requests[0];
  // משלב 6: Responses API, באותה מדיניות (lib/ai/model.ts, ‏responsesRequest)
  assert.equal(sent.path, "/v1/responses");
  assert.equal(sent.model, "gpt-6.2-sol");
  assert.equal(sent.max_output_tokens, 2000 + 25000, "2000 לתשובה ועוד 25,000 לחשיבה");
  assert.deepEqual(sent.reasoning, { effort: "medium" });
  assert.equal(sent.store, false, "התשובות לא נשמרות אצל OpenAI (ב-Responses ברירת המחדל היא לשמור)");
  assert.equal(sent.stream, true);
  for (const p of ["max_tokens", "max_completion_tokens", "reasoning_effort", "messages"]) assert.equal(p in sent, false, `${p} (של chat.completions) לא נשלח`);
  // gpt-6.2-sol לא מקבל פרמטרי דגימה (מדריך המעבר של OpenAI) — אף אחד מהם לא יוצא מהמנוע
  for (const p of ["temperature", "top_p", "logprobs", "top_logprobs"]) assert.equal(p in sent, false, `${p} לא נשלח`);
  // לא בשדה instructions: ב-gpt-6.2 הוא נשלח אחרי הקלט, ושום דבר לא נשמר במטמון (lib/ai/chat.ts, ‏chatTurnInput)
  assert.equal("instructions" in sent, false);
  assert.deepEqual(sent.input, [
    { role: "developer", content: "הוראות" },
    { role: "user", content: CTX },
    { role: "user", content: "כתוב לי\nשיר קצר" },
  ], "הוראות כהודעת developer ראשונה, הקשר כהודעת נתונים, ואז ההודעה");

  // האירועים: started, ‏thinking, הטקסט בחלקים, ואז completed עם שתי ההודעות שנשמרו — השאלה לפני התשובה
  assert.deepEqual(events.slice(0, 2), [{ type: "started", conversationId: "c1" }, { type: "status", code: "thinking" }]);
  assert.ok(events.filter((e) => e.type === "text_delta").length >= 2, "הטקסט מוזרם בחלקים");
  assert.equal(deltas(events), "שלום! איך אפשר לעזור?");
  const last = events.at(-1);
  assert.equal(last?.type, "completed");
  const messages = (last as { messages: Record<string, unknown>[] }).messages;
  assert.deepEqual(messages.map((m) => m.role), ["user", "assistant"], "השאלה לפני התשובה, גם כשהמסד החזיר אותן הפוך");
  assert.equal(messages[1].content, "שלום! איך אפשר לעזור?");
  assert.equal("seq" in messages[0], false);

  // התקציב: שמירה בצד לפני הקריאה. המודל שענה כאן בלי מחיר, ולכן העלות לא ידועה — אין סגירה, וההערכה נשארת
  assert.deepEqual(log.rpcArgs, [{ name: "reserve_ai_budget", p_kind: "chat", p_estimate: BUDGET_ESTIMATES.chat }]);
  assert.deepEqual(log.historyQuery?.order, ["seq", false], "ההיסטוריה ממוינת לפי seq, מהחדשה");
  assert.deepEqual(log.inserts, [[
    { conversation_id: "c1", role: "user", content: "כתוב לי\nשיר קצר" },
    { conversation_id: "c1", role: "assistant", content: "שלום! איך אפשר לעזור?", model: MODEL },
  ]]);
  assert.deepEqual(log.updates, [{ table: "conversations", values: { title: "כתוב לי שיר קצר" }, eq: [["id", "c1"]] }]);
});

test("זיכרון: 50 כברירת מחדל, משתנה הסביבה קובע, ההיסטוריה נשלחת מהישנה לחדשה אחרי ההקשר", async () => {
  setEnv({});
  reply = answer("ת");
  let { db, log } = fakeDb({ history: pairs(40) });
  await run({ route: "test", db, conversationId: "c1", prompt: "עוד", system: "ס", context: CTX });
  assert.equal(log.historyQuery?.limit, 50);
  let msgs = sentMessages(requests[0]);
  assert.equal(msgs.length, 1 + 1 + 50 + 1);
  assert.equal(msgs[2].content, "שאלה 16", "80 הודעות בשיחה, ונשלחות 50 האחרונות: מההודעה ה-31 (שאלה 16)");
  assert.equal(msgs[51].content, "תשובה 40");
  assert.deepEqual(log.updates, [], "לא התור הראשון — שם השיחה לא משתנה");

  setEnv({ AI_CHAT_HISTORY_MESSAGES: "4" });
  ({ db, log } = fakeDb({ history: pairs(5) }));
  await run({ route: "test", db, conversationId: "c1", prompt: "עוד", system: "ס", context: CTX });
  assert.equal(log.historyQuery?.limit, 4);
  msgs = sentMessages(requests[0]);
  assert.deepEqual(msgs.map((m) => m.content), ["ס", CTX, "שאלה 4", "תשובה 4", "שאלה 5", "תשובה 5", "עוד"]);
});

test("זיכרון כבוי (0): אין היסטוריה, ובכל זאת יודעים שזה לא התור הראשון", async () => {
  setEnv({ AI_CHAT_HISTORY_MESSAGES: "0" });
  reply = answer("ת");
  const { db, log } = fakeDb({ history: pairs(2) });
  await run({ route: "test", db, conversationId: "c1", prompt: "עוד", system: "ס", context: CTX });
  assert.equal(log.historyQuery?.limit, 1);
  assert.deepEqual(sentMessages(requests[0]).map((m) => m.content), ["ס", CTX, "עוד"]);
  assert.deepEqual(log.updates, [], "שם השיחה לא נדרס בכל הודעה");
});

test("תקרת תווים: ההיסטוריה נחתכת מהישנה", async () => {
  setEnv({ AI_CHAT_HISTORY_MAX_CHARS: "15" });
  reply = answer("ת");
  const { db } = fakeDb({ history: pairs(3) }); // כל הודעה 6–7 תווים
  await run({ route: "test", db, conversationId: "c1", prompt: "עוד", system: "ס", context: CTX });
  assert.deepEqual(sentMessages(requests[0]).map((m) => m.content), ["ס", CTX, "שאלה 3", "תשובה 3", "עוד"]);
});

/** מריץ את fn ואוסף את מה שנכתב ל-console.error */
async function captureErrors<T>(fn: () => Promise<T>): Promise<{ value: T; errors: string[] }> {
  const errors: string[] = [];
  const orig = console.error; console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ")); };
  try { return { value: await fn(), errors }; } finally { console.error = orig; }
}

test("תשובה ריקה כי נגמרה תקרת האורך: אירוע error עם הקוד length, בלי שמירה, נרשם בלוג", async () => {
  setEnv({});
  reply = answer("", "length");
  const { db, log } = fakeDb();
  const { value, errors } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX }));
  assert.deepEqual(value.events.at(-1), { type: "error", code: "length", retryable: true });
  assert.ok(!value.events.some((e) => e.type === "completed"));
  assert.deepEqual(log.inserts, []);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /finish_reason=length/);
});

test("שגיאה מ-OpenAI על הבקשה עצמה (לפני הזרם): 502 JSON עם הודעה ברורה, נרשם בלוג, בלי שמירה", async () => {
  setEnv({});
  reply = { kind: "http", status: 400, body: { error: { message: "Unsupported parameter", type: "invalid_request_error", code: "unsupported_parameter" } } };
  const { db, log } = fakeDb();
  const { value, errors } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX }));
  assert.equal(value.status, 502);
  assert.match(String(value.result?.body.error), /לא הצליח לענות/);
  assert.deepEqual(log.inserts, []);
  assert.match(errors[0], /OpenAI 400 unsupported_parameter/);
});

test("שגיאה באמצע הזרם: אחרי טקסט חלקי — error עם model_failed, בלי completed ובלי שמירה", async () => {
  setEnv({});
  reply = { kind: "sse", events: [delta("התחלה של תשובה"), { type: "error", code: "server_error", message: "server had an error", param: null }] };
  const { db, log } = fakeDb();
  const { value, errors } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX }));
  assert.equal(deltas(value.events), "התחלה של תשובה");
  assert.deepEqual(value.events.at(-1), { type: "error", code: "model_failed", retryable: true });
  assert.ok(!value.events.some((e) => e.type === "completed"), "טקסט חלקי לא מסומן כתשובה שהושלמה");
  assert.deepEqual(log.inserts, []);
  assert.ok(errors.some((e) => /server had an error/.test(e)), "השגיאה נרשמה בלוג");
});

test("כשל בשמירה: error עם save_failed (ולא completed), נרשם בלוג", async () => {
  setEnv({});
  reply = answer("תשובה מלאה");
  const { db, log } = fakeDb({ failInsert: true });
  const { value, errors } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX }));
  assert.deepEqual(value.events.at(-1), { type: "error", code: "save_failed", retryable: true });
  assert.equal(log.inserts.length, 1, "ניסה לשמור פעם אחת");
  assert.ok(errors.some((e) => /save turn/.test(e) && /insert failed for test/.test(e)));
});

test("ביטול מהדפדפן באמצע: הקריאה ל-OpenAI נסגרת, ושום דבר לא נשמר", async () => {
  setEnv({});
  clientClosedEarly = false;
  reply = { ...answer("חלק ראשון וחלק שני"), pauseAfter: 2 } as OpenAiReply;
  const { db, log } = fakeDb();
  const res = await runChatTurn({ route: "test", db, userId: USER, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX, requestSignal: new AbortController().signal });
  assert.ok(res instanceof Response);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let seen = "";
  while (!seen.includes("text_delta")) seen += decoder.decode((await reader.read()).value, { stream: true });
  await reader.cancel();
  // מחכים שהשרת המדומה יראה את החיבור נסגר
  for (let i = 0; i < 50 && !clientClosedEarly; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(clientClosedEarly, true, "הבקשה ל-OpenAI בוטלה (החיבור נסגר לפני [DONE])");
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(log.inserts, [], "תשובה שבוטלה לא נשמרת");
});

test("ניתוק לפני שהזרם עובר לדפדפן (התגובה נסגרה, ו-cancel() לא נקרא): ה-signal של הבקשה מבטל את OpenAI, ושום דבר לא נשמר", async () => {
  setEnv({});
  clientClosedEarly = false;
  reply = { ...answer("חלק ראשון וחלק שני"), pauseAfter: 2 } as OpenAiReply;
  const { db, log } = fakeDb();
  const request = new AbortController();
  const res = await runChatTurn({ route: "test", db, userId: USER, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX, requestSignal: request.signal });
  assert.ok(res instanceof Response);
  // לא קוראים את הגוף ולא מבטלים אותו — כמו pipeToNodeResponse ב-Next כשהתגובה כבר נסגרה. רק הבקשה מתבטלת
  request.abort();
  for (let i = 0; i < 50 && !clientClosedEarly; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(clientClosedEarly, true, "הבקשה ל-OpenAI בוטלה (החיבור נסגר לפני [DONE])");
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(log.inserts, [], "תור של משתמש שהתנתק לא נשמר");
});

test("ניתוק בזמן create: בלי קריאה שממשיכה ובלי שמירה, ולא נרשם כתקלה של המודל", async () => {
  setEnv({});
  reply = answer("ת");
  const { db, log } = fakeDb();
  const request = new AbortController();
  request.abort();
  const { value, errors } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX, requestSignal: request.signal }));
  assert.equal(value.result?.status, 499);
  assert.deepEqual(log.inserts, []);
  assert.deepEqual(errors, [], "ביטול של המשתמש אינו שגיאה בלוג");
});

test("הזרם נגמר בלי finish_reason (החיבור למודל נקטע): error עם model_failed, הטקסט החלקי לא נשמר, ונרשם בלוג", async () => {
  setEnv({});
  // החתיכות: role, שני חלקי טקסט — ואז סוף הגוף, בלי חתיכת finish_reason, בלי usage ובלי [DONE]
  reply = { ...answer("חלק ראשון וחלק שני"), cutAfter: 3 } as OpenAiReply;
  const { db, log } = fakeDb();
  const { value, errors } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX }));
  assert.equal(deltas(value.events), "חלק ראשון וחלק שני", "הטקסט הוזרם לפני שהחיבור נקטע");
  assert.deepEqual(value.events.at(-1), { type: "error", code: "model_failed", retryable: true });
  assert.ok(!value.events.some((e) => e.type === "completed"));
  assert.deepEqual(log.inserts, [], "טקסט חלקי לא נשמר כתשובה");
  assert.ok(errors.some((e) => e.includes("התור נגמר בלי סיום (finish_reason=none)")), errors.join(" | "));
});

test("סירובים לפני המודל: הודעה ריקה, ארוכה מדי, בלי מפתח, ומכסה שנגמרה", async () => {
  setEnv({});
  reply = answer("ת");
  let { db, log } = fakeDb();
  const turn = (prompt: unknown) => run({ route: "test", db, conversationId: "c1", prompt, system: "ס", context: CTX });
  assert.equal((await turn("   ")).status, 400);
  assert.equal((await turn(42)).status, 400);
  // 12,000 תווים מותר; 12,001 לא. אמוג'י הוא תו אחד (שתי יחידות UTF-16)
  assert.equal((await turn("😀".repeat(12001))).status, 413);
  assert.deepEqual(log.rpc, []);
  assert.equal(requests.length, 0);
  assert.equal((await turn("😀".repeat(12000))).status, 200);

  setEnv({ OPENAI_API_KEY: "" });
  ({ db, log } = fakeDb());
  assert.equal((await turn("שאלה")).status, 503);

  setEnv({});
  ({ db, log } = fakeDb({ allowed: false }));
  const refused = await turn("שאלה");
  assert.equal(refused.status, 429);
  assert.deepEqual(refused.result?.body, { error: BUDGET_MESSAGES.user }, "התקציב של המשתמש נוצל — ההודעה שלו");
  assert.equal(requests.length, 0);
  assert.deepEqual(log.inserts, []);

  ({ db, log } = fakeDb({ refusal: "global" }));
  const globalRefused = await turn("שאלה");
  assert.equal(globalRefused.status, 429);
  assert.deepEqual(globalRefused.result?.body, { error: BUDGET_MESSAGES.global }, "התקרה של כל המשתמשים נוצלה — הודעה אחרת");
  assert.equal(requests.length, 0);
});

test("התקציב: תור שהושלם נסגר לפי העלות בפועל — סכום כל הסבבים; אדמין לא עובר דרך התקציב בכלל", async () => {
  setEnv({});
  // שני סבבים: קריאה לכלי (4 טוקני קלט, 2 פלט), ואז תשובה (10 קלט, 5 פלט) — במחיר של gpt-6.2-sol: ‏(4×2 + 2×10) + (10×2 + 5×10) = 98
  replyQueue = [toolRound("use_playbook", { name: "naming" }, "", PRICED_MODEL), answer("שמות", "stop", { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, PRICED_MODEL)];
  let { db, log } = fakeDb();
  const { events } = await run({ route: "test", db, conversationId: "c1", prompt: "שמות לבית קפה", system: "ס", context: CTX, tools: { userId: USER, projectId: null, scope: "home", briefVersion: null } });
  assert.equal(events.at(-1)?.type, "completed");
  assert.deepEqual(log.rpcArgs.filter((r) => r.name !== "attach_action_proposals"), [
    { name: "reserve_ai_budget", p_kind: "chat", p_estimate: BUDGET_ESTIMATES.chat },
    { name: "settle_ai_budget", p_id: BUDGET_ID, p_actual: 98 },
  ]);

  // אדמין: בלי שמירה ובלי סגירה במסד
  setEnv({ ADMIN_USER_IDS: ` ${USER.toUpperCase()} , not-a-uuid` });
  reply = answer("ת", "stop", { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, PRICED_MODEL);
  ({ db, log } = fakeDb({ allowed: false }));
  const admin = await run({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX });
  assert.equal(admin.status, 200, "אדמין לא מסורב גם כשהתקציב נוצל");
  assert.deepEqual(log.rpc.filter((n) => n.includes("budget")), []);
});

test("שורת שימוש בטוקנים בלוג, מתוך חתיכת ה-usage של הזרם, עם הנתיב — גם כשהתשובה ריקה", async () => {
  const lines: string[] = [];
  const saved = console.info;
  console.info = (...args: unknown[]) => { if (args[0] === "[ai-usage]") lines.push(String(args[1])); };
  try {
    setEnv({});
    reply = answer("תשובה", "stop", { input_tokens: 10, output_tokens: 5, total_tokens: 15, output_tokens_details: { reasoning_tokens: 3 }, input_tokens_details: { cached_tokens: 8, cache_write_tokens: 2 } });
    await run({ route: "POST /api/workspace/[id]", db: fakeDb().db, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX });
    // תשובה ריקה (החשיבה ניצלה את התקרה): גם עליה משלמים, ולכן גם היא נרשמת
    reply = answer("", "length");
    await captureErrors(() => run({ route: "POST /api/conversations/[id]", db: fakeDb().db, conversationId: "c1", prompt: "שאלה", system: "ס", context: CTX }));
  } finally {
    console.info = saved;
  }
  assert.deepEqual(lines.map((l) => JSON.parse(l)), [
    { route: "POST /api/workspace/[id]", model: MODEL, prompt_tokens: 10, completion_tokens: 5, reasoning_tokens: 3, cached_tokens: 8, cache_write_tokens: 2, finish_reason: "stop" },
    { route: "POST /api/conversations/[id]", model: MODEL, prompt_tokens: 10, completion_tokens: 5, reasoning_tokens: null, cached_tokens: null, cache_write_tokens: null, finish_reason: "length" },
  ]);
  assert.ok(lines.every((l) => !l.includes("שאלה") && !l.includes("תשובה")), "בלי תוכן ההודעות");
});

// ---------- שלב 6: לולאת הכלים ----------

/** סבב שבו המודל קורא לכלי — ואולי כותב קודם טקסט — ובסוף response.completed שה-output שלו כולל את הקריאה */
function toolRound(name: string, args: Record<string, unknown>, text = "", model = MODEL): OpenAiReply {
  const call = { type: "function_call", id: "fc_1", call_id: "call_1", name, arguments: JSON.stringify(args), status: "completed" };
  const output = [...(text ? [{ type: "message", id: "msg_0", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] }] : []), call];
  return {
    kind: "sse",
    events: [
      { type: "response.created", response: { id: "resp_tool", object: "response", status: "in_progress", model } },
      ...(text ? [delta(text)] : []),
      { type: "response.output_item.done", output_index: output.length - 1, item: call },
      { type: "response.completed", response: { ...finalResponse("completed", "", { input_tokens: 4, output_tokens: 2, total_tokens: 6 }, model), output } },
    ],
  };
}
const TOOLS = { userId: "u1", projectId: null, scope: "home" as const, briefVersion: null };

test("כלים: טקסט בסבב הראשון, קריאה לכלי, ותשובה בסבב השני — אותו מפריד בזרם ובשמירה", async () => {
  setEnv({});
  replyQueue = [toolRound("use_playbook", { name: "naming" }, "בודק שיטה."), answer("הנה שלושה שמות")];
  const { db, log } = fakeDb();
  const { events } = await run({ route: "test", db, conversationId: "c1", prompt: "שם לבית קפה", system: "ס", context: CTX, tools: TOOLS });
  assert.equal(requests.length, 2, "שתי קריאות למודל באותו תור");
  assert.ok(Array.isArray(requests[0].tools) && !("tool_choice" in requests[0]), "הכלים נשלחים, בלי tool_choice בסבב הראשון");
  assert.equal(deltas(events), "בודק שיטה.\n\nהנה שלושה שמות", "בין הסבבים — שורה ריקה, בזרם");
  const saved = (log.inserts.at(-1) as { content: string }[])[1];
  assert.equal(saved.content, "בודק שיטה.\n\nהנה שלושה שמות", "ומה שנשמר הוא בדיוק מה שהוצג");
  const replay = (requests[1].input as Record<string, unknown>[]).slice(-3);
  assert.deepEqual(replay[0], { role: "assistant", content: "בודק שיטה." }, "הטקסט של הסבב הראשון חוזר למודל");
  assert.deepEqual(replay[1], { type: "function_call", call_id: "call_1", name: "use_playbook", arguments: JSON.stringify({ name: "naming" }) }, "הקריאה חוזרת בלי id ובלי status");
  assert.equal(replay[2].type, "function_call_output");
  assert.ok(!events.some((e) => e.type === "proposal"), "use_playbook אוטומטי — בלי כרטיס");
});

test("כלים: תור בלי tools — הבקשה בלי tools, וקריאה לכלי לא מבוצעת", async () => {
  setEnv({});
  reply = answer("שלום");
  const { db } = fakeDb();
  await run({ route: "test", db, conversationId: "c1", prompt: "היי", system: "ס", context: CTX });
  assert.ok(!("tools" in requests[0]) && !("tool_choice" in requests[0]));
});

test("כלים: ההצעה נוצרה, אבל הסבב השני נקטע — שגיאה, שום דבר לא נשמר, וההצעה לא מקושרת להודעה", async () => {
  setEnv({});
  replyQueue = [toolRound("save_document", { title: "מסמך", content: "תוכן" }), { ...answer("לא יגיע"), cutAfter: 2 } as OpenAiReply];
  const { db, log } = fakeDb();
  const { value, errors } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שמור", system: "ס", context: CTX, tools: TOOLS }));
  const proposal = value.events.find((e) => e.type === "proposal");
  assert.ok(proposal, "הכרטיס נשלח בזמן התור");
  assert.deepEqual(value.events.at(-1), { type: "error", code: "model_failed", retryable: true });
  assert.ok(!log.inserts.some((i) => Array.isArray(i)), "השאלה והתשובה לא נשמרו");
  assert.ok(!log.rpc.includes("attach_action_proposals"), "ההצעה לא קושרה — היא לא תופיע בשיחה");
  assert.ok(errors.some((e) => e.includes("התור נגמר בלי סיום")), errors.join(" | "));
});

test("כלים: הקישור להודעה נכשל — ניסיון חוזר אחד בלי לשמור שוב; ואם גם הוא נכשל, completed בלי ההצעה ועם המספר שלא קושר", async () => {
  setEnv({});
  replyQueue = [toolRound("save_document", { title: "מסמך", content: "תוכן" }), answer("הצעתי לשמור")];
  let calls = 0;
  // ניסיון ראשון: חריגה; שני: 0 שורות (כשל בערך החזרה, בלי חריגה — K11)
  const { db, log } = fakeDb({ attach: () => (++calls === 1 ? { data: null, error: { message: "boom" } } : { data: 0, error: null }) });
  const { value, errors } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שמור", system: "ס", context: CTX, tools: TOOLS }));
  const done = value.events.at(-1) as Extract<ChatEvent, { type: "completed" }>;
  assert.equal(done.type, "completed", "התור עצמו הושלם — השאלה והתשובה נשמרו");
  assert.deepEqual(done.proposals, [], "הצעה שלא קושרה לא נשלחת כאילו נשמרה");
  assert.equal(done.unattachedProposals, 1);
  assert.equal(log.rpc.filter((n) => n === "attach_action_proposals").length, 2, "בדיוק ניסיון חוזר אחד");
  assert.equal(log.inserts.filter((i) => Array.isArray(i)).length, 1, "ההודעות נשמרו פעם אחת");
  assert.ok(errors.some((e) => e.includes("קושרו 0 מתוך 1")), errors.join(" | "));

  // ניסיון ראשון נכשל והשני מצליח — ההצעה נשלחת, מקושרת
  setEnv({});
  replyQueue = [toolRound("save_document", { title: "מסמך", content: "תוכן" }), answer("הצעתי לשמור")];
  calls = 0;
  const second = fakeDb({ attach: (ids) => (++calls === 1 ? { data: null, error: { message: "boom" } } : { data: ids.length, error: null }) });
  const ok2 = await captureErrors(() => run({ route: "test", db: second.db, conversationId: "c1", prompt: "שמור", system: "ס", context: CTX, tools: TOOLS }));
  const done2 = ok2.value.events.at(-1) as Extract<ChatEvent, { type: "completed" }>;
  const reply = done2.messages.find((m) => m.role === "assistant");
  assert.equal(done2.unattachedProposals, 0);
  assert.equal(done2.proposals.length, 1);
  assert.equal(done2.proposals[0].messageId, reply?.id, "ההצעה מגיעה עם המזהה של הודעת העוזר");
});

test("כלים: ה-RPC של הקישור זרק, אבל העדכון נכנס — המצב נקרא מהמסד, וההצעה מוצגת כמקושרת", async () => {
  setEnv({});
  replyQueue = [toolRound("save_document", { title: "מסמך", content: "תוכן" }), answer("הצעתי לשמור")];
  const { db, log } = fakeDb({ attach: () => ({ data: null, error: { message: "connection reset after commit" } }), linked: (ids) => ids });
  const { value } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שמור", system: "ס", context: CTX, tools: TOOLS }));
  const done = value.events.at(-1) as Extract<ChatEvent, { type: "completed" }>;
  assert.equal(done.unattachedProposals, 0, "לפי המסד ההצעה מקושרת — לא אומרים למשתמש שלא נשמרה");
  assert.equal(done.proposals.length, 1);
  assert.equal(done.proposals[0].messageId, done.messages.find((m) => m.role === "assistant")?.id);
  assert.equal(log.linkedQueries.length, 1, "קריאה אחת של המצב");
  const eq = log.linkedQueries[0].eq as [string, string][];
  assert.deepEqual(eq.map(([k]) => k).sort(), ["conversation_id", "message_id", "user_id"], "השאילתה מסוננת לפי השיחה, ההודעה והמשתמש (K12)");
});

test("כלים: שתי הצעות, ורק אחת קושרה בפועל — completed מביא אותה, ואומר שאחת לא קושרה", async () => {
  setEnv({});
  const two: OpenAiReply = (() => {
    const calls = [
      { type: "function_call", id: "fc_1", call_id: "call_1", name: "save_document", arguments: JSON.stringify({ title: "א", content: "תוכן" }), status: "completed" },
      { type: "function_call", id: "fc_2", call_id: "call_2", name: "generate_image", arguments: JSON.stringify({ description: "חתול", style: "photo", ratio: "square" }), status: "completed" },
    ];
    return { kind: "sse", events: [
      { type: "response.created", response: { id: "resp_tool", object: "response", status: "in_progress", model: MODEL } },
      { type: "response.completed", response: { ...finalResponse("completed", "", { input_tokens: 4, output_tokens: 2, total_tokens: 6 }), output: calls } },
    ] };
  })();
  replyQueue = [two, answer("הצעתי")];
  // ניסיון ראשון: שורה אחת קושרה; הניסיון החוזר מקשר רק את מה שנשאר (message_id is null) — וכאן לא מצליח: 0
  let first = "";
  let attempt = 0;
  const { db } = fakeDb({ attach: (ids) => { if (++attempt === 1) first = ids[0]; return { data: attempt === 1 ? 1 : 0, error: null }; }, linked: () => [first] });
  const { value } = await captureErrors(() => run({ route: "test", db, conversationId: "c1", prompt: "שמור וצייר", system: "ס", context: CTX, tools: TOOLS }));
  const done = value.events.at(-1) as Extract<ChatEvent, { type: "completed" }>;
  assert.deepEqual(done.proposals.map((p) => p.id), [first], "רק ההצעה שמקושרת במסד");
  assert.equal(done.unattachedProposals, 1);
});

test("כלים: הצעה בתור שהושלם — מקושרת להודעת העוזר שנשמרה", async () => {
  setEnv({});
  replyQueue = [toolRound("save_document", { title: "מסמך", content: "תוכן" }), answer("הצעתי לשמור")];
  const { db, log } = fakeDb();
  const { events } = await run({ route: "test", db, conversationId: "c1", prompt: "שמור", system: "ס", context: CTX, tools: TOOLS });
  const created = log.inserts.find((i) => (i as { table?: string }).table === "action_proposals") as { row: Record<string, unknown> } | undefined;
  assert.deepEqual(created?.row.args, { title: "מסמך", content: "תוכן" }, "נשמרים הפרמטרים כפי שהמודל שלח");
  assert.equal(created?.row.conversation_id, "c1");
  const done = events.at(-1) as Extract<ChatEvent, { type: "completed" }>;
  assert.equal(done.type, "completed");
  assert.ok(log.rpc.includes("attach_action_proposals"));
  assert.equal(done.proposals.length, 1);
  assert.equal(done.proposals[0].messageId, done.messages.find((m) => m.role === "assistant")?.id);
  assert.equal(done.unattachedProposals, 0);
});
