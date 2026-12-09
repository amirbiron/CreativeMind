/*
 * יצירת תמונה (lib/studio/image-service.ts, ‏createImageAsset): כשהספק לא מספק תמונה — כשל חיבור, סטטוס שגיאה, או תשובה בלי
 * תמונה — התוצאה היא provider_failed, ושום דבר לא נשמר (לא Storage ולא assets). מול שרת HTTP מקומי ומול פורט סגור, כדי שהכשל
 * יהיה הכשל האמיתי של fetch ב-Node, ולא דמה של חריגה. המסד הוא דמה שמחזירה true לכל מכסה ורושמת כל פנייה ל-Storage ולטבלאות.
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createImageAsset } from "../../lib/studio/image-service.ts";

function fakeDb() {
  const touched: string[] = [];
  const db = {
    rpc: () => Promise.resolve({ data: true, error: null }),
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
    return { result: await createImageAsset(db, "u1", INPUT, "test"), touched, errors };
  } finally {
    console.error = orig;
  }
}

test("כשל חיבור לספק (פורט סגור): provider_failed, בלי Storage ובלי שורה — ולא חריגה", async () => {
  const { result, touched, errors } = await create("http://127.0.0.1:1/v1");
  assert.deepEqual(result, { ok: false, code: "provider_failed" });
  assert.deepEqual(touched, []);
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
