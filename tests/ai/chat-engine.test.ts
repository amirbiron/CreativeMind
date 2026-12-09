/*
 * בדיקות למנוע השיחה (lib/ai/chat.ts) — הקוד האמיתי, מול שרת HTTP מקומי שמחקה את OpenAI. הבדיקה קוראת את גוף
 * הבקשה שהגיע לשרת בפועל (מה המודל מקבל), ולא את מה שהקוד "התכוון" לשלוח.
 *     npm test        (או: node --test "tests/ai/*.test.ts")
 *
 * ה-SDK של openai קורא את כתובת השרת מ-OPENAI_BASE_URL (node_modules/openai/index.js, הבנאי של OpenAI).
 * המסד כאן הוא דמה שרושמת את השאילתות ומחזירה שורות; סדר ההודעות ו-RLS נבדקים על Postgres אמיתי
 * ב-tests/db/conversations.sql.mjs. מה שלא נבדק כאן: supabase-js ו-PostgREST עצמם, והמודל האמיתי.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { runChatTurn } from "../../lib/ai/chat.ts";

type Row = { role: "user" | "assistant"; content: string };
type OpenAiReply = { status: number; body: unknown };

let server: Server;
let requests: Record<string, unknown>[] = [];
let reply: OpenAiReply;

function answer(content: string, finish_reason = "stop"): OpenAiReply {
  return {
    status: 200,
    body: {
      id: "chatcmpl-test", object: "chat.completion", created: 0, model: "gpt-6.2-sol-2026-11-01",
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    },
  };
}

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      requests.push({ path: req.url, ...JSON.parse(raw || "{}") });
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
after(() => { server.close(); });

/** דמה של לקוח Supabase: שרשרת שאילתות שרושמת מה התבקש, ומחזירה היסטוריה מהחדשה לישנה לפי limit */
function fakeDb(opts: { history?: Row[]; allowed?: boolean } = {}) {
  const newestFirst = [...(opts.history ?? [])].reverse();
  const log = { historyQuery: null as null | Record<string, unknown>, inserts: [] as unknown[], updates: [] as unknown[], rpc: [] as string[] };
  let seq = 100;
  const db = {
    rpc(name: string) { log.rpc.push(name); return Promise.resolve({ data: opts.allowed ?? true, error: null }); },
    from(table: string) {
      const q: Record<string, unknown> = { table, eq: [] as unknown[] };
      const chain = {
        select(cols: string) { q.select = cols; return chain; },
        eq(col: string, val: unknown) { (q.eq as unknown[]).push([col, val]); return chain; },
        in(col: string, vals: unknown[]) { q.in = [col, vals]; return chain; },
        order(col: string, o: { ascending: boolean }) { q.order = [col, o.ascending]; return chain; },
        limit(n: number) { q.limit = n; return chain; },
        insert(rows: Record<string, unknown>[]) { q.insert = rows; return chain; },
        update(values: unknown) { q.update = values; return chain; },
        then(resolve: (v: unknown) => void) {
          if (q.insert) {
            log.inserts.push(q.insert);
            // מוחזרות בסדר הפוך בכוונה: המנוע צריך למיין לפי seq ולא לסמוך על סדר התשובה
            const saved = (q.insert as Record<string, unknown>[]).map((r) => ({ id: `m${++seq}`, role: r.role, content: r.content, created_at: "2026-12-08T00:00:00Z", seq }));
            return resolve({ data: saved.reverse(), error: null });
          }
          if (q.update) { log.updates.push({ table, values: q.update, eq: q.eq }); return resolve({ data: null, error: null }); }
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
  for (const k of ["OPENAI_API_KEY", "OPENAI_TEXT_MODEL", "AI_CHAT_HISTORY_MESSAGES", "AI_CHAT_HISTORY_MAX_CHARS"]) delete process.env[k];
  Object.assign(process.env, { OPENAI_API_KEY: "test-key", OPENAI_TEXT_MODEL: "gpt-6.2-sol", ...env });
  requests = [];
}

const pairs = (n: number): Row[] => Array.from({ length: n }, (_, i) => [
  { role: "user" as const, content: `שאלה ${i + 1}` }, { role: "assistant" as const, content: `תשובה ${i + 1}` },
]).flat();

test("תור ראשון: מה נשלח למודל, מה נשמר, ושם השיחה", async () => {
  setEnv({});
  reply = answer("שלום! איך אפשר לעזור?");
  const { db, log } = fakeDb();
  const res = await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "  כתוב לי\nשיר קצר  ", system: "הוראות" });
  assert.equal(res.status, 200);

  assert.equal(requests.length, 1);
  const sent = requests[0];
  assert.equal(sent.path, "/v1/chat/completions");
  assert.equal(sent.model, "gpt-6.2-sol");
  assert.equal(sent.max_completion_tokens, 2000 + 25000, "2000 לתשובה ועוד 25,000 לחשיבה");
  assert.equal(sent.reasoning_effort, "medium");
  assert.equal("max_tokens" in sent, false, "max_tokens (deprecated) לא נשלח");
  // gpt-6.2-sol לא מקבל פרמטרי דגימה (מדריך המעבר של OpenAI) — אף אחד מהם לא יוצא מהמנוע
  for (const p of ["temperature", "top_p", "logprobs", "top_logprobs"]) assert.equal(p in sent, false, `${p} לא נשלח`);
  assert.deepEqual(sent.messages, [{ role: "system", content: "הוראות" }, { role: "user", content: "כתוב לי\nשיר קצר" }]);

  assert.deepEqual(log.rpc, ["reserve_global_ai"]);
  assert.deepEqual(log.historyQuery?.order, ["seq", false], "ההיסטוריה ממוינת לפי seq, מהחדשה");
  assert.deepEqual(log.inserts, [[
    { conversation_id: "c1", role: "user", content: "כתוב לי\nשיר קצר" },
    { conversation_id: "c1", role: "assistant", content: "שלום! איך אפשר לעזור?", model: "gpt-6.2-sol-2026-11-01" },
  ]]);
  assert.deepEqual(log.updates, [{ table: "conversations", values: { title: "כתוב לי שיר קצר" }, eq: [["id", "c1"]] }]);

  const body = res.body as { messages: Record<string, unknown>[] };
  assert.deepEqual(body.messages.map((m) => m.role), ["user", "assistant"], "השאלה לפני התשובה, גם כשהמסד החזיר אותן הפוך");
  assert.equal("seq" in body.messages[0], false);
});

test("זיכרון: 50 כברירת מחדל, משתנה הסביבה קובע, ההיסטוריה נשלחת מהישנה לחדשה", async () => {
  setEnv({});
  reply = answer("ת");
  let { db, log } = fakeDb({ history: pairs(40) });
  await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "עוד", system: "ס" });
  assert.equal(log.historyQuery?.limit, 50);
  let msgs = requests[0].messages as Row[];
  assert.equal(msgs.length, 1 + 50 + 1);
  assert.equal(msgs[1].content, "שאלה 16", "80 הודעות בשיחה, ונשלחות 50 האחרונות: מההודעה ה-31 (שאלה 16)");
  assert.equal(msgs[50].content, "תשובה 40");
  assert.deepEqual(log.updates, [], "לא התור הראשון — שם השיחה לא משתנה");

  setEnv({ AI_CHAT_HISTORY_MESSAGES: "4" });
  ({ db, log } = fakeDb({ history: pairs(5) }));
  await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "עוד", system: "ס" });
  assert.equal(log.historyQuery?.limit, 4);
  msgs = requests[0].messages as Row[];
  assert.deepEqual(msgs.map((m) => m.content), ["ס", "שאלה 4", "תשובה 4", "שאלה 5", "תשובה 5", "עוד"]);
});

