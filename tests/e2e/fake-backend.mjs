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
export const REJECTED_PARAMS = ["temperature", "top_p", "logprobs", "top_logprobs", "max_tokens"];

const USER = { id: USER_ID, aud: "authenticated", role: "authenticated", email: "e2e@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

// טבלת הפרויקטים. השרת מסנן אותה לפי הפילטרים שהגיעו בבקשה (eq / neq של PostgREST), ולא מחזיר שורה קבועה:
// כך נתיב ששוכח לסנן לפי user_id או status היה מקבל את הפרויקט של המשתמש האחר, והבדיקה הייתה נכשלת
const PROJECTS = [
  { ...PROJECT, user_id: USER_ID, status: "active" },
  { id: OTHER_PROJECT_ID, title: "של משתמש אחר", description: "", user_id: "99999999-9999-4999-8999-999999999999", status: "active" },
  { id: DELETED_PROJECT_ID, title: "מחוק", description: "", user_id: USER_ID, status: "deleted" },
];

function queryProjects(url) {
  const columns = (url.searchParams.get("select") || "*").split(",");
  const rows = PROJECTS.filter((row) => [...url.searchParams].every(([key, value]) => {
    if (key === "select") return true;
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

// תשובת המודל: JSON תקין למצגת או ללוח סיפור (response_format json_object), וטקסט לכל השאר
function completion(body) {
  const system = body.messages?.[0]?.content || "";
  let content = "תשובה מהמודל המדומה";
  if (body.response_format?.type === "json_object" && system.includes("מצגת")) {
    const slide = (title) => ({ title, bullets: ["נקודה"], notes: "" });
    content = JSON.stringify({ title: "מצגת", slides: [slide("א"), slide("ב"), slide("ג")] });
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

export function startFakeBackend(port) {
  const log = [];
  let seq = 0;
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const url = new URL(req.url, "http://fake");
      const body = raw ? JSON.parse(raw) : null;
      log.push({ method: req.method, path: url.pathname, query: url.search, body });

      if (url.pathname === "/auth/v1/user") return send(res, 200, USER);
      if (url.pathname.startsWith("/rest/v1/rpc/")) return send(res, 200, true);
      if (url.pathname === "/v1/chat/completions") {
        const bad = REJECTED_PARAMS.filter((p) => p in body);
        if (bad.length) {
          return send(res, 400, { error: { message: `Unsupported parameter: '${bad[0]}' is not supported with this model.`, type: "invalid_request_error", param: bad[0], code: "unsupported_parameter" } });
        }
        return send(res, 200, completion(body));
      }

      // PostgREST: ‏single() מבקש אובייקט (Accept: vnd.pgrst.object), ו-maybeSingle() ושאר הבקשות מקבלים מערך
      const table = url.pathname.replace("/rest/v1/", "");
      const single = (req.headers.accept || "").includes("vnd.pgrst.object");
      if (req.method === "GET") {
        if (table === "messages") return send(res, 200, []);
        if (table === "projects") {
          const rows = queryProjects(url);
          if (single) return rows.length === 1 ? send(res, 200, rows[0]) : send(res, 406, { message: "JSON object requested, multiple (or no) rows returned" });
          return send(res, 200, rows);
        }
        const row = { id: CONVERSATION_ID };
        return send(res, 200, single ? row : [row]);
      }
      if (req.method === "POST" && table === "messages") {
        return send(res, 201, body.map((r) => ({ id: `m${++seq}`, role: r.role, content: r.content, created_at: "2026-12-08T00:00:00Z", seq })));
      }
      if (req.method === "PATCH") return send(res, 204);
      return send(res, 404, { message: `not mocked: ${req.method} ${url.pathname}` });
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ log, close: () => server.close() })));
}
