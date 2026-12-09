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
 * הקשר הפרויקט: במצגות ובלוחות הסיפור הכותרת והתיאור מגיעים למודל כשדה project בהודעת המשתמש, ופרויקט של משתמש אחר,
 * מחוק או מזהה לא תקין מחזיר 404 בלי קריאה למודל ובלי מכסה. השרת המדומה מסנן את טבלת הפרויקטים לפי הפילטרים
 * שהגיעו בפועל, ולכן נתיב שלא מסנן לפי user_id נכשל כאן (ריצת בקרה: הסרת הסינון הפילה את חמש הבדיקות האלה).
 *
 * מה שלא נבדק כאן: Supabase ו-OpenAI האמיתיים (סכמה, RLS ותשובות אמיתיות של המודל).
 */
import {
  CONVERSATION_ID, DELETED_PROJECT_ID, OTHER_PROJECT_ID, PROJECT, PROJECT_ID, REJECTED_PARAMS, USER_ID, startFakeBackend,
} from "./fake-backend.mjs";
import { DEFAULT_TEXT_MODEL, REASONING_ALLOWANCE_TOKENS } from "../../lib/ai/model.ts";
import { PRESENTATION_SYSTEM } from "../../lib/studio/presentation-prompt.ts";
import { STORYBOARD_SYSTEM } from "../../lib/studio/storyboard-prompt.ts";
import { homeSystemPrompt, projectSystemPrompt } from "../../lib/ai/assistants.ts";
import { chatMessages } from "../../lib/ai/chat.ts";
import { DOCUMENT_ACTIONS, documentActionMessages } from "../../lib/documents/ai-actions.ts";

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

// לכל נתיב: הבקשה, אורך התשובה שהוא מבקש (לפני המקום לחשיבה), ומה צריך לחזור לדפדפן. ‏messages, כשיש: ההודעות
// שהנתיב צריך לשלוח, כפי שהפונקציות ב-lib בונות אותן. ה-runner של ערכת הבדיקות (scripts/eval-run.ts) בונה את הבקשות
// מאותן פונקציות, ולכן הבדיקה הזו היא מה שמבטיח שה-baseline מודד את מה שהנתיבים שולחים באמת, ולא העתק שהתיישן.
// (השיחה המדומה ריקה — fake-backend מחזיר [] להיסטוריה — ולכן בעוזרים אין היסטוריה.)
const ROUTES = [
  { label: "עורך המסמכים (תיקון)", path: "/api/documents/ai", body: { action: "fix", text: "שלום עולם", title: "מסמך", before: "לפני", after: "אחרי" }, answer: 2500, check: (d) => typeof d.suggestion === "string",
    messages: documentActionMessages({ instruction: DOCUMENT_ACTIONS.fix, text: "שלום עולם", title: "מסמך", before: "לפני", after: "אחרי" }) },
  { label: "עורך המסמכים (הרחבה)", path: "/api/documents/ai", body: { action: "expand", text: "שלום עולם" }, answer: 3500, check: (d) => typeof d.suggestion === "string",
    messages: documentActionMessages({ instruction: DOCUMENT_ACTIONS.expand, text: "שלום עולם" }) },
  { label: "מצגות", path: "/api/presentations", body: { action: "generate", topic: "ים", count: 3 }, answer: 4000, check: (d) => d.deck?.slides?.length === 3 },
  { label: "לוחות סיפור", path: "/api/storyboards", body: { action: "generate", idea: "ים", count: 3 }, answer: 5000, check: (d) => d.story?.scenes?.length === 1 },
  { label: "סוכני יצירה", path: "/api/workflows", body: { action: "step", agent: "writer", goal: "ים", previous: "" }, answer: 1800, check: (d) => typeof d.output === "string" },
  { label: "עוזר עמוד הבית", path: `/api/conversations/${CONVERSATION_ID}`, body: { prompt: "שלום", task: "writing" }, answer: 2000, saves: true, check: (d) => d.messages?.length === 2,
    messages: chatMessages(homeSystemPrompt("writing").text, [], "שלום") },
  { label: "עוזר הפרויקט", path: `/api/workspace/${PROJECT_ID}`, body: { action: "send", conversationId: CONVERSATION_ID, prompt: "שלום" }, answer: 2000, saves: true, check: (d) => d.messages?.length === 2,
    messages: chatMessages(projectSystemPrompt(PROJECT).text, [], "שלום") },
];

