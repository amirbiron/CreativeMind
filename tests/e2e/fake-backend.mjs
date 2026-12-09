/*
 * שרת מדומה אחד שעומד במקום Supabase (auth ו-PostgREST) ובמקום OpenAI, בשביל tests/e2e/ai-routes.e2e.mjs.
 *
 * בצד OpenAI הוא קפדן כמו gpt-6.2-sol: בקשה עם פרמטר שמדריך המעבר של OpenAI אומר להשמיט (temperature, top_p,
 * logprobs, top_logprobs), או עם max_tokens, מקבלת 400 — כדי שבדיקה מול קוד ששולח אותם תיכשל כמו בפרודקשן.
 * בצד Supabase הוא מחזיר משתמש קבוע, true לכל פונקציית מכסה, ושורות מינימליות לטבלאות שהנתיבים קוראים.
 * כל בקשה נרשמת ב-log, והבדיקה קוראת ממנו מה הנתיב שלח בפועל.
 */
import { createServer } from "node:http";

export const USER_ID = "11111111-1111-4111-8111-111111111111";
export const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
export const CONVERSATION_ID = "33333333-3333-4333-8333-333333333333";
// פרויקט של משתמש אחר, ופרויקט של המשתמש שנמחק לוגית — שניהם צריכים להיראות לנתיבים כמו פרויקט שלא קיים
export const OTHER_PROJECT_ID = "44444444-4444-4444-8444-444444444444";
export const DELETED_PROJECT_ID = "55555555-5555-4555-8555-555555555555";
export const PROJECT = { id: PROJECT_ID, title: "פרויקט", description: "תיאור" };
// הבריף של הפרויקט (שלב 4), כפי שהוא שמור בעמודות brief_* — כדי לבדוק שהוא מגיע ל-Copilot בהודעת ההקשר
export const PROJECT_BRIEF = { goal: "להשיק בית קפה", audience: "", message: "", tone: "חם", constraints: "", rejected: "שם באנגלית" };
export const BRIEF_VERSION = 3;
// צורת הפנייה בפרופיל של המשתמש המדומה
export const ADDRESS_FORM = "female";
// הפסקה בין חתיכות הזרם של OpenAI המדומה — כדי שבדיקת ה-streaming תראה אם הטקסט מגיע לדפדפן בחלקים או בבת אחת
export const STREAM_GAP_MS = 150;
// הודעה שמכילה את זה מקבלת זרם מהיר: חתיכה כל FAST_STREAM_GAP_MS, פחות מההשהיה של הרינדור בדפדפן (120ms ב-MarkdownPreview).
// כך מודל אמיתי שולח — עשרות חתיכות בשנייה — ובזרם כזה רינדור עם debounce נשאר תקוע בחתיכה הראשונה
export const FAST_STREAM = "זרם מהיר";
export const FAST_STREAM_GAP_MS = 30;
export const FAST_STREAM_PARTS = Array.from({ length: 24 }, (_, i) => `חלק${i + 1} `);
const briefColumns = (b, version) => ({
  brief_goal: b.goal, brief_audience: b.audience, brief_message: b.message, brief_tone: b.tone,
  brief_constraints: b.constraints, brief_rejected: b.rejected, brief_version: version,
});
export const REJECTED_PARAMS = ["temperature", "top_p", "logprobs", "top_logprobs", "max_tokens"];
// מסמך של המשתמש ששייך לפרויקט (שלב 5): עורך המסמכים קורא ממנו את הפרויקט, ושולח את הבריף שלו
export const DOCUMENT_ID = "66666666-6666-4666-8666-666666666666";
// ההנחיה שמוח התמונות המדומה מחזיר. תיאור שמכיל ENGINEER_FAILS — המוח מחזיר JSON בלי prompt, והנתיב חוזר לתיאור
export const ENGINEERED_PROMPT = "A fox cub in a red scarf on a tiled roof, full moon, soft illustration";
export const ENGINEER_FAILS = "תקלה-במוח";
// תמונה של פיקסל אחד (PNG), בשביל תשובת המחולל המדומה
const PIXEL_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const DOCUMENTS = [{ id: DOCUMENT_ID, user_id: USER_ID, project_id: PROJECT_ID }];

