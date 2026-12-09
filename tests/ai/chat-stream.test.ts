/*
 * הצד של הדפדפן בזרם התשובה (lib/ai/chat-stream-client.ts, ‏sendChatTurn) — דרך fetch אמיתי מול שרת HTTP מקומי,
 * כמו שהדף קורא לו. השרת שולח את השורות בחתיכות שנחתכות באמצע שורה ובאמצע תו עברי, כדי לוודא שהפענוח לא תלוי
 * בגבולות החתיכות. והפענוח של שורה בודדת (lib/ai/chat-events.ts, ‏parseChatEvent).
 *     npm test        (או: node --test "tests/ai/*.test.ts")
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { sendChatTurn } from "../../lib/ai/chat-stream-client.ts";
import { ChatStreamError, encodeChatEvent, parseChatEvent, type ChatEvent } from "../../lib/ai/chat-events.ts";

let server: Server;
let base = "";
/** מה השרת עונה: זרם (בייטים בחתיכות) או JSON עם סטטוס */
let respond: { kind: "stream"; chunks: Buffer[] } | { kind: "json"; status: number; body: unknown };
let lastBody: unknown = null;

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", async () => {
      lastBody = JSON.parse(raw || "null");
      const r = respond;
      if (r.kind === "json") {
        res.writeHead(r.status, { "content-type": "application/json" });
        return res.end(JSON.stringify(r.body));
      }
      res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8" });
      for (const c of r.chunks) {
        res.write(c);
        await new Promise((ok) => setTimeout(ok, 5));
      }
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

/** כל האירועים כבייטים, מחולקים לחתיכות בגודל קבוע — גבולות שנופלים באמצע שורות ובאמצע תווים */
function chunked(events: ChatEvent[], size: number): Buffer[] {
  const all = Buffer.from(events.map(encodeChatEvent).join(""), "utf8");
  const out: Buffer[] = [];
  for (let i = 0; i < all.length; i += size) out.push(all.subarray(i, i + size));
  return out;
}

const saved = [
  { id: "u1", role: "user" as const, content: "שאלה", created_at: "2026-12-09T00:00:00Z" },
  { id: "a1", role: "assistant" as const, content: "שלום עולם", created_at: "2026-12-09T00:00:00Z" },
];

test("זרם מלא: thinking, הטקסט שהצטבר בכל שלב, וההודעות שנשמרו — גם כשהחתיכות נחתכות באמצע תו", async () => {
  respond = { kind: "stream", chunks: chunked([
    { type: "started", conversationId: "c1" }, { type: "status", code: "thinking" },
    { type: "text_delta", text: "שלום" }, { type: "text_delta", text: " עולם" }, { type: "completed", messages: saved, proposals: [], unattachedProposals: 0 },
  ], 7) };
  const statuses: string[] = [], texts: string[] = [];
  const result = await sendChatTurn(base + "/x", { prompt: "שאלה", profile: "deep" }, { onStatus: (c) => statuses.push(c), onDelta: (t) => texts.push(t) });
  assert.deepEqual(lastBody, { prompt: "שאלה", profile: "deep" }, "הגוף שנשלח");
  assert.deepEqual(statuses, ["thinking"]);
  assert.deepEqual(texts, ["שלום", "שלום עולם"], "כל הטקסט שהצטבר, לא רק החתיכה");
  assert.deepEqual(result, { messages: saved, proposals: [], unattachedProposals: 0 });
});