test("זיכרון כבוי (0): אין היסטוריה, ובכל זאת יודעים שזה לא התור הראשון", async () => {
  setEnv({ AI_CHAT_HISTORY_MESSAGES: "0" });
  reply = answer("ת");
  const { db, log } = fakeDb({ history: pairs(2) });
  await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "עוד", system: "ס" });
  assert.equal(log.historyQuery?.limit, 1);
  assert.deepEqual((requests[0].messages as Row[]).map((m) => m.content), ["ס", "עוד"]);
  assert.deepEqual(log.updates, [], "שם השיחה לא נדרס בכל הודעה");
});

test("תקרת תווים: ההיסטוריה נחתכת מהישנה", async () => {
  setEnv({ AI_CHAT_HISTORY_MAX_CHARS: "15" });
  reply = answer("ת");
  const { db } = fakeDb({ history: pairs(3) }); // כל הודעה 6–7 תווים
  await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "עוד", system: "ס" });
  assert.deepEqual((requests[0].messages as Row[]).map((m) => m.content), ["ס", "שאלה 3", "תשובה 3", "עוד"]);
});

test("תשובה ריקה כי נגמרה תקרת האורך: הסבר, בלי שמירה", async () => {
  setEnv({});
  reply = answer("", "length");
  const errors: unknown[] = [];
  const orig = console.error; console.error = (...a: unknown[]) => { errors.push(a); };
  try {
    const { db, log } = fakeDb();
    const res = await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס" });
    assert.equal(res.status, 502);
    assert.match(String(res.body.error), /מגבלת האורך/);
    assert.deepEqual(log.inserts, []);
    assert.equal(errors.length, 1);
    assert.match(String((errors[0] as unknown[]).join(" ")), /finish_reason=length/);
  } finally { console.error = orig; }
});

