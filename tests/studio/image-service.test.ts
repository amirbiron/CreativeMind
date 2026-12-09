/*
 * יצירת תמונה (lib/studio/image-service.ts, ‏createImageAsset): כשהספק לא מספק תמונה — כשל חיבור, סטטוס שגיאה, או תשובה בלי
 * תמונה — התוצאה היא provider_failed, ושום דבר לא נשמר (לא Storage ולא assets). מול שרת HTTP מקומי ומול פורט סגור, כדי שהכשל
 * יהיה הכשל האמיתי של fetch ב-Node, ולא דמה של חריגה. המסד הוא דמה שמאשרת כל מכסה ורושמת כל פנייה ל-Storage ולטבלאות.
 * גם התקציב (שלב 7): בכשל של הספק התקציב נסגר בעלות לא ידועה — כלומר לא נסגר, ונשארת ההערכה (lib/ai/budget.ts).
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createImageAsset } from "../../lib/studio/image-service.ts";

const BUDGET_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
function fakeDb() {
  const touched: string[] = [];
  const db = {
    rpc: (name: string) => {
      touched.push(`rpc:${name}`);
      // התקציב (supabase/schema.sql): שמירה בצד מחזירה מזהה; כל מכסה אחרת — מאשרת
      if (name === "reserve_ai_budget") return Promise.resolve({ data: { ok: true, id: BUDGET_ID }, error: null });
      return Promise.resolve({ data: true, error: null });
    },
    from: (table: string) => { touched.push(`table:${table}`); throw new Error("לא אמור להגיע לטבלאות"); },
    storage: { from: (bucket: string) => { touched.push(`storage:${bucket}`); throw new Error("לא אמור להגיע ל-Storage"); } },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { db: db as any, touched };
}

const INPUT = { description: "חתול", style: "natural", ratio: "square", project: null } as const;
const servers: ReturnType<typeof createServer>[] = [];
after(() => { for (const s of servers) s.close(); });

/** שרת שמחקה את OpenAI: מוח התמונות (chat.completions) מחזיר הנחיה תקינה, והמחולל — מה שהבדיקה קובעת */
async function provider(generations: (res: import("node:http").ServerResponse) => void): Promise<string> {
  const server = createServer((req, res) => {
    // הגוף לא נבדק כאן — רק נקרא עד הסוף, כדי שהתשובה תישלח אחרי שהבקשה הגיעה כולה
    req.resume();
    req.on("end", () => {
      if (req.url?.endsWith("/chat/completions")) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ id: "x", object: "chat.completion", created: 0, model: "m", choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify({ prompt: "A cat" }) }, finish_reason: "stop" }] }));
      }
      generations(res);
    });
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

async function create(baseURL: string) {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_BASE_URL = baseURL;
  const { db, touched } = fakeDb();
  const errors: string[] = [];
  const orig = console.error; console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ")); };
  try {
    const result = await createImageAsset(db, "u1", INPUT, "test");
    // מה שנשמר (Storage וטבלאות) בנפרד מהפניות ל-RPC של המכסות והתקציב
    return { result, touched: touched.filter((t) => !t.startsWith("rpc:")), rpc: touched.filter((t) => t.startsWith("rpc:")), errors };
  } finally {
    console.error = orig;
  }
}

test("כשל חיבור לספק (פורט סגור): provider_failed, בלי Storage ובלי שורה — ולא חריגה", async () => {
  const { result, touched, rpc, errors } = await create("http://127.0.0.1:1/v1");
  assert.deepEqual(result, { ok: false, code: "provider_failed" });
  assert.deepEqual(touched, []);
  // מכסת התמונות והתקציב נבדקו לפני הקריאות; העלות לא ידועה (המוח בלי מודל מתומחר, והמחולל לא ענה) — אין סגירה, ההערכה נשארת
  assert.deepEqual(rpc, ["rpc:reserve_image_generation", "rpc:reserve_ai_budget"]);
  assert.ok(errors.some((e) => e.includes("images/generations לא ענה — TypeError")), errors.join(" | "));
});

test("תשובה בלי תמונה, וגוף שאינו JSON: provider_failed, בלי Storage", async () => {
  for (const body of [JSON.stringify({ data: [] }), "not json"]) {
    const url = await provider((res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(body); });
    const { result, touched } = await create(url);
    assert.deepEqual(result, { ok: false, code: "provider_failed" }, body);
    assert.deepEqual(touched, [], body);
  }
});

test("סטטוס שגיאה מהספק: provider_failed (כמו קודם)", async () => {
  const url = await provider((res) => { res.writeHead(500); res.end(); });
  const { result, touched } = await create(url);
  assert.deepEqual(result, { ok: false, code: "provider_failed" });
  assert.deepEqual(touched, []);
});

test("יצירה שהצליחה: התקציב נסגר לפי העלות של המוח ועוד המחולל, מה-usage של שתי התשובות", async () => {
  // המוח: gpt-6.2-sol עם 100 טוקני קלט ו-20 פלט → 100×2 + 20×10 = 400. המחולל: 19 טוקני טקסט ו-1,132 פלט → 19×5 + 1132×30 = 34,055
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      if (req.url?.endsWith("/chat/completions")) {
        return res.end(JSON.stringify({ id: "x", object: "chat.completion", created: 0, model: "gpt-6.2-sol", usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
          choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify({ prompt: "A cat" }) }, finish_reason: "stop" }] }));
      }
      res.end(JSON.stringify({ model: "gpt-image-2.6-sunburst", data: [{ b64_json: Buffer.from("png").toString("base64") }],
        usage: { input_tokens: 19, input_tokens_details: { image_tokens: 0, text_tokens: 19 }, output_tokens: 1132, output_tokens_details: { image_tokens: 1132, text_tokens: 0 }, total_tokens: 1151 } }));
    });
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const rpc: Record<string, unknown>[] = [];
  const db = {
    rpc: (name: string, args?: Record<string, unknown>) => {
      rpc.push({ name, ...(args ?? {}) });
      if (name === "reserve_ai_budget") return Promise.resolve({ data: { ok: true, id: BUDGET_ID }, error: null });
      return Promise.resolve({ data: true, error: null });
    },
    storage: { from: () => ({ upload: () => Promise.resolve({ error: null }) }) },
    from: () => ({ insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: { id: "asset-1" }, error: null }) }) }) }),
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = await createImageAsset(db as any, "u1", INPUT, "test");
  // העלות שחוזרת (לשורת השלב בריצה) — אותה עלות שנסגרה בתקציב
  assert.deepEqual(result, { ok: true, assetId: "asset-1", warnings: [], cost: 400 + 34_055 });
  assert.deepEqual(rpc.find((r) => r.name === "settle_ai_budget"), { name: "settle_ai_budget", p_id: BUDGET_ID, p_actual: 400 + 34_055 });
});
