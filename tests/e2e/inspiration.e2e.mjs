/*
 * פיצ'ר ההשראה מקצה לקצה: שרת Next אמיתי, עם supabase-js ו-SDK של OpenAI אמיתיים, מול השרת המדומה (tests/e2e/fake-backend.mjs
 * ו-fake-inspiration.mjs). בודק את מה שהנתיבים שולחים בפועל למודל — הוראות המערכת זהות למה ש-lib בונה, והודעת הנתונים עם
 * הפרופיל, הפרויקט, "כבר הוצע", "לא בכיוון" ו"אהבתי" — ואת מה שהם מחזירים ושומרים: הודעות, רעיונות, משוב, מדף, והפרופיל
 * היצירתי עם השוואת גרסה.
 *
 * הרצה — כמו tests/e2e/ai-routes.e2e.mjs (build עם ה-URL המדומה, next start, ואז):
 *     BASE=http://127.0.0.1:3100 node tests/e2e/inspiration.e2e.mjs
 *
 * מה שלא נבדק כאן: הסמנטיקה של המסד מול Postgres (tests/db/inspiration.sql.mjs), הממשק בדפדפן (inspiration-ui.e2e.mjs), והמודל
 * האמיתי (ערכת הבדיקות, evals/fixtures/inspiration).
 */
import { BUDGET_MESSAGES } from "../../lib/ai/budget-messages.ts";
import { inspirationSystemPrompt } from "../../lib/inspiration/prompt.ts";
import { textRequest } from "../../lib/ai/model.ts";
import { INSPIRATION_ANSWER_TOKENS } from "../../lib/inspiration/prompt.ts";
import { CREATIVE_PROFILE_MAX } from "../../lib/profile/creative.ts";
import { CONVERSATION_ID, PROJECT_ID, USER_ID, startFakeBackend } from "./fake-backend.mjs";
import { BROKEN_INSPIRATION, LONG_INSPIRATION, PROJECT_CONVERSATION_ID } from "./fake-inspiration.mjs";

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const FAKE_PORT = Number(process.env.FAKE_PORT || 54399);
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

// עוגיית הסשן — כמו ב-tests/e2e/ai-routes.e2e.mjs
const b64url = (s) => Buffer.from(s).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const accessToken = [b64url(JSON.stringify({ alg: "HS256", typ: "JWT" })), b64url(JSON.stringify({ sub: USER_ID, exp: now + 3600, role: "authenticated", aud: "authenticated" })), "e2e"].join(".");
const session = { access_token: accessToken, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "e2e", user: { id: USER_ID, aud: "authenticated", role: "authenticated" } };
const cookie = "sb-127-auth-token=base64-" + b64url(JSON.stringify(session));