const post = (path, body) => fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });

// הקשר הפרויקט ביצירה של מצגת ולוח סיפור: מה הגיע למודל, ומה קורה עם פרויקט שאינו של המשתמש
const STUDIOS = [
  { label: "מצגות", path: "/api/presentations", body: { action: "generate", topic: "ים", count: 3 }, system: PRESENTATION_SYSTEM.text, save: { action: "save", deck: { title: "מצגת", slides: [{ title: "א", bullets: [], notes: "" }] } } },
  { label: "לוחות סיפור", path: "/api/storyboards", body: { action: "generate", idea: "ים", count: 3 }, system: STORYBOARD_SYSTEM.text, save: { action: "save", story: { title: "סיפור", characters: "", scenes: [{ title: "ס", description: "", dialogue: "", visual: "" }] } } },
];

async function projectContextChecks(fake) {
  for (const studio of STUDIOS) {
    const sent = async (body) => {
      const from = fake.log.length;
      const res = await post(studio.path, body);
      const calls = fake.log.slice(from);
      return { status: res.status, ai: calls.filter((c) => c.path === "/v1/chat/completions").map((c) => c.body), rpc: calls.filter((c) => c.path.startsWith("/rest/v1/rpc/")) };
    };

    const withProject = await sent({ ...studio.body, projectId: PROJECT_ID });
    const messages = withProject.ai[0]?.messages ?? [];
    const data = JSON.parse(messages[1]?.content ?? "{}");
    ok(withProject.status === 200 && withProject.ai.length === 1, `${studio.label}: יצירה עם פרויקט מחזירה 200 (${withProject.status})`);
    ok(messages[0]?.content === studio.system, `${studio.label}: הוראות המערכת לא השתנו — הפרויקט לא בתוכן`);
    ok(JSON.stringify(data.project) === JSON.stringify({ title: PROJECT.title, description: PROJECT.description }),
      `${studio.label}: הכותרת והתיאור של הפרויקט הגיעו למודל, כשדה project בהודעת המשתמש (${JSON.stringify(data.project)})`);

    // "ללא פרויקט" בבורר נשלח כמחרוזת ריקה
    const none = await sent({ ...studio.body, projectId: "" });
    ok(none.status === 200 && !("project" in JSON.parse(none.ai[0]?.messages?.[1]?.content ?? "{}")), `${studio.label}: בלי פרויקט אין שדה project`);

    for (const [what, projectId] of [["של משתמש אחר", OTHER_PROJECT_ID], ["מחוק", DELETED_PROJECT_ID], ["מזהה לא תקין", "abc"]]) {
      const r = await sent({ ...studio.body, projectId });
      ok(r.status === 404 && r.ai.length === 0 && r.rpc.length === 0, `${studio.label}: יצירה עם פרויקט ${what} — 404, בלי קריאה למודל ובלי מכסה (${r.status}, ${r.ai.length}, ${r.rpc.length})`);
      const saved = await post(studio.path, { ...studio.save, projectId });
      ok(saved.status === 404, `${studio.label}: שמירה עם פרויקט ${what} — 404 (${saved.status})`);
    }
  }
  const other = await post(`/api/workspace/${OTHER_PROJECT_ID}`, { action: "send", conversationId: CONVERSATION_ID, prompt: "שלום" });
  ok(other.status === 403, `עוזר הפרויקט: פרויקט של משתמש אחר — 403, כמו קודם (${other.status})`);
}

const fake = await startFakeBackend(FAKE_PORT);
try {
  await projectContextChecks(fake);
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
    if (route.messages) {
      ok(JSON.stringify(sent.messages) === JSON.stringify(route.messages), `${route.label}: ההודעות זהות למה שהפונקציות ב-lib בונות (מה שה-runner של ערכת הבדיקות שולח)`);
    }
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