const USER = { id: USER_ID, aud: "authenticated", role: "authenticated", email: "e2e@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

// טבלת הפרויקטים. השרת מסנן אותה לפי הפילטרים שהגיעו בבקשה (eq / neq של PostgREST), ולא מחזיר שורה קבועה:
// כך נתיב ששוכח לסנן לפי user_id או status היה מקבל את הפרויקט של המשתמש האחר, והבדיקה הייתה נכשלת
const PROJECTS = [
  { ...PROJECT, user_id: USER_ID, status: "active", ...briefColumns(PROJECT_BRIEF, BRIEF_VERSION) },
  { id: OTHER_PROJECT_ID, title: "של משתמש אחר", description: "", user_id: "99999999-9999-4999-8999-999999999999", status: "active" },
  { id: DELETED_PROJECT_ID, title: "מחוק", description: "", user_id: USER_ID, status: "deleted" },
];

function queryProjects(url) {
  const columns = (url.searchParams.get("select") || "*").split(",");
  const rows = PROJECTS.filter((row) => [...url.searchParams].every(([key, value]) => {
    // select ו-order אינם פילטרים: order (רשימת הפרויקטים בעמוד הבית) לא משנה אילו שורות חוזרות
    if (key === "select" || key === "order") return true;
    const [op, ...rest] = value.split(".");
    const expected = rest.join(".");
    if (op === "eq") return String(row[key]) === expected;
    if (op === "neq") return String(row[key]) !== expected;
    throw new Error(`fake-backend: פילטר לא מוכר ${key}=${value}`);
  }));
  return rows.map((row) => (columns[0] === "*" ? row : Object.fromEntries(columns.map((c) => [c, row[c]]))));
}

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
};

// תשובת המודל: JSON תקין למצגת, למוח התמונות או ללוח סיפור (response_format json_object), וטקסט לכל השאר. הזיהוי לפי
// הכותרת של כרטיס התפקיד, שנמצא בתוך הוראות המערכת
function completion(body) {
  const system = body.messages?.[0]?.content || "";
  const user = body.messages?.[1]?.content || "";
  let content = "תשובה מהמודל המדומה";
  if (body.response_format?.type === "json_object" && system.includes("# Role: Presentation Architect")) {
    const slide = (title) => ({ title, bullets: ["נקודה"], notes: "" });
    content = JSON.stringify({ title: "מצגת", slides: [slide("א"), slide("ב"), slide("ג")] });
  } else if (body.response_format?.type === "json_object" && system.includes("# Role: Image Prompt Engineer")) {
    content = JSON.stringify(user.includes(ENGINEER_FAILS) ? { text: "בלי prompt" } : { prompt: ENGINEERED_PROMPT });
  } else if (body.response_format?.type === "json_object") {
    content = JSON.stringify({ title: "סיפור", characters: "דמות", scenes: [{ title: "סצנה", description: "תיאור", dialogue: "שלום", visual: "תמונה" }] });
  }
  return {
    id: "chatcmpl-e2e", object: "chat.completion", created: 0, model: `${body.model}-e2e`,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    // המבנה של CompletionUsage ב-openai 4.104, כולל הפירוט שמודל חשיבה מחזיר (נרשם ב-logAiUsage)
    usage: { prompt_tokens: 1, completion_tokens: 3, total_tokens: 4, completion_tokens_details: { reasoning_tokens: 2 }, prompt_tokens_details: { cached_tokens: 0 } },
  };
}

/**
 * תשובה בזרם, בפורמט ה-SSE ש-SDK של openai מפענח (node_modules/openai/streaming.js, ‏fromSSEResponse): כמה חתיכות
 * טקסט עם הפסקה ביניהן, חתיכה עם finish_reason, חתיכת usage (stream_options.include_usage), ו-"data: [DONE]".
 */
async function streamCompletion(res, body) {
  const c = completion(body);
  const lastUser = String(body.messages?.at(-1)?.content ?? "");
  const fast = lastUser.includes(FAST_STREAM);
  const text = fast ? FAST_STREAM_PARTS.join("") : c.choices[0].message.content;
  const parts = fast ? FAST_STREAM_PARTS : [text.slice(0, 5), text.slice(5, 12), text.slice(12)].filter(Boolean);
  const gap = fast ? FAST_STREAM_GAP_MS : STREAM_GAP_MS;
  const chunk = (choices, extra = {}) => ({ id: c.id, object: "chat.completion.chunk", created: 0, model: c.model, choices, ...extra });
  res.writeHead(200, { "content-type": "text/event-stream" });
  const write = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  write(chunk([{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }]));
  for (const p of parts) {
    await new Promise((r) => setTimeout(r, gap));
    write(chunk([{ index: 0, delta: { content: p }, finish_reason: null }]));
  }
  write(chunk([{ index: 0, delta: {}, finish_reason: "stop" }]));
  write(chunk([], { usage: c.usage }));
  res.write("data: [DONE]\n\n");
  res.end();
}

