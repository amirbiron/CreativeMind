/*
 * בדיקות לסקריפט scripts/check-json-object.ts — שהוא מדווח נכון, מול שרת OpenAI מדומה. הסקריפט עצמו נועד לרוץ מול
 * המודל האמיתי; כאן נבדק רק שהבקשה שהוא שולח זהה לבקשה של הנתיבים, ושכל תוצאה (קבלה, דחייה של json_object, JSON
 * קטוע, חריגה מתקרת הנקודות) מדווחת כמו שצריך ומשפיעה על קוד היציאה. מה שלא נבדק כאן: המודל האמיתי.
 *     npm test        (או: node --test "tests/ai/*.test.ts")
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { textRequest } from "../../lib/ai/model.ts";
import { PRESENTATION_ANSWER_TOKENS, presentationMessages } from "../../lib/studio/presentation-prompt.ts";
import { STORYBOARD_ANSWER_TOKENS, storyboardMessages } from "../../lib/studio/storyboard-prompt.ts";

const SCRIPT = fileURLToPath(new URL("../../scripts/check-json-object.ts", import.meta.url));

let server: Server;
let url = "";
let mode: "ok" | "reject" | "truncated" | "overcap" = "ok";
let bodies: Record<string, unknown>[] = [];

// מצגת במבנה DeckOutline v2, שש שקופיות מהדוגמה המשותפת (tests/fixtures/deck-outline.json); בשקופית 3 בלוק נקודות עם points נקודות
const outline = JSON.parse(readFileSync(fileURLToPath(new URL("../fixtures/deck-outline.json", import.meta.url)), "utf8"));
const deck = (points: number) => ({ ...outline, title: "השקה", slides: Array.from({ length: 6 }, (_, i) => ({
  ...outline.slides[1], title: `שקופית ${i + 1}`,
  ...(i === 2 ? { blocks: [{ type: "points", items: Array.from({ length: points }, (_, k) => ({ text: `נקודה ${k + 1}` })) }] } : {}),
})) });
const story = { title: "הבקבוק", characters: "דייג", scenes: Array.from({ length: 6 }, (_, i) => ({ title: `סצנה ${i}`, description: "חוף", dialogue: "שלום", visual: "דייג בשקיעה" })) };

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const body = JSON.parse(raw);
      bodies.push(body);
      const send = (status: number, b: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
      if (mode === "reject") {
        return send(400, { error: { message: "Invalid parameter: 'response_format' of type 'json_object' is not supported with this model.", type: "invalid_request_error", param: "response_format", code: "unsupported_parameter" } });
      }
      // הכרטיס של המצגות (lib/studio/presentation-prompt.ts) — לפי הכותרת שלו, בלי תלות בניסוח
      const isDeck = String(body.messages[0].content).includes("# Role: Presentation Architect");
      let content = JSON.stringify(isDeck ? deck(mode === "overcap" ? 7 : 4) : story);
      let finish = "stop";
      if (mode === "truncated") { content = content.slice(0, 120); finish = "length"; }
      send(200, {
        id: "x", object: "chat.completion", created: 0, model: `${body.model}-fake`,
        choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finish }],
        usage: { prompt_tokens: 300, completion_tokens: 2100, total_tokens: 2400, completion_tokens_details: { reasoning_tokens: 1500 } },
      });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
after(() => { server.close(); });

function runScript(env: Record<string, string | undefined>): Promise<{ code: number; out: string }> {
  bodies = [];
  // OPENAI_TEXT_MODEL עובר כמו שהוא, כדי שהבקשה הצפויה (textRequest בתהליך הבדיקה) והבקשה של הסקריפט יקראו אותו ערך
  const childEnv = { ...process.env, ...env };
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT], { env: childEnv as NodeJS.ProcessEnv }, (err, stdout, stderr) => {
      const code = err ? Number((err as { code?: number }).code ?? 1) : 0;
      resolve({ code, out: stdout + stderr });
    });
  });
}

test("תשובות תקינות: ארבע ריצות, כל אחת עוברת, קוד יציאה 0, ושורת [ai-usage] לכל ריצה", async () => {
  mode = "ok";
  const { code, out } = await runScript({ OPENAI_API_KEY: "fake", OPENAI_BASE_URL: url });
  assert.equal(code, 0, out);
  assert.match(out, /מצגת 1: ה-API קיבל=כן \| JSON\.parse=כן \| בדיקת הנתיב=כן \| מספר נכון=כן \| finish_reason=stop/);
  assert.match(out, /לוח סיפור 2: ה-API קיבל=כן \| JSON\.parse=כן \| בדיקת הנתיב=כן \| מספר נכון=כן/);
  assert.match(out, /סיכום: 4\/4 ריצות עברו הכול\./);
  assert.equal((out.match(/^\[ai-usage\] /gm) ?? []).length, 4);
  assert.match(out, /"reasoning_tokens":1500/);
});

test("הבקשה זהה לבקשה של הנתיבים: אותו textRequest, אותו response_format ואותן הודעות", async () => {
  mode = "ok";
  await runScript({ OPENAI_API_KEY: "fake", OPENAI_BASE_URL: url });
  assert.equal(bodies.length, 4);
  assert.deepEqual(bodies[0], {
    ...textRequest(PRESENTATION_ANSWER_TOKENS), response_format: { type: "json_object" },
    messages: presentationMessages({ topic: "השקה של בית קפה שכונתי בחיפה", count: 6, audience: "תושבי השכונה, גילאי 25–40", project: null }),
  });
  assert.deepEqual(bodies[1], {
    ...textRequest(STORYBOARD_ANSWER_TOKENS), response_format: { type: "json_object" },
    messages: storyboardMessages({ idea: "דייג זקן מוצא בקבוק עם מכתב מילדותו", count: 6, genre: "דרמה", project: null }),
  });
});

test("ה-API דוחה את json_object: הדחייה מודפסת עם הסטטוס, הקוד והפרמטר, וקוד היציאה 1", async () => {
  mode = "reject";
  const { code, out } = await runScript({ OPENAI_API_KEY: "fake", OPENAI_BASE_URL: url });
  assert.equal(code, 1);
  assert.match(out, /מצגת 1: ה-API קיבל=לא .* ה-API דחה את הבקשה: 400 unsupported_parameter param=response_format/);
  assert.match(out, /סיכום: 0\/4/);
});

test("JSON קטוע: לא עבר JSON.parse, עם finish_reason=length", async () => {
  mode = "truncated";
  const { code, out } = await runScript({ OPENAI_API_KEY: "fake", OPENAI_BASE_URL: url });
  assert.equal(code, 1);
  assert.match(out, /מצגת 1: ה-API קיבל=כן \| JSON\.parse=לא .* finish_reason=length/);
});

test("בלוק עם 7 נקודות: JSON תקין שלא עובר את בדיקת הנתיב, והפירוט אומר למה", async () => {
  mode = "overcap";
  const { code, out } = await runScript({ OPENAI_API_KEY: "fake", OPENAI_BASE_URL: url });
  assert.equal(code, 1);
  assert.match(out, /מצגת 1: ה-API קיבל=כן \| JSON\.parse=כן \| בדיקת הנתיב=לא \| מספר נכון=כן .* בעיות במבנה=1 \(slides\[2\]\.blocks\[0\]\.items: 7 items, expected 2–5\)/);
  assert.match(out, /סיכום: 2\/4/);
});

test("בלי OPENAI_API_KEY: לא רץ, לא פונה לרשת, וקוד היציאה 2", async () => {
  const { code, out } = await runScript({ OPENAI_API_KEY: "", OPENAI_BASE_URL: url });
  assert.equal(code, 2);
  assert.match(out, /חסר OPENAI_API_KEY — הבדיקה לא רצה/);
  assert.equal(bodies.length, 0);
});
