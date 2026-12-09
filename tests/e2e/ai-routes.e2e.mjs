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
  ADDRESS_FORM, BRIEF_VERSION, CONVERSATION_ID, DELETED_PROJECT_ID, DOCUMENT_ID, ENGINEER_FAILS, ENGINEERED_PROMPT, OTHER_PROJECT_ID,
  PROJECT, PROJECT_BRIEF, PROJECT_ID, REJECTED_PARAMS, STREAM_GAP_MS, USER_ID, startFakeBackend,
} from "./fake-backend.mjs";
import { briefForModel } from "../../lib/projects/brief.ts";
import { projectForModel } from "../../lib/projects/context.ts";
import { fallbackImagePrompt, imageProviderProfile } from "../../lib/studio/image.ts";
import { IMAGE_ENGINEER_ANSWER_TOKENS, IMAGE_FALLBACK_NOTE, imageEngineerMessages } from "../../lib/studio/image-prompt.ts";
import { copilotContext } from "../../lib/ai/context.ts";
import { parseChatEvent } from "../../lib/ai/chat-events.ts";
import { DEFAULT_TEXT_MODEL, REASONING_ALLOWANCE_TOKENS } from "../../lib/ai/model.ts";
import { PRESENTATION_SYSTEM } from "../../lib/studio/presentation-prompt.ts";
import { STORYBOARD_SYSTEM } from "../../lib/studio/storyboard-prompt.ts";
import { homeSystemPrompt, projectSystemPrompt } from "../../lib/ai/assistants.ts";
import { chatTurnInput } from "../../lib/ai/chat.ts";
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
// העוזרים עונים בזרם (stream: true בבקשה); ההקשר — צורת הפנייה מהפרופיל המדומה, והפרויקט עם הבריף שלו.
// בדיקת הבריף (briefAndAccountChecks) שומרת את הקהל לפני בדיקת הנתיבים, והשרת המדומה שומר אותו כמו המסד — ולכן העוזר של
// הפרויקט צריך לקבל את הבריף שנשמר, ולא את הבריף ההתחלתי
const SAVED_BRIEF = { ...PROJECT_BRIEF, audience: "תושבי השכונה" };
const projectContext = copilotContext({ addressForm: ADDRESS_FORM, project: { title: PROJECT.title, description: PROJECT.description, brief: SAVED_BRIEF } });
const completed = (d) => d.events?.at(-1)?.type === "completed" && d.events.at(-1).messages.length === 2;
const ROUTES = [
  { label: "עורך המסמכים (תיקון)", path: "/api/documents/ai", body: { action: "fix", text: "שלום עולם", title: "מסמך", before: "לפני", after: "אחרי" }, answer: 2500, check: (d) => typeof d.suggestion === "string",
    messages: documentActionMessages({ instruction: DOCUMENT_ACTIONS.fix, text: "שלום עולם", title: "מסמך", before: "לפני", after: "אחרי" }) },
  { label: "עורך המסמכים (הרחבה)", path: "/api/documents/ai", body: { action: "expand", text: "שלום עולם" }, answer: 3500, check: (d) => typeof d.suggestion === "string",
    messages: documentActionMessages({ instruction: DOCUMENT_ACTIONS.expand, text: "שלום עולם" }) },
  { label: "מצגות", path: "/api/presentations", body: { action: "generate", topic: "ים", count: 3 }, answer: 4000, check: (d) => d.deck?.slides?.length === 3 },
  { label: "לוחות סיפור", path: "/api/storyboards", body: { action: "generate", idea: "ים", count: 3 }, answer: 5000, check: (d) => d.story?.scenes?.length === 1 },
  { label: "סוכני יצירה", path: "/api/workflows", body: { action: "step", agent: "writer", goal: "ים", previous: "" }, answer: 1800, check: (d) => typeof d.output === "string" },
  { label: "עוזר עמוד הבית", path: `/api/conversations/${CONVERSATION_ID}`, body: { prompt: "שלום", task: "writing", profile: "deep" }, answer: 2000, saves: true, stream: true, check: completed,
    input: chatTurnInput(homeSystemPrompt("writing", "deep").text, copilotContext({ addressForm: ADDRESS_FORM, project: null }), [], "שלום") },
  { label: "עוזר הפרויקט", path: `/api/workspace/${PROJECT_ID}`, body: { action: "send", conversationId: CONVERSATION_ID, prompt: "שלום" }, answer: 2000, saves: true, stream: true, check: completed,
    input: chatTurnInput(projectSystemPrompt().text, projectContext, [], "שלום") },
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
    // משלב 5 גם הבריף, באותה צורה של ה-Copilot (lib/projects/context.ts, projectForModel)
    ok(JSON.stringify(data.project) === JSON.stringify(projectForModel(PROJECT, PROJECT_BRIEF)),
      `${studio.label}: הכותרת, התיאור והבריף של הפרויקט הגיעו למודל, כשדה project בהודעת המשתמש (${JSON.stringify(data.project)})`);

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

/**
 * שלב 5: ההערות של הבדיקות בזמן ריצה, מוח התמונות (כולל החזרה לתיאור כשהוא נכשל), והבריף בעורך. מה שנבדק הוא מה שהגיע
 * בפועל ל-OpenAI המדומה ולמסד המדומה, ומה שחזר לדפדפן.
 */
async function studioBrainChecks(fake) {
  const sent = async (path, body) => {
    const from = fake.log.length;
    const res = await post(path, body);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data, calls: fake.log.slice(from) };
  };

  // הערות: OpenAI המדומה מחזיר לוח סיפור עם סצנה אחת, ומצגת עם שלוש שקופיות
  const story = await sent("/api/storyboards", { action: "generate", idea: "ים", count: 3 });
  ok(story.status === 200 && JSON.stringify(story.data.warnings) === JSON.stringify(["התבקשו 3 סצנות, ולוח הסיפור כולל 1."]),
    `לוחות סיפור: מספר סצנות שונה — התוצר חוזר, ולצידו הערה (${JSON.stringify(story.data.warnings)})`);
  const deck = await sent("/api/presentations", { action: "generate", topic: "ים", count: 3 });
  ok(deck.status === 200 && Array.isArray(deck.data.warnings) && deck.data.warnings.length === 0, "מצגות: בדיוק המספר שהתבקש — בלי הערות");

  // מוח התמונות: קריאה אחת למודל הטקסט לפני המחולל, עם הפרויקט והבריף; ההנחיה שלו נשלחת למחולל ונשמרת עם התמונה
  const profile = imageProviderProfile("gpt-image-1");
  const description = "גור שועלים עם צעיף אדום על גג רעפים";
  const img = await sent("/api/images", { prompt: description, style: "illustration", ratio: "landscape", projectId: PROJECT_ID });
  const brain = img.calls.filter((c) => c.path === "/v1/chat/completions").map((c) => c.body);
  const generations = img.calls.filter((c) => c.path === "/v1/images/generations").map((c) => c.body);
  const asset = img.calls.find((c) => c.method === "POST" && c.path === "/rest/v1/assets")?.body;
  const row = Array.isArray(asset) ? asset[0] : asset;
  ok(img.status === 200 && img.data.ok === true && JSON.stringify(img.data.warnings) === "[]", `תמונות: 200 בלי הערות (${img.status})`);
  ok(brain.length === 1 && generations.length === 1 && img.calls.indexOf(img.calls.find((c) => c.path === "/v1/chat/completions")) < img.calls.indexOf(img.calls.find((c) => c.path === "/v1/images/generations")),
    "תמונות: קריאה אחת למוח, ואחריה קריאה אחת למחולל");
  // הבריף כפי שנשמר בבדיקת הבריף (SAVED_BRIEF) — השרת המדומה שומר אותו כמו המסד
  const expected = imageEngineerMessages({ description, style: "illustration", ratio: "landscape", project: projectForModel(PROJECT, SAVED_BRIEF), model: "gpt-image-1", profile });
  ok(JSON.stringify(brain[0]?.messages) === JSON.stringify(expected), "תמונות: ההודעות למוח זהות למה שה-runner של ערכת הבדיקות שולח (פרופיל הספק, התיאור, הפרויקט והבריף)");
  ok(brain[0]?.response_format?.type === "json_object" && brain[0]?.max_completion_tokens === IMAGE_ENGINEER_ANSWER_TOKENS + REASONING_ALLOWANCE_TOKENS && brain[0]?.model === EXPECTED_MODEL,
    `תמונות: המוח רץ על מודל הטקסט, ב-JSON ועם תקרת התשובה שלו (${brain[0]?.max_completion_tokens})`);
  ok(generations[0]?.prompt === ENGINEERED_PROMPT && generations[0]?.size === "1536x1024", `תמונות: המחולל מקבל את ההנחיה של המוח, בגודל שנבחר (${generations[0]?.size})`);
  ok(row?.metadata?.prompt === description && row.metadata.engineered_prompt === ENGINEERED_PROMPT && row.project_id === PROJECT_ID,
    "תמונות: התיאור המקורי נשמר כמו קודם, וההנחיה של המוח נשמרת לידו (metadata.engineered_prompt)");

  // המוח נכשל: התמונה נוצרת מהתיאור, כמו לפני שלב 5, והתשובה כוללת הערה
  const failing = `${ENGINEER_FAILS} חתול`;
  const fb = await sent("/api/images", { prompt: failing, style: "watercolor", ratio: "square" });
  const fbGen = fb.calls.find((c) => c.path === "/v1/images/generations")?.body;
  const fbAsset = fb.calls.find((c) => c.method === "POST" && c.path === "/rest/v1/assets")?.body;
  const fbRow = Array.isArray(fbAsset) ? fbAsset[0] : fbAsset;
  ok(fb.status === 200 && JSON.stringify(fb.data.warnings) === JSON.stringify([IMAGE_FALLBACK_NOTE]), `תמונות: המוח נכשל — 200 עם הערה, לא שגיאה (${fb.status})`);
  ok(fbGen?.prompt === fallbackImagePrompt(failing, "watercolor") && fbRow && !("engineered_prompt" in fbRow.metadata),
    "תמונות: המוח נכשל — המחולל מקבל את התיאור ושורת הסגנון, ואין הנחיה שמורה");

  // העורך: הבריף של הפרויקט שהמסמך שייך אליו, וההערות ליד ההצעה
  const text = "א".repeat(100);
  const doc = await sent("/api/documents/ai", { action: "summarize", text, documentId: DOCUMENT_ID });
  const docAi = doc.calls.find((c) => c.path === "/v1/chat/completions")?.body;
  ok(doc.status === 200 && JSON.stringify(docAi?.messages) === JSON.stringify(documentActionMessages({ instruction: DOCUMENT_ACTIONS.summarize, text, brief: briefForModel(SAVED_BRIEF) })),
    "עורך: מסמך ששייך לפרויקט — הבריף שלו נשלח, באותה הודעה שה-runner בונה");
  ok(doc.data.suggestion === "תשובה מהמודל המדומה" && JSON.stringify(doc.data.warnings) === "[]", "עורך: סיכום קצר מהמקור — בלי הערות");
  const other = await sent("/api/documents/ai", { action: "summarize", text, documentId: "77777777-7777-4777-8777-777777777777" });
  ok(other.status === 200 && !String(other.calls.find((c) => c.path === "/v1/chat/completions")?.body?.messages?.[1]?.content).includes("project_brief"),
    "עורך: מסמך שלא שייך למשתמש — בלי בריף, והפעולה עצמה עובדת");
  const short = await sent("/api/documents/ai", { action: "shorten", text: "שלום עולם" });
  ok(short.status === 200 && short.data.warnings?.[0]?.startsWith("הקיצור כמעט לא קיצר"), `עורך: "קיצור" שהאריך — ההצעה חוזרת עם הערה (${JSON.stringify(short.data.warnings)})`);
  const custom = await sent("/api/documents/ai", { action: "custom", instruction: "קצר", text: "שלום עולם" });
  ok(custom.status === 200 && JSON.stringify(custom.data.warnings) === "[]", "עורך: בקשה חופשית — בלי בדיקות, ולכן בלי הערות");
}