test("שגיאה מ-OpenAI: 502 עם הודעה ברורה, נרשם בלוג, בלי שמירה", async () => {
  setEnv({});
  reply = { status: 400, body: { error: { message: "Unsupported parameter", type: "invalid_request_error", code: "unsupported_parameter" } } };
  const errors: unknown[] = [];
  const orig = console.error; console.error = (...a: unknown[]) => { errors.push(a); };
  try {
    const { db, log } = fakeDb();
    const res = await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס" });
    assert.equal(res.status, 502);
    assert.deepEqual(log.inserts, []);
    assert.match(String((errors[0] as unknown[]).join(" ")), /OpenAI 400 unsupported_parameter/);
  } finally { console.error = orig; }
});

test("סירובים לפני המודל: הודעה ריקה, ארוכה מדי, בלי מפתח, ומכסה שנגמרה", async () => {
  setEnv({});
  reply = answer("ת");
  let { db, log } = fakeDb();
  assert.equal((await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "   ", system: "ס" })).status, 400);
  assert.equal((await runChatTurn({ route: "test", db, conversationId: "c1", prompt: 42, system: "ס" })).status, 400);
  // 12,000 תווים מותר; 12,001 לא. אמוג'י הוא תו אחד (שתי יחידות UTF-16)
  assert.equal((await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "😀".repeat(12001), system: "ס" })).status, 413);
  assert.deepEqual(log.rpc, []);
  assert.equal(requests.length, 0);
  assert.equal((await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "😀".repeat(12000), system: "ס" })).status, 200);

  setEnv({ OPENAI_API_KEY: "" });
  ({ db, log } = fakeDb());
  assert.equal((await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס" })).status, 503);

  setEnv({});
  ({ db, log } = fakeDb({ allowed: false }));
  assert.equal((await runChatTurn({ route: "test", db, conversationId: "c1", prompt: "שאלה", system: "ס" })).status, 429);
  assert.equal(requests.length, 0);
  assert.deepEqual(log.inserts, []);
});

test("שורת שימוש בטוקנים בלוג, עם הנתיב שקרא למנוע — גם כשהתשובה ריקה", async () => {
  const lines: string[] = [];
  const saved = console.info;
  console.info = (...args: unknown[]) => { if (args[0] === "[ai-usage]") lines.push(String(args[1])); };
  try {
    setEnv({});
    reply = answer("תשובה");
    (reply.body as { usage: Record<string, unknown> }).usage.completion_tokens_details = { reasoning_tokens: 3 };
    await runChatTurn({ route: "POST /api/workspace/[id]", db: fakeDb().db, conversationId: "c1", prompt: "שאלה", system: "ס" });
    // תשובה ריקה (החשיבה ניצלה את התקרה): גם עליה משלמים, ולכן גם היא נרשמת
    reply = answer("", "length");
    const empty = await runChatTurn({ route: "POST /api/conversations/[id]", db: fakeDb().db, conversationId: "c1", prompt: "שאלה", system: "ס" });
    assert.equal(empty.status, 502);
  } finally {
    console.info = saved;
  }
  assert.deepEqual(lines.map((l) => JSON.parse(l)), [
    { route: "POST /api/workspace/[id]", model: "gpt-6.2-sol-2026-11-01", prompt_tokens: 10, completion_tokens: 5, reasoning_tokens: 3, cached_tokens: null, finish_reason: "stop" },
    { route: "POST /api/conversations/[id]", model: "gpt-6.2-sol-2026-11-01", prompt_tokens: 10, completion_tokens: 5, reasoning_tokens: null, cached_tokens: null, finish_reason: "length" },
  ]);
  assert.ok(lines.every((l) => !l.includes("שאלה") && !l.includes("תשובה")), "בלי תוכן ההודעות");
});
