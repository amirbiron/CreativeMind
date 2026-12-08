/*
 * בדיקה מקצה לקצה של כל נתיבי ה-AI: שרת Next אמיתי (build ו-next start), עם supabase-js ו-SDK של OpenAI אמיתיים,
 * מול שרת מדומה של Supabase ו-OpenAI (tests/e2e/fake-backend.mjs). הבקשות נשלחות כמשתמש מחובר, עם עוגיית סשן
 * של Supabase, והבדיקה קוראת מה הגיע בפועל ל-OpenAI המדומה ומה נשמר במסד המדומה.
 *
 * למה זה חשוב: כשהמודל ב-Render הוחלף ל-gpt-6.2-sol, חמישה נתיבים שלחו פרמטרים שהמודל דוחה, וכל אחד נכשל בשקט.
 * בדיקות היחידה לא תפסו את זה, כי כל נתיב בנה את הבקשה לבד. כאן OpenAI המדומה דוחה את הפרמטרים האלה כמו המודל.
 * ריצת בקרה שבוצעה כשהבדיקה נכתבה: על הקוד שלפני התיקון היא נכשלה בחמשת הנתיבים האלה.
 *
 * הרצה (שלושה שלבים; ה-URL של Supabase נצרב בקוד בזמן ה-build, ולכן build נפרד מזה של בדיקות הדפדפן):
 *     NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_ANON_KEY=e2e npm run build
 *     OPENAI_BASE_URL=http://127.0.0.1:54399/v1 OPENAI_API_KEY=e2e npx next start -p 3100
 *     npm run test:e2e            # או BASE=http://127.0.0.1:PORT; המודל שמצופה: OPENAI_TEXT_MODEL, אם הוגדר לשרת
 *
 * מה שלא נבדק כאן: Supabase ו-OpenAI האמיתיים (סכמה, RLS ותשובות אמיתיות של המודל).
 */
import { CONVERSATION_ID, PROJECT_ID, REJECTED_PARAMS, USER_ID, startFakeBackend } from "./fake-backend.mjs";
import { DEFAULT_TEXT_MODEL, REASONING_ALLOWANCE_TOKENS } from "../../lib/ai/model.ts";

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const FAKE_PORT = Number(process.env.FAKE_PORT || 54399);
const EXPECTED_MODEL = process.env.OPENAI_TEXT_MODEL || DEFAULT_TEXT_MODEL;
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

// עוגיית הסשן שה-SDK של Supabase קורא: ‏sb-<החלק הראשון של שם השרת>-auth-token, בקידוד base64- (‏@supabase/ssr)
const b64url = (s) => Buffer.from(s).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const accessToken = [
  b64url(JSON.stringify({ alg: "HS256", typ: "JWT" })),
  b64url(JSON.stringify({ sub: USER_ID, exp: now + 3600, role: "authenticated", aud: "authenticated" })),
  "e2e",
].join(".");
const session = { access_token: accessToken, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "e2e", user: { id: USER_ID, aud: "authenticated", role: "authenticated" } };
const cookie = "sb-127-auth-token=base64-" + b64url(JSON.stringify(session));

// לכל נתיב: הבקשה, אורך התשובה שהוא מבקש (לפני המקום לחשיבה), ומה צריך לחזור לדפדפן
const ROUTES = [
  { label: "עורך המסמכים (תיקון)", path: "/api/documents/ai", body: { action: "fix", text: "שלום עולם" }, answer: 2500, check: (d) => typeof d.suggestion === "string" },
  { label: "עורך המסמכים (הרחבה)", path: "/api/documents/ai", body: { action: "expand", text: "שלום עולם" }, answer: 3500, check: (d) => typeof d.suggestion === "string" },
  { label: "מצגות", path: "/api/presentations", body: { action: "generate", topic: "ים", count: 3 }, answer: 4000, check: (d) => d.deck?.slides?.length === 3 },
  { label: "לוחות סיפור", path: "/api/storyboards", body: { action: "generate", idea: "ים", count: 3 }, answer: 5000, check: (d) => d.story?.scenes?.length === 1 },
  { label: "סוכני יצירה", path: "/api/workflows", body: { action: "step", agent: "writer", goal: "ים", previous: "" }, answer: 1800, check: (d) => typeof d.output === "string" },
  { label: "עוזר עמוד הבית", path: `/api/conversations/${CONVERSATION_ID}`, body: { prompt: "שלום", task: "writing" }, answer: 2000, saves: true, check: (d) => d.messages?.length === 2 },
  { label: "עוזר הפרויקט", path: `/api/workspace/${PROJECT_ID}`, body: { action: "send", conversationId: CONVERSATION_ID, prompt: "שלום" }, answer: 2000, saves: true, check: (d) => d.messages?.length === 2 },
];

const fake = await startFakeBackend(FAKE_PORT);
try {
  for (const route of ROUTES) {
    const from = fake.log.length;
    const res = await fetch(BASE + route.path, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(route.body) });
    const data = await res.json().catch(() => ({}));
    const calls = fake.log.slice(from);
    const ai = calls.filter((c) => c.path === "/v1/chat/completions").map((c) => c.body);
    const sent = ai[0] ?? {};

    ok(res.status === 200 && route.check(data), `${route.label}: הנתיב מחזיר 200 ותשובה תקינה (${res.status})`);
    ok(ai.length === 1, `${route.label}: קריאה אחת למודל`);
    ok(sent.model === EXPECTED_MODEL, `${route.label}: model=${sent.model}`);
    ok(sent.reasoning_effort === "medium", `${route.label}: reasoning_effort=${sent.reasoning_effort}`);
    ok(sent.max_completion_tokens === route.answer + REASONING_ALLOWANCE_TOKENS,
      `${route.label}: max_completion_tokens=${sent.max_completion_tokens} (${route.answer} לתשובה + ${REASONING_ALLOWANCE_TOKENS} לחשיבה)`);
    const rejected = REJECTED_PARAMS.filter((p) => p in sent);
    ok(rejected.length === 0, `${route.label}: לא נשלחים פרמטרים שהמודל דוחה${rejected.length ? " — נשלחו: " + rejected.join(", ") : ""}`);
    if (route.saves) {
      const insert = calls.find((c) => c.method === "POST" && c.path === "/rest/v1/messages");
      ok(insert?.body?.map((r) => r.role).join(",") === "user,assistant" && insert.body[1].model === `${EXPECTED_MODEL}-e2e`,
        `${route.label}: השאלה והתשובה נשמרות, עם המודל שענה`);
    }
  }
} finally {
  fake.close();
}