/** קורא זרם NDJSON עד הסוף: האירועים, ומתי הגיעו החתיכה הראשונה ו-completed */
async function readStream(res) {
  const events = [];
  let firstDeltaAt = 0, completedAt = 0, buffer = "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop();
    for (const line of lines) {
      const e = parseChatEvent(line);
      if (!e) continue;
      if (e.type === "text_delta" && !firstDeltaAt) firstDeltaAt = Date.now();
      if (e.type === "completed") completedAt = Date.now();
      events.push(e);
    }
    if (done) break;
  }
  return { events, firstDeltaAt, completedAt };
}

/** בריף הפרויקט וצורת הפנייה: הנתיבים מול המסד המדומה */
async function briefAndAccountChecks(fake) {
  const url = `/api/projects/${PROJECT_ID}/brief`;
  const get = await fetch(BASE + url, { headers: { cookie } });
  const g = await get.json();
  ok(get.status === 200 && JSON.stringify(g.brief) === JSON.stringify(PROJECT_BRIEF) && g.version === BRIEF_VERSION, `בריף: GET מחזיר את השדות והגרסה (${get.status})`);
  for (const [what, id] of [["של משתמש אחר", OTHER_PROJECT_ID], ["מחוק", DELETED_PROJECT_ID]]) {
    const r = await fetch(BASE + `/api/projects/${id}/brief`, { headers: { cookie } });
    ok(r.status === 404, `בריף: GET לפרויקט ${what} — 404 (${r.status})`);
  }
  const put = (body) => fetch(BASE + url, { method: "PUT", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  const brief = { ...PROJECT_BRIEF, audience: "  תושבי השכונה  " };
  const rpcCalls = () => fake.log.filter((c) => c.path === "/rest/v1/rpc/save_project_brief").length;

  let before = rpcCalls();
  const tooLong = await put({ brief: { ...brief, goal: "א".repeat(1001) }, version: BRIEF_VERSION });
  ok(tooLong.status === 400 && rpcCalls() === before, `בריף: שדה מעל 1,000 תווים — 400, בלי פנייה למסד (${tooLong.status})`);
  const badVersion = await put({ brief, version: "3" });
  ok(badVersion.status === 400, `בריף: גרסה שאינה מספר — 400 (${badVersion.status})`);

  before = rpcCalls();
  const saved = await put({ brief, version: BRIEF_VERSION });
  const s = await saved.json();
  const call = fake.log.filter((c) => c.path === "/rest/v1/rpc/save_project_brief").at(-1);
  ok(saved.status === 200 && s.version === BRIEF_VERSION + 1 && rpcCalls() === before + 1, `בריף: שמירה מהגרסה הנוכחית — 200 וגרסה חדשה (${saved.status}, ${s.version})`);
  ok(call?.body?.p_audience === "תושבי השכונה" && call.body.p_base_version === BRIEF_VERSION && call.body.p_goal === PROJECT_BRIEF.goal,
    "בריף: השדות נשלחו למסד אחרי trim, עם הגרסה שנטענה");
  const stale = await put({ brief, version: BRIEF_VERSION });
  const st = await stale.json();
  ok(stale.status === 409 && st.version === BRIEF_VERSION + 1, `בריף: שמירה מגרסה ישנה (לשונית אחרת) — 409 עם הגרסה העדכנית (${stale.status})`);
  const reread = await (await fetch(BASE + url, { headers: { cookie } })).json();
  ok(JSON.stringify(reread.brief) === JSON.stringify(SAVED_BRIEF) && reread.version === BRIEF_VERSION + 1,
    `בריף: קריאה חוזרת אחרי השמירה מחזירה את מה שנשמר ואת הגרסה החדשה (${reread.version})`);

  const account = await fetch(BASE + "/api/account", { headers: { cookie } });
  const a = await account.json();
  ok(account.status === 200 && a.addressForm === ADDRESS_FORM, `חשבון: GET מחזיר את צורת הפנייה (${a.addressForm})`);
  const patch = (body) => fetch(BASE + "/api/account", { method: "PATCH", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  const bad = await patch({ name: "א", addressForm: "other" });
  ok(bad.status === 400, `חשבון: צורת פנייה לא מוכרת — 400 (${bad.status})`);
  const from = fake.log.length;
  const good = await patch({ name: "א", addressForm: null });
  const upsert = fake.log.slice(from).find((c) => c.path === "/rest/v1/profiles" && c.method === "POST");
  ok(good.status === 200 && upsert?.body && "address_form" in (Array.isArray(upsert.body) ? upsert.body[0] : upsert.body), `חשבון: "לא נבחר" נשמר כ-null (${good.status})`);
  const from2 = fake.log.length;
  await patch({ name: "א" });
  const upsert2 = fake.log.slice(from2).find((c) => c.path === "/rest/v1/profiles" && c.method === "POST");
  const row2 = Array.isArray(upsert2?.body) ? upsert2.body[0] : upsert2?.body;
  ok(row2 && !("address_form" in row2), "חשבון: בקשה בלי addressForm לא נוגעת בשדה");
}

const fake = await startFakeBackend(FAKE_PORT);
try {
  await projectContextChecks(fake);
  await briefAndAccountChecks(fake);
  await studioBrainChecks(fake);
  for (const route of ROUTES) {
    const from = fake.log.length;
    const res = await fetch(BASE + route.path, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(route.body) });
    const data = route.stream ? await readStream(res) : await res.json().catch(() => ({}));
    const calls = fake.log.slice(from);
    // העוזרים (משלב 6) קוראים ל-Responses API; השאר — ל-chat.completions. כל נתיב לאחד מהם, פעם אחת
    const ai = calls.filter((c) => c.path === "/v1/chat/completions" || c.path === "/v1/responses");
    const sent = ai[0]?.body ?? {};
    const responses = ai[0]?.path === "/v1/responses";

    ok(res.status === 200 && route.check(data), `${route.label}: הנתיב מחזיר 200 ותשובה תקינה (${res.status})`);
    ok(ai.length === 1, `${route.label}: קריאה אחת למודל`);
    ok(responses === Boolean(route.stream), `${route.label}: ${route.stream ? "Responses API (העוזרים)" : "chat.completions"} (${ai[0]?.path})`);
    ok(sent.model === EXPECTED_MODEL, `${route.label}: model=${sent.model}`);
    if (responses) {
      ok(sent.reasoning?.effort === "medium" && sent.store === false, `${route.label}: reasoning.effort=${sent.reasoning?.effort}, store=${sent.store}`);
      ok(sent.max_output_tokens === route.answer + REASONING_ALLOWANCE_TOKENS,
        `${route.label}: max_output_tokens=${sent.max_output_tokens} (${route.answer} לתשובה + ${REASONING_ALLOWANCE_TOKENS} לחשיבה)`);
    } else {
      ok(sent.reasoning_effort === "medium", `${route.label}: reasoning_effort=${sent.reasoning_effort}`);
      ok(sent.max_completion_tokens === route.answer + REASONING_ALLOWANCE_TOKENS,
        `${route.label}: max_completion_tokens=${sent.max_completion_tokens} (${route.answer} לתשובה + ${REASONING_ALLOWANCE_TOKENS} לחשיבה)`);
    }
    if (route.messages) {
      ok(JSON.stringify(sent.messages) === JSON.stringify(route.messages), `${route.label}: ההודעות זהות למה שהפונקציות ב-lib בונות (מה שה-runner של ערכת הבדיקות שולח)`);
    }
    if (route.input) {
      ok(!("instructions" in sent) && JSON.stringify(sent.input) === JSON.stringify(route.input),
        `${route.label}: הקלט (הוראות כהודעת developer, הקשר, הודעה) זהה למה שהפונקציות ב-lib בונות (מה שה-runner של ערכת הבדיקות שולח)`);
    }
    if (route.stream) {
      ok(sent.stream === true, `${route.label}: הבקשה ל-OpenAI בזרם`);
      ok((res.headers.get("content-type") ?? "").startsWith("application/x-ndjson"), `${route.label}: הדפדפן מקבל זרם NDJSON`);
      const types = data.events?.map((e) => e.type) ?? [];
      ok(types[0] === "started" && types[1] === "status" && types.includes("text_delta") && types.at(-1) === "completed",
        `${route.label}: האירועים לפי החוזה (${types.join(",")})`);
      // הטקסט מגיע לדפדפן בחלקים, ולא בבת אחת בסוף: OpenAI המדומה מחכה STREAM_GAP_MS בין החתיכות, ואם משהו בדרך (Next,
      // דחיסה) היה צובר את הזרם, החתיכה הראשונה הייתה מגיעה יחד עם completed
      const lag = data.completedAt - data.firstDeltaAt;
      ok(lag >= STREAM_GAP_MS, `${route.label}: החתיכה הראשונה הגיעה ${lag}ms לפני completed — הזרם לא נצבר בדרך`);
      ok(data.events?.filter((e) => e.type === "text_delta").map((e) => e.text).join("") === "תשובה מהמודל המדומה", `${route.label}: הטקסט המלא הגיע`);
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