test("completed (שלב 6): ההצעות שהשרת קישר ומספר ההצעות שלא קושרו; שרת ישן בלי השדות — בלי הצעות; שדה פגום — שגיאה", () => {
  const proposal = {
    id: "p1", tool: "save_document", level: "click", label: "שמירת מסמך חדש: א", details: [{ label: "שם", value: "א" }], argsHash: "a".repeat(64),
    status: "pending", messageId: "m2", url: null, warnings: [], errorCode: null, expiresAt: "2026-12-10T00:00:00Z", planStatus: null, notes: [], nextProposalId: null,
  };
  assert.deepEqual(parseChatEvent(JSON.stringify({ type: "completed", messages: saved, proposals: [proposal], unattachedProposals: 1 })),
    { type: "completed", messages: saved, proposals: [proposal], unattachedProposals: 1 });
  assert.deepEqual(parseChatEvent(JSON.stringify({ type: "completed", messages: saved })), { type: "completed", messages: saved, proposals: [], unattachedProposals: 0 });
  assert.throws(() => parseChatEvent(JSON.stringify({ type: "completed", messages: saved, proposals: [{ id: 1 }] })), ChatStreamError);
  assert.throws(() => parseChatEvent(JSON.stringify({ type: "completed", messages: saved, unattachedProposals: -1 })), ChatStreamError);
});

test("אירוע error: נזרקת ההודעה בעברית לפי הקוד, וטקסט חלקי לא מוחזר", async () => {
  respond = { kind: "stream", chunks: chunked([{ type: "text_delta", text: "חלקי" }, { type: "error", code: "model_failed", retryable: true }], 50) };
  await assert.rejects(sendChatTurn(base + "/x", {}), /לא הצליח לענות/);
  respond = { kind: "stream", chunks: chunked([{ type: "error", code: "save_failed", retryable: true }], 50) };
  await assert.rejects(sendChatTurn(base + "/x", {}), /לא נשמרה/);
});

test("זרם שנגמר בלי completed (החיבור נקטע): שגיאה, ולא תשובה חלקית", async () => {
  respond = { kind: "stream", chunks: chunked([{ type: "text_delta", text: "חצי תשובה" }], 50) };
  await assert.rejects(sendChatTurn(base + "/x", {}), /נקטע/);
});

test("שגיאה לפני הזרם (JSON עם סטטוס): ההודעה של השרת כמו שהיא", async () => {
  respond = { kind: "json", status: 429, body: { error: "מכסת השימוש היומית נוצלה. נסו שוב מחר." } };
  await assert.rejects(sendChatTurn(base + "/x", {}), /מכסת השימוש היומית נוצלה/);
  respond = { kind: "json", status: 500, body: "not an object" };
  await assert.rejects(sendChatTurn(base + "/x", {}), /הפעולה נכשלה/);
});

test("שורה פגומה בזרם: שגיאה ברורה, לא דילוג בשקט", async () => {
  respond = { kind: "stream", chunks: [Buffer.from("{not json\n")] };
  await assert.rejects(sendChatTurn(base + "/x", {}), /פגומה/);
});

test("parseChatEvent: סוג לא מוכר וקוד status לא מוכר — מדלגים; אירוע מוכר בלי שדות — שגיאה", () => {
  assert.equal(parseChatEvent(""), null);
  // proposal הוא אירוע מוכר משלב 6: בלי השדות של ההצעה — שגיאה, ולא דילוג (כרטיס חסר הוא תקלה, לא גרסה חדשה של השרת)
  assert.throws(() => parseChatEvent(JSON.stringify({ type: "proposal", actionId: "x" })), ChatStreamError);
  assert.equal(parseChatEvent(JSON.stringify({ type: "artifact", id: "x" })), null, "סוג שהדף לא מכיר — מדלגים");
  assert.equal(parseChatEvent(JSON.stringify({ type: "status", code: "searching" })), null, "allowlist של קודי status");
  assert.deepEqual(parseChatEvent(JSON.stringify({ type: "error", code: "new_code", retryable: false })), { type: "error", code: "model_failed", retryable: false });
  assert.throws(() => parseChatEvent(JSON.stringify({ type: "text_delta" })), ChatStreamError);
  assert.throws(() => parseChatEvent(JSON.stringify({ type: "completed", messages: [{ id: 1 }] })), ChatStreamError);
  assert.throws(() => parseChatEvent("[1,2]"), ChatStreamError);
});