const json = async (res) => ({ status: res.status, data: await res.json().catch(() => ({})) });
const call = (method, path, body) => fetch(BASE + path, { method, headers: { "content-type": "application/json", cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(json);
const post = (path, body) => call("POST", path, body);

const fake = await startFakeBackend(FAKE_PORT);
const modelCalls = () => fake.log.filter((c) => c.path === "/v1/chat/completions" && String(c.body?.messages?.[0]?.content ?? "").includes("אתה שותף יצירה"));
const lastModelCall = () => modelCalls().at(-1);
const homeInspire = (body) => post(`/api/conversations/${CONVERSATION_ID}/inspire`, body);
const projectInspire = (body) => post(`/api/workspace/${PROJECT_ID}`, { action: "inspire", conversationId: PROJECT_CONVERSATION_ID, ...body });

try {
  // ---------- הפרופיל היצירתי ----------
  {
    const first = await call("GET", "/api/account/creative-profile");
    ok(first.status === 200 && first.data.text === "" && first.data.version === 0, "creative profile starts empty at version 0");
    const saved = await call("PUT", "/api/account/creative-profile", { text: "  מעצבת מוצר, אוהבת טיפוגרפיה ומוזיקה אלקטרונית  ", baseVersion: 0 });
    ok(saved.status === 200 && saved.data.version === 1 && saved.data.text === "מעצבת מוצר, אוהבת טיפוגרפיה ומוזיקה אלקטרונית", "saving trims and returns version 1");
    const back = await call("GET", "/api/account/creative-profile");
    ok(back.data.text === "מעצבת מוצר, אוהבת טיפוגרפיה ומוזיקה אלקטרונית" && back.data.version === 1, "read back: the profile and version are stored");
    const stale = await call("PUT", "/api/account/creative-profile", { text: "ישן", baseVersion: 0 });
    ok(stale.status === 409 && stale.data.version === 1 && (await call("GET", "/api/account/creative-profile")).data.text.startsWith("מעצבת"), "a stale save gets 409 and changes nothing");
    const long = await call("PUT", "/api/account/creative-profile", { text: "א".repeat(CREATIVE_PROFILE_MAX + 1), baseVersion: 1 });
    ok(long.status === 413, `a profile over ${CREATIVE_PROFILE_MAX} characters is refused (413), not truncated`);
    const atCap = await call("PUT", "/api/account/creative-profile", { text: "א".repeat(CREATIVE_PROFILE_MAX), baseVersion: 1 });
    const atCapBack = await call("GET", "/api/account/creative-profile");
    ok(atCap.status === 200 && atCapBack.data.version === 2 && [...atCapBack.data.text].length === CREATIVE_PROFILE_MAX,
      `exactly ${CREATIVE_PROFILE_MAX} characters is saved whole (read back)`);
    const restored = await call("PUT", "/api/account/creative-profile", { text: "מעצבת מוצר, אוהבת טיפוגרפיה ומוזיקה אלקטרונית", baseVersion: 2 });
    ok(restored.status === 200 && restored.data.version === 3, "the short profile is saved back for the rest of the run");
    const bad = await call("PUT", "/api/account/creative-profile", { text: 5, baseVersion: 1 });
    const badVersion = await call("PUT", "/api/account/creative-profile", { text: "x", baseVersion: "1" });
    ok(bad.status === 400 && badVersion.status === 400, "a non-string text or a non-integer version is refused (400)");
  }

  // ---------- תור השראה במסך הבית ----------
  let firstIdeas;
  {
    const before = fake.budget.reserved.length;
    const r = await homeInspire({ moment: "" });
    ok(r.status === 200 && r.data.messages?.length === 2 && r.data.ideas?.length === 3, `home: 200 with two messages and three ideas (${r.status})`);
    firstIdeas = r.data.ideas;
    ok(r.data.messages[0].role === "user" && r.data.messages[0].content === "✨ תן לי השראה" && r.data.messages[1].role === "assistant", "the saved question is the button, the answer is the assistant's");
    ok(r.data.ideas.every((i, n) => i.position === n + 1 && i.messageId === r.data.messages[1].id && i.adds === null && i.saved === false && !("user_id" in i)), "ideas are attached to the answer, without project fields, as a DTO");
    const req = lastModelCall().body;
    const expected = { ...textRequest(INSPIRATION_ANSWER_TOKENS), response_format: { type: "json_object" } };
    ok(Object.entries(expected).every(([k, v]) => JSON.stringify(req[k]) === JSON.stringify(v)), "the request goes through textRequest, in JSON mode");
    ok(req.messages.length === 3 && req.messages[0].role === "system" && req.messages[0].content === inspirationSystemPrompt("home").text, "the system prompt is exactly what lib builds for home");
    const ctx = req.messages[1].content;
    ok(ctx.includes('<פרופיל_יצירתי>\n"מעצבת מוצר, אוהבת טיפוגרפיה ומוזיקה אלקטרונית"\n</פרופיל_יצירתי>'), "the creative profile is sent in its tag");
    ok(ctx.includes("<הקשר_פרויקט>\nאין — המשתמש נמצא במסך הבית") && ctx.includes("<כבר_הוצע_למשתמש>\nאין\n") && ctx.includes('"grammatical_gender":"feminine"'), "home: no project, nothing suggested yet, the address form is sent");
    ok(/<כיוון_מוצע>\n\{"medium":".+","constraint":".+"\}/.test(ctx), "a random direction is sent");
    ok(req.messages[2].content === "✨ תן לי השראה", "the last message is what the user 'said'");
    // הסגירה לפי העלות בפועל נבדקת ב-callJsonModel עצמו; כאן המודל המדומה מחזיר שם בלי מחיר, ולכן ההזמנה נשארת בהערכה (נכשל סגור)
    ok(fake.budget.reserved.length === before + 1 && fake.budget.reserved.at(-1).kind === "inspiration" && fake.budget.reserved.at(-1).estimate > 0, "the daily budget is reserved as 'inspiration' before the call");
  }
  {
    const r = await homeInspire({ moment: "משהו עם מוזיקה" });
    const ctx = lastModelCall().body.messages[1].content;
    const suggested = JSON.parse(/<כבר_הוצע_למשתמש>\n(.+)\n<\/כבר_הוצע_למשתמש>/.exec(ctx)?.[1] ?? "[]");
    ok(r.status === 200 && suggested.length === 3 && suggested[0].title === firstIdeas[2].title && suggested[2].title === firstIdeas[0].title && suggested[0].tags.domain === firstIdeas[2].tags.domain,
      "the next click sends what was already suggested, newest first, with tags");
    ok(ctx.includes('<הרגע>\n"משהו עם מוזיקה"\n</הרגע>') && r.data.messages[0].content === "✨ תן לי השראה: משהו עם מוזיקה", "the text in the box is sent as the moment and saved with the button");
    const third = await homeInspire({});
    const sug3 = JSON.parse(/<כבר_הוצע_למשתמש>\n(.+)\n<\/כבר_הוצע_למשתמש>/.exec(lastModelCall().body.messages[1].content)?.[1] ?? "[]");
    // הסדר בין לחיצות: קודם שלושת הרעיונות של הלחיצה השנייה (מהאחרון), ורק אחריהם שניים מהראשונה — והראשון של הלחיצה הראשונה כבר בחוץ
    const expectedTitles = [r.data.ideas[2], r.data.ideas[1], r.data.ideas[0], firstIdeas[2], firstIdeas[1]].map((i) => i.title);
    ok(third.status === 200 && sug3.length === 5 && JSON.stringify(sug3.map((x) => x.title)) === JSON.stringify(expectedTitles),
      `only the last 5 suggestions are sent, newest click first (${sug3.map((x) => x.title).join(", ")})`);
  }

  // ---------- טעינת שיחה ----------
  {
    const r = await call("GET", `/api/conversations/${CONVERSATION_ID}`);
    const assistantIds = new Set((r.data.messages ?? []).filter((m) => m.role === "assistant").map((m) => m.id));
    ok(r.status === 200 && Array.isArray(r.data.ideas) && r.data.ideas.length === 9 && r.data.ideas.every((i) => assistantIds.has(i.messageId)), "loading the conversation returns the ideas of its messages");
  }

  // ---------- משוב ומדף ----------
  {
    const target = firstIdeas[1];
    const less = await call("PATCH", `/api/ideas/${target.id}`, { feedback: "less" });
    ok(less.status === 200 && less.data.idea?.feedback === "less" && less.data.idea.id === target.id, "'not in this direction' is saved");
    await homeInspire({});
    const ctx = lastModelCall().body.messages[1].content;
    ok(ctx.includes(`<לא_בכיוון>\n[{"title":"${target.title}"`), "the next click sends it as not interested");
    const saved = await call("PATCH", `/api/ideas/${target.id}`, { saved: true });
    const shelf = await call("GET", "/api/ideas");
    ok(saved.status === 200 && saved.data.idea.saved === true && shelf.data.ideas?.length === 1 && shelf.data.ideas[0].id === target.id && shelf.data.ideas[0].project === null, "saving puts it on the shelf (a home idea has no project)");
    const unsaved = await call("PATCH", `/api/ideas/${target.id}`, { saved: false });
    ok(unsaved.data.idea?.saved === false && (await call("GET", "/api/ideas")).data.ideas.length === 0, "removing takes it off the shelf");
    const badFeedback = await call("PATCH", `/api/ideas/${target.id}`, { feedback: "love" });
    const empty = await call("PATCH", `/api/ideas/${target.id}`, {});
    const missing = await call("PATCH", "/api/ideas/abababab-abab-4bab-8bab-abababababab", { saved: true });
    const notUuid = await call("PATCH", "/api/ideas/not-a-uuid", { saved: true });
    ok(badFeedback.status === 400 && empty.status === 400 && missing.status === 404 && notUuid.status === 404, "invalid feedback / empty patch → 400; unknown or malformed id → 404");
  }

  // ---------- עוד מהכיוון הזה ----------
  {
    const liked = firstIdeas[0];
    const r = await homeInspire({ moreLike: liked.id });
    const req = lastModelCall().body;
    ok(r.status === 200 && r.data.messages[0].content === `✨ עוד מהכיוון של „${liked.title}”`, "'more like this' saves its own question");
    ok(req.messages[1].content.includes(`<אהבתי>\n{"title":"${liked.title}","tags":{"domain":"${liked.tags.domain}"`), "the liked idea is sent in its tag");
    const reloaded = (await call("GET", `/api/conversations/${CONVERSATION_ID}`)).data.ideas.find((i) => i.id === liked.id);
    ok(reloaded?.feedback === "more", "the liked idea is marked 'more'");
    const badMore = await homeInspire({ moreLike: "nope" });
    const unknownMore = await homeInspire({ moreLike: "abababab-abab-4bab-8bab-abababababab" });
    ok(badMore.status === 400 && unknownMore.status === 404, "a malformed moreLike → 400; an unknown one → 404");
  }

  // ---------- פרויקט ----------
  {
    const r = await projectInspire({ moment: "" });
    const req = lastModelCall().body;
    ok(r.status === 200 && r.data.ideas?.length === 3 && r.data.ideas.every((i) => i.adds && i.requires), "project: three ideas with adds/requires");
    ok(req.messages[0].content === inspirationSystemPrompt("project").text, "the system prompt is exactly what lib builds for a project");
    const project = JSON.parse(/<הקשר_פרויקט>\n(.+)\n<\/הקשר_פרויקט>/.exec(req.messages[1].content)?.[1] ?? "{}");
    ok(project.title === "פרויקט" && project.brief?.goal === "להשיק בית קפה" && project.recent_items?.some((i) => i.type === "document" && i.title === "תוכנית עסקית"),
      `the project, its brief and its recent items are sent (${JSON.stringify(project.recent_items)})`);
    ok(req.messages[1].content.includes("<כבר_הוצע_למשתמש>\nאין\n"), "home ideas are not 'already suggested' in the project — each place has its own memory");
    const homeIdeaInProject = await projectInspire({ moreLike: firstIdeas[0].id });
    ok(homeIdeaInProject.status === 404, "'more like' a home idea inside the project → 404");
    const saved = await call("PATCH", `/api/ideas/${r.data.ideas[0].id}`, { saved: true });
    const shelf = await call("GET", "/api/ideas");
    ok(saved.status === 200 && shelf.data.ideas.find((i) => i.id === r.data.ideas[0].id)?.project?.title === "פרויקט", "a project idea on the shelf carries the project's title");
  }

  // ---------- כשלים ----------
  {
    const savedBefore = fake.messages.length;
    const reservedBefore = fake.budget.reserved.length;
    const broken = await homeInspire({ moment: BROKEN_INSPIRATION });
    const long = await homeInspire({ moment: LONG_INSPIRATION });
    ok(broken.status === 502 && long.status === 502 && fake.messages.length === savedBefore, "an invalid model reply (2 ideas, a title over the cap) → 502, nothing saved");
    ok(fake.budget.reserved.length === reservedBefore + 2, "a failed reply still went through the daily budget (the call happened and is counted)");
    const calls = modelCalls().length;
    fake.state.budgetRefusal = "user";
    const refused = await homeInspire({});
    fake.state.budgetRefusal = null;
    ok(refused.status === 429 && refused.data.error === BUDGET_MESSAGES.user && modelCalls().length === calls, "budget refused → 429 with the budget message, no model call");
    const badMoment = await homeInspire({ moment: 5 });
    const longMoment = await homeInspire({ moment: "א".repeat(12_001) });
    ok(badMoment.status === 400 && longMoment.status === 413 && modelCalls().length === calls, "a non-string moment → 400; over the chat cap → 413; no model call");
    const anon = await fetch(`${BASE}/api/conversations/${CONVERSATION_ID}/inspire`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then(json);
    const notUuid = await post("/api/conversations/not-a-uuid/inspire", {});
    ok(anon.status === 401 && notUuid.status === 404, "no session → 401; malformed conversation id → 404");
  }
} finally {
  await fake.close();
}