export function startFakeBackend(port) {
  // הגרסה הנוכחית של הבריף — save_project_brief משווה אליה, כמו הפונקציה במסד. כל שרת מתחיל מהבריף ההתחלתי
  let briefVersion = BRIEF_VERSION;
  Object.assign(PROJECTS[0], briefColumns(PROJECT_BRIEF, BRIEF_VERSION));
  const log = [];
  let seq = 0;
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const url = new URL(req.url, "http://fake");
      // גוף JSON נפרס; גוף אחר (העלאת התמונה ל-Storage, ‏image/png) נרשם רק לפי הגודל
      const json = (req.headers["content-type"] || "").includes("json");
      const body = !raw ? null : json ? JSON.parse(raw) : { bytes: raw.length };
      log.push({ method: req.method, path: url.pathname, query: url.search, body });

      if (url.pathname === "/auth/v1/user") return send(res, 200, USER);
      if (url.pathname === "/rest/v1/rpc/save_project_brief") {
        if (body.p_project_id !== PROJECT_ID) return send(res, 200, null);
        if (body.p_base_version !== briefVersion) return send(res, 200, { conflict: true, version: briefVersion });
        briefVersion += 1;
        // כמו הפונקציה במסד: השדות והגרסה נשמרים בשורה עצמה, כך ש-GET אחרי שמירה מחזיר את מה שנשמר (ולא את הבריף ההתחלתי)
        Object.assign(PROJECTS[0], briefColumns({
          goal: body.p_goal, audience: body.p_audience, message: body.p_message, tone: body.p_tone, constraints: body.p_constraints, rejected: body.p_rejected,
        }, briefVersion));
        return send(res, 200, { conflict: false, version: briefVersion });
      }
      if (url.pathname.startsWith("/rest/v1/rpc/")) return send(res, 200, true);
      if (url.pathname === "/v1/chat/completions") {
        const bad = REJECTED_PARAMS.filter((p) => p in body);
        if (bad.length) {
          return send(res, 400, { error: { message: `Unsupported parameter: '${bad[0]}' is not supported with this model.`, type: "invalid_request_error", param: bad[0], code: "unsupported_parameter" } });
        }
        if (body.stream === true) return void streamCompletion(res, body);
        return send(res, 200, completion(body));
      }
      // המחולל: התשובה של images/generations עם b64_json, כמו ש-gpt-image-1 מחזיר
      if (url.pathname === "/v1/images/generations") return send(res, 200, { created: 0, data: [{ b64_json: PIXEL_PNG }] });
      // העלאה ל-Storage (supabase-js: ‏POST /storage/v1/object/<bucket>/<path>)
      if (url.pathname.startsWith("/storage/v1/object/") && req.method === "POST") {
        return send(res, 200, { Id: "e2e", Key: url.pathname.replace("/storage/v1/object/", "") });
      }

      // PostgREST: ‏single() מבקש אובייקט (Accept: vnd.pgrst.object), ו-maybeSingle() ושאר הבקשות מקבלים מערך
      const table = url.pathname.replace("/rest/v1/", "");
      const single = (req.headers.accept || "").includes("vnd.pgrst.object");
      if (req.method === "GET") {
        if (table === "messages") return send(res, 200, []);
        if (table === "profiles") {
          const row = { display_name: "בודקת", address_form: ADDRESS_FORM };
          return send(res, 200, single ? row : [row]);
        }
        if (table === "documents") {
          // מסנן לפי הפילטרים שהגיעו (id, ‏user_id) — נתיב שלא מסנן לפי המשתמש היה מקבל מסמך של מישהו אחר
          const rows = DOCUMENTS.filter((row) => [...url.searchParams].every(([key, value]) => key === "select" || (value.startsWith("eq.") && String(row[key]) === value.slice(3))));
          const columns = (url.searchParams.get("select") || "*").split(",");
          return send(res, 200, rows.map((row) => Object.fromEntries(columns.map((c) => [c, row[c]]))));
        }
        if (table === "projects") {
          const rows = queryProjects(url);
          if (single) return rows.length === 1 ? send(res, 200, rows[0]) : send(res, 406, { message: "JSON object requested, multiple (or no) rows returned" });
          return send(res, 200, rows);
        }
        const row = { id: CONVERSATION_ID };
        return send(res, 200, single ? row : [row]);
      }
      // upsert של הפרופיל (app/api/account): ‏PostgREST מחזיר 201
      if (req.method === "POST" && table === "profiles") return send(res, 201, []);
      if (req.method === "POST" && table === "messages") {
        return send(res, 201, body.map((r) => ({ id: `m${++seq}`, role: r.role, content: r.content, created_at: "2026-12-08T00:00:00Z", seq })));
      }
      if (req.method === "POST" && table === "assets") return send(res, 201, []);
      if (req.method === "PATCH") return send(res, 204);
      return send(res, 404, { message: `not mocked: ${req.method} ${url.pathname}` });
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ log, close: () => server.close() })));
}
