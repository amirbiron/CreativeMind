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
  ADDRESS_FORM, BRIEF_VERSION, CONVERSATION_ID, DELETED_PROJECT_ID, DOCUMENT_ID, ENGINEER_FAILS, ENGINEERED_PROMPT, MODEL_ID, MODEL_IDS, OTHER_PROJECT_ID,
  PROJECT, PROJECT_BRIEF, PROJECT_ID, REJECTED_PARAMS, STREAM_GAP_MS, TOOL_ANSWER, TOOL_LOOP, TOOL_SCENARIOS, USER_ID, startFakeBackend,
} from "./fake-backend.mjs";
import { copilotTools } from "../../lib/ai/tools/definitions.ts";
// המבנה של מצגת ב-Presentation Studio V2 (DeckOutline v2, ‏lib/studio/deck-outline.ts): השדות של המצגת כולה, והנחיה חזותית לשקופית
const OUTLINE = { governing_thought: "מחשבה", arc: "narrative", live: true, assumptions: [] };
const VISUAL_BRIEF = { role: "evidence", focal: "x", show: "x", form: "x", density: "x", energy: "normal", image: "none" };
const outlineSlide = (title, extra = {}) => ({ title, blocks: [{ type: "statement", text: "משפט" }], notes: "", visual_brief: VISUAL_BRIEF, ...extra });
import { argsHash } from "../../lib/ai/tools/proposals.ts";
import { contentHash } from "../../lib/provenance/build.ts";
import { PLAYBOOKS } from "../../lib/prompts/playbooks.ts";
import { MAX_TOOL_ROUNDS } from "../../lib/ai/tool-rounds.ts";
import { BUDGET_ESTIMATES } from "../../lib/ai/budget.ts";
import { BUDGET_MESSAGES } from "../../lib/ai/budget-messages.ts";
import { briefForModel } from "../../lib/projects/brief.ts";
import { projectForModel } from "../../lib/projects/context.ts";
import { DEFAULT_IMAGE_MODEL, fallbackImagePrompt, imageProviderProfile } from "../../lib/studio/image.ts";
import { IMAGE_ENGINEER_ANSWER_TOKENS, IMAGE_FALLBACK_NOTE, imageEngineerMessages } from "../../lib/studio/image-prompt.ts";
import { copilotContext } from "../../lib/ai/context.ts";
import { ART_DIRECTOR_ANSWER_TOKENS, artDirectorMessages } from "../../lib/studio/design/art-director-prompt.ts";
import { SLIDE_DESIGNER_ANSWER_TOKENS, slideDesignerFixMessages, slideDesignerMessages } from "../../lib/studio/design/slide-designer-prompt.ts";
import { fontListForModel } from "../../lib/studio/design/fonts.ts";
import { withOutlineIds } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { newSlide } from "../../lib/studio/outline-edit.ts";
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
// משלב 6 ההקשר כולל את הכלים שמחוברים (capabilities לפי עמוד הבית או פרויקט). בשיחה בלי הצעות אין תגית recent_actions
const projectContext = copilotContext({ addressForm: ADDRESS_FORM, project: { title: PROJECT.title, description: PROJECT.description, brief: SAVED_BRIEF }, tools: "project" });
const completed = (d) => d.events?.at(-1)?.type === "completed" && d.events.at(-1).messages.length === 2;
const ROUTES = [
  { label: "עורך המסמכים (תיקון)", path: "/api/documents/ai", body: { action: "fix", text: "שלום עולם", title: "מסמך", before: "לפני", after: "אחרי" }, answer: 2500, check: (d) => typeof d.suggestion === "string",
    messages: documentActionMessages({ instruction: DOCUMENT_ACTIONS.fix, text: "שלום עולם", title: "מסמך", before: "לפני", after: "אחרי" }) },
  { label: "עורך המסמכים (הרחבה)", path: "/api/documents/ai", body: { action: "expand", text: "שלום עולם" }, answer: 3500, check: (d) => typeof d.suggestion === "string",
    messages: documentActionMessages({ instruction: DOCUMENT_ACTIONS.expand, text: "שלום עולם" }) },
  { label: "מצגות", path: "/api/presentations", body: { action: "generate", topic: "ים", count: 3 }, answer: 9000, check: (d) => d.deck?.slides?.length === 3 },
  { label: "לוחות סיפור", path: "/api/storyboards", body: { action: "generate", idea: "ים", count: 3 }, answer: 5000, check: (d) => d.story?.scenes?.length === 1 },
  { label: "עוזר עמוד הבית", path: `/api/conversations/${CONVERSATION_ID}`, body: { prompt: "שלום", task: "writing", profile: "deep" }, answer: 2000, saves: true, stream: true, check: completed,
    input: chatTurnInput(homeSystemPrompt("writing", "deep").text, copilotContext({ addressForm: ADDRESS_FORM, project: null, tools: "home" }), [], "שלום"), tools: copilotTools("home") },
  { label: "עוזר הפרויקט", path: `/api/workspace/${PROJECT_ID}`, body: { action: "send", conversationId: CONVERSATION_ID, prompt: "שלום" }, answer: 2000, saves: true, stream: true, check: completed,
    input: chatTurnInput(projectSystemPrompt().text, projectContext, [], "שלום"), tools: copilotTools("project") },
];

const post = (path, body) => fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });

// הקשר הפרויקט ביצירה של מצגת ולוח סיפור: מה הגיע למודל, ומה קורה עם פרויקט שאינו של המשתמש
const STUDIOS = [
  { label: "מצגות", path: "/api/presentations", body: { action: "generate", topic: "ים", count: 3 }, system: PRESENTATION_SYSTEM.text, save: { action: "save", deck: { title: "מצגת", ...OUTLINE, slides: [outlineSlide("א")] } } },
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
  // התקציב היומי (שלב 7): כל נתיב שומר בצד הערכה מהסוג שלו לפני הקריאה למודל
  const reservedKinds = (calls) => calls.filter((c) => c.path === "/rest/v1/rpc/reserve_ai_budget").map((c) => `${c.body.p_kind}:${c.body.p_estimate}`);
  ok(JSON.stringify(reservedKinds(story.calls)) === JSON.stringify([`storyboard:${BUDGET_ESTIMATES.storyboard}`]), `לוחות סיפור: שמירה בצד מהסוג storyboard (${reservedKinds(story.calls)})`);
  const deck = await sent("/api/presentations", { action: "generate", topic: "ים", count: 3 });
  ok(JSON.stringify(reservedKinds(deck.calls)) === JSON.stringify([`presentation:${BUDGET_ESTIMATES.presentation}`]), `מצגות: שמירה בצד מהסוג presentation (${reservedKinds(deck.calls)})`);
  // סירוב של התקציב — 429 עם ההודעה של המשתמש, ובלי קריאה למודל
  fake.state.budgetRefusal = "user";
  const refused = await sent("/api/presentations", { action: "generate", topic: "ים", count: 3 });
  fake.state.budgetRefusal = "global";
  const refusedGlobal = await sent("/api/storyboards", { action: "generate", idea: "ים", count: 3 });
  fake.state.budgetRefusal = null;
  ok(refused.status === 429 && refused.data.error === BUDGET_MESSAGES.user && !refused.calls.some((c) => c.path === "/v1/chat/completions"),
    `תקציב שנוצל: 429 עם ההודעה של המשתמש, בלי קריאה למודל (${refused.status} ${refused.data.error})`);
  ok(refusedGlobal.status === 429 && refusedGlobal.data.error === BUDGET_MESSAGES.global && !refusedGlobal.calls.some((c) => c.path === "/v1/chat/completions"),
    `תקרה כללית שנוצלה: 429 עם ההודעה הכללית (${refusedGlobal.status} ${refusedGlobal.data.error})`);
  ok(deck.status === 200 && Array.isArray(deck.data.warnings) && deck.data.warnings.length === 0, "מצגות: בדיוק המספר שהתבקש — בלי הערות");

  // מוח התמונות: קריאה אחת למודל הטקסט לפני המחולל, עם הפרויקט והבריף; ההנחיה שלו נשלחת למחולל ונשמרת עם התמונה
  // השרת רץ בלי OPENAI_IMAGE_MODEL, ולכן עם מודל ברירת המחדל — והמוח מקבל את הפרופיל שלו
  const profile = imageProviderProfile(DEFAULT_IMAGE_MODEL);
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
  const expected = imageEngineerMessages({ description, style: "illustration", ratio: "landscape", project: projectForModel(PROJECT, SAVED_BRIEF), model: DEFAULT_IMAGE_MODEL, profile });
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

/**
 * שלב 6: כלים והצעות, מקצה לקצה. OpenAI המדומה קורא לכלי כשההודעה מכילה מפתח של תרחיש (TOOL_SCENARIOS), והמסד המדומה
 * מחזיק את action_proposals עם אותם כללים של הפונקציות במסד. נבדק מה נשלח למודל בכל סבב, מה הדפדפן קיבל, מה נשמר, ומה
 * קרה באישור, בדחייה ובאישור כפול. רץ אחרי בדיקת הנתיבים: כל השיחות המדומות הן אותה שיחה, ומכאן יש בה הצעות.
 */
async function toolChecks(fake) {
  const turn = async (path, body) => {
    const from = fake.log.length;
    const res = await post(path, body);
    const data = await readStream(res);
    const calls = fake.log.slice(from);
    return { status: res.status, ...data, calls, ai: calls.filter((c) => c.path === "/v1/responses").map((c) => c.body) };
  };
  const home = (prompt) => turn(`/api/conversations/${CONVERSATION_ID}`, { prompt, task: "chat" });
  const inProject = (prompt) => turn(`/api/workspace/${PROJECT_ID}`, { action: "send", conversationId: CONVERSATION_ID, prompt });
  const decide = async (id, body, headers = { cookie }) => {
    const from = fake.log.length;
    const res = await fetch(BASE + `/api/proposals/${id}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json().catch(() => ({})), calls: fake.log.slice(from) };
  };
  const getProposal = async (id) => {
    const res = await fetch(BASE + `/api/proposals/${id}`, { headers: { cookie } });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const proposalsOf = (t) => t.events.filter((e) => e.type === "proposal").map((e) => e.proposal);
  const savedAnswer = (t) => t.calls.find((c) => c.method === "POST" && c.path === "/rest/v1/messages")?.body?.[1]?.content;
  const reply = (t) => t.events.at(-1)?.messages?.find((m) => m.role === "assistant");
  const types = (t) => t.events.map((e) => e.type);

  // ---------- save_document בעמוד הבית: הסבבים, ההצעה, הקישור להודעה ----------
  const save = await home("תכתוב לי מסמך הצעת-שמירה");
  const [p] = proposalsOf(save);
  const s = TOOL_SCENARIOS["הצעת-שמירה"];
  ok(save.status === 200 && types(save).at(-1) === "completed", `save_document: התור הושלם (${types(save).join(",")})`);
  ok(save.ai.length === 2, `save_document: שני סבבים מול המודל — קריאה לכלי, ואז תשובה (${save.ai.length})`);
  ok(p && p.tool === "save_document" && p.level === "click" && p.status === "pending" && p.label === "שמירת מסמך חדש: מסמך מהעוזר" && p.messageId === null,
    `save_document: הדפדפן קיבל אירוע proposal עם ההצעה (${JSON.stringify(p)?.slice(0, 120)})`);
  ok(types(save).indexOf("proposal") < types(save).indexOf("completed"), "save_document: ההצעה הגיעה לפני completed");
  const created = save.calls.find((c) => c.method === "POST" && c.path === "/rest/v1/action_proposals")?.body;
  ok(created && created.user_id === USER_ID && created.conversation_id === CONVERSATION_ID && created.project_id === null
    && JSON.stringify(created.args) === JSON.stringify(s.args) && created.args_hash === argsHash(s.args) && created.args_hash === p?.argsHash,
    "save_document: ההצעה נשמרה במסד עם המשתמש, השיחה, בלי פרויקט, הפרמטרים כפי שהמודל שלח וה-hash שלהם");
  const ttl = Date.parse(created?.expires_at) - Date.now();
  ok(ttl > 23 * 3600_000 && ttl <= 24 * 3600_000, `save_document: תוקף של 24 שעות (${Math.round(ttl / 60000)} דקות)`);
  const call = save.ai[0]?.input && save.ai[1]?.input?.slice(save.ai[0].input.length);
  const output = call?.[1] ? JSON.parse(call[1].output) : {};
  ok(JSON.stringify(save.ai[1]?.input?.slice(0, save.ai[0]?.input?.length)) === JSON.stringify(save.ai[0]?.input)
    && call?.length === 2 && call[0].type === "function_call" && call[0].name === "save_document" && call[0].arguments === JSON.stringify(s.args)
    && call[1].type === "function_call_output" && call[1].call_id === call[0].call_id && !("id" in call[0]),
    "save_document: הסבב השני = הקלט של הראשון + הקריאה לכלי (בלי מזהה פריט) + התוצאה שלה");
  ok(output.status === "proposed" && output.proposal_id === p?.id, `save_document: המודל קיבל "הוצע, עוד לא בוצע" (${output.status})`);
  ok(savedAnswer(save) === TOOL_ANSWER, "save_document: התשובה שנשמרה היא הטקסט של הסבב השני");
  const doneEvent = save.events.at(-1);
  ok(doneEvent?.unattachedProposals === 0 && doneEvent.proposals?.length === 1 && doneEvent.proposals[0].id === p?.id && doneEvent.proposals[0].messageId === reply(save)?.id,
    "save_document: completed מביא את ההצעה שקושרה, עם המזהה של הודעת העוזר — לפי השרת");
  const attach = save.calls.find((c) => c.path === "/rest/v1/rpc/attach_action_proposals")?.body;
  ok(attach && JSON.stringify(attach.p_ids) === JSON.stringify([p?.id]) && attach.p_message_id === reply(save)?.id, "save_document: ההצעה קושרה להודעת העוזר שנשמרה");
  const loaded = await (await fetch(BASE + `/api/conversations/${CONVERSATION_ID}`, { headers: { cookie } })).json();
  ok(loaded.proposals?.some((x) => x.id === p?.id && x.messageId === reply(save)?.id && x.status === "pending"), "save_document: טעינת השיחה מחזירה את ההצעה, מקושרת להודעה");

  // אישור: hash אחר נדחה; ה-hash הנכון מבצע פעם אחת; אישור חוזר לא מבצע שוב
  const docInserts = (r) => r.calls.filter((c) => c.method === "POST" && c.path === "/rest/v1/documents");
  const wrong = await decide(p.id, { action: "approve", argsHash: "0".repeat(64) });
  ok(wrong.status === 409 && wrong.data.proposal?.status === "pending" && docInserts(wrong).length === 0, `אישור: hash אחר — 409, ההצעה ממתינה ושום דבר לא נוצר (${wrong.status})`);
  const noAuth = await decide(p.id, { action: "approve", argsHash: p.argsHash }, {});
  ok(noAuth.status === 401 && docInserts(noAuth).length === 0, `אישור: בלי התחברות — 401 (${noAuth.status})`);
  const approved = await decide(p.id, { action: "approve", argsHash: p.argsHash });
  const doc = docInserts(approved)[0]?.body;
  ok(approved.status === 200 && approved.data.proposal?.status === "done" && /^\/documents\/[0-9a-f-]{36}$/.test(approved.data.proposal?.url ?? ""),
    `אישור: 200, ההצעה בוצעה, והקישור מוביל למסמך (${approved.status}, ${approved.data.proposal?.url})`);
  ok(docInserts(approved).length === 1 && doc.user_id === USER_ID && doc.project_id === null && doc.title === s.args.title && doc.content === s.args.content,
    "אישור: מסמך אחד נוצר, של המשתמש, עם השם והתוכן שבהצעה");
  const again = await decide(p.id, { action: "approve", argsHash: p.argsHash });
  ok(again.status === 409 && again.data.error === "ההצעה כבר בוצעה." && docInserts(again).length === 0, `אישור חוזר: 409 ושום דבר לא נוצר שוב (${again.status})`);
  ok((await getProposal(p.id)).data.proposal?.status === "done", "קריאה חוזרת: ההצעה בוצעה");

  // שני אישורים במקביל להצעה חדשה: בדיוק אחד מבצע (דפוסי בדיקות 3 — מקביליות נבדקת במקביל)
  const twin = proposalsOf(await home("עוד אחד הצעת-שמירה"))[0];
  const from = fake.log.length;
  const both = await Promise.all([decide(twin.id, { action: "approve", argsHash: twin.argsHash }), decide(twin.id, { action: "approve", argsHash: twin.argsHash })]);
  const twinInserts = fake.log.slice(from).filter((c) => c.method === "POST" && c.path === "/rest/v1/documents").length;
  ok(both.filter((r) => r.status === 200).length === 1 && both.filter((r) => r.status === 409).length === 1 && twinInserts === 1,
    `אישור כפול במקביל: אחד מבצע ואחד נדחה, ומסמך אחד נוצר (${both.map((r) => r.status).join(",")}, ${twinInserts})`);

  // דחייה
  const toReject = proposalsOf(await home("ועוד הצעת-שמירה"))[0];
  const rejected = await decide(toReject.id, { action: "reject" });
  ok(rejected.status === 200 && rejected.data.proposal?.status === "rejected", `דחייה: 200 והסטטוס rejected (${rejected.status})`);
  const afterReject = await decide(toReject.id, { action: "approve", argsHash: toReject.argsHash });
  ok(afterReject.status === 409 && afterReject.data.error === "ההצעה בוטלה." && docInserts(afterReject).length === 0, "דחייה: אחריה אי אפשר לאשר");

  // ---------- use_playbook: אוטומטי, בלי הצעה ----------
  const playbook = await home("איך לבחור שם? שיטת-שמות");
  const pbOut = playbook.ai[1]?.input?.at(-1);
  ok(proposalsOf(playbook).length === 0 && playbook.ai.length === 2 && pbOut?.type === "function_call_output" && pbOut.output === PLAYBOOKS.naming.block.text,
    "use_playbook: בלי כרטיס; הטקסט של ה-Playbook חוזר למודל כתוצאה, והוא עונה באותו תור");
  ok(types(playbook).at(-1) === "completed" && savedAnswer(playbook) === TOOL_ANSWER, "use_playbook: התור הושלם ונשמר");

  // ---------- פרמטרים לא תקינים: שגיאה למודל, בלי הצעה ----------
  const broken = await home("הצעה-שבורה");
  const brokenOut = JSON.parse(broken.ai[1]?.input?.at(-1)?.output ?? "{}");
  ok(proposalsOf(broken).length === 0 && brokenOut.status === "error" && brokenOut.error === "title is required" && !broken.calls.some((c) => c.path === "/rest/v1/action_proposals" && c.method === "POST"),
    `פרמטרים לא תקינים: המודל מקבל שגיאה לתיקון, ושום הצעה לא נוצרת (${brokenOut.error})`);

  // ---------- תקרת הסבבים ----------
  const loop = await home(TOOL_LOOP);
  ok(loop.ai.length === MAX_TOOL_ROUNDS && loop.ai.slice(0, -1).every((b) => !("tool_choice" in b)) && loop.ai.at(-1)?.tool_choice === "none",
    `תקרת סבבים: ${loop.ai.length} קריאות, ובאחרונה tool_choice: "none" (${loop.ai.map((b) => b.tool_choice ?? "-").join(",")})`);
  ok(types(loop).at(-1) === "completed" && savedAnswer(loop) === TOOL_ANSWER, "תקרת סבבים: התור נגמר בתשובה ונשמר");

  // ---------- open_studio: מילוי הטופס רק אחרי אישור ----------
  const studio = proposalsOf(await home("בוא נעבור למצגת הצעת-סטודיו"))[0];
  ok(studio?.tool === "open_studio" && studio.label === "פתיחת סטודיו המצגות עם הפרטים מהשיחה", `open_studio: הצעה (${studio?.label})`);
  const before = await getProposal(studio.id);
  ok(before.status === 200 && before.data.prefill === null, "open_studio: לפני אישור אין טופס ממולא");
  const opened = await decide(studio.id, { action: "approve", argsHash: studio.argsHash });
  ok(opened.status === 200 && opened.data.proposal?.url === `/presentations?proposal=${studio.id}`, `open_studio: האישור מחזיר את הכתובת של הסטודיו (${opened.data.proposal?.url})`);
  const after = await getProposal(studio.id);
  ok(JSON.stringify(after.data.prefill) === JSON.stringify({ studio: "presentations", topic: "השקת בית הקפה", count: 5, audience: "תושבי השכונה" }) && after.data.projectId === null,
    `open_studio: אחרי אישור — הטופס הממולא (${JSON.stringify(after.data.prefill)})`);

  // ---------- generate_image: אישור מפורש, מכסה, שחרור ----------
  const image = proposalsOf(await home("תיצור תמונה הצעת-תמונה"))[0];
  ok(image?.tool === "generate_image" && image.level === "explicit", `generate_image: הצעה עם אישור מפורש (${image?.level})`);
  const quota = await (await fetch(BASE + "/api/images/quota", { headers: { cookie } })).json();
  ok(quota.remaining === 5 && quota.busy === false, `generate_image: המכסה לכרטיס (${JSON.stringify(quota)})`);
  fake.state.imageQuota = false;
  const blocked = await decide(image.id, { action: "approve", argsHash: image.argsHash });
  fake.state.imageQuota = true;
  ok(blocked.status === 429 && blocked.data.proposal?.status === "pending" && blocked.calls.some((c) => c.path === "/rest/v1/rpc/release_action_proposal")
    && !blocked.calls.some((c) => c.path === "/v1/images/generations"),
    `generate_image: מכסה — 429, ההצעה חוזרת להמתין (release), והמחולל לא נקרא (${blocked.status}, ${blocked.data.proposal?.status})`);
  const generated = await decide(image.id, { action: "approve", argsHash: image.argsHash });
  const assetRow = generated.calls.find((c) => c.method === "POST" && c.path === "/rest/v1/assets")?.body;
  ok(generated.status === 200 && generated.data.proposal?.status === "done" && generated.data.proposal?.url === "/images"
    && generated.calls.filter((c) => c.path === "/v1/images/generations").length === 1 && assetRow?.metadata?.prompt === TOOL_SCENARIOS["הצעת-תמונה"].args.description,
    `generate_image: אחרי שהמכסה התפנתה — תמונה אחת נוצרת מהתיאור שבהצעה (${generated.status})`);

  // ---------- update_brief בפרויקט: הגרסה שהעוזר ראה, ושמירה מיושנת ----------
  const briefTurn = await inProject("נעדכן את המטרה הצעת-בריף");
  const brief = proposalsOf(briefTurn)[0];
  const ctx = briefTurn.ai[0]?.input?.[1]?.content ?? "";
  ok(JSON.stringify(briefTurn.ai[0]?.tools) === JSON.stringify(copilotTools("project")), "update_brief: בפרויקט נשלחים הכלים של הפרויקט (כולל update_brief)");
  ok(ctx.includes('<recent_actions trust="verified">') && ctx.includes('"tool":"save_document","label":"שמירת מסמך חדש: מסמך מהעוזר","status":"done"'),
    "הקשר: הפעולות האחרונות בשיחה (מה הוצע ומה קרה) נשלחות כנתון מאומת");
  const currentVersion = (await (await fetch(BASE + `/api/projects/${PROJECT_ID}/brief`, { headers: { cookie } })).json()).version;
  const briefRow = briefTurn.calls.find((c) => c.method === "POST" && c.path === "/rest/v1/action_proposals")?.body;
  ok(brief?.tool === "update_brief" && briefRow?.project_id === PROJECT_ID && briefRow?.server_context?.briefVersion === currentVersion,
    `update_brief: ההצעה נקשרת לגרסת הבריף שנשלחה בהקשר (${briefRow?.server_context?.briefVersion})`);
  const briefDone = await decide(brief.id, { action: "approve", argsHash: brief.argsHash });
  const saveCall = briefDone.calls.find((c) => c.path === "/rest/v1/rpc/save_project_brief")?.body;
  ok(briefDone.status === 200 && briefDone.data.proposal?.status === "done" && saveCall?.p_base_version === currentVersion
    && saveCall.p_goal === TOOL_SCENARIOS["הצעת-בריף"].args.goal && saveCall.p_audience === SAVED_BRIEF.audience,
    "update_brief: האישור שומר את השדה החדש מעל הבריף הקיים, מהגרסה שההצעה נקשרה אליה");
  const stale = proposalsOf(await inProject("ועוד פעם הצעת-בריף"))[0];
  const latest = await (await fetch(BASE + `/api/projects/${PROJECT_ID}/brief`, { headers: { cookie } })).json();
  await fetch(BASE + `/api/projects/${PROJECT_ID}/brief`, { method: "PUT", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ brief: { ...latest.brief, tone: "רשמי" }, version: latest.version }) });
  const staleDone = await decide(stale.id, { action: "approve", argsHash: stale.argsHash });
  ok(staleDone.status === 409 && staleDone.data.proposal?.status === "failed" && staleDone.data.proposal?.errorCode === "brief_changed"
    && !staleDone.calls.some((c) => c.path === "/rest/v1/rpc/save_project_brief"),
    `update_brief: הבריף נשמר בינתיים — האישור נכשל ב-brief_changed ולא דורס (${staleDone.status}, ${staleDone.data.proposal?.errorCode})`);
}

/**
 * D1 — מזהה יציב לכל שקופית וסצנה: היצירה מחזירה מזהה לכל אחת (השרת מצמיד, לא המודל — המודל המדומה מחזיר בלי מזהים), והשמירה
 * שומרת מזהה תקין, מחליפה חסר, לא תקין או כפול (מההופעה השנייה), ולא שומרת שדות לא מוכרים
 */
async function idChecks(fake) {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const A = "aaaaaaaa-0000-4000-8000-000000000001";
  const read = async (path, body) => { const res = await post(path, body); return { status: res.status, data: await res.json().catch(() => ({})) }; };

  const deck = await read("/api/presentations", { action: "generate", topic: "ים", count: 3 });
  const ids = deck.data.deck?.slides?.map((x) => x.id) ?? [];
  ok(deck.status === 200 && ids.length === 3 && ids.every((x) => UUID.test(x)) && new Set(ids).size === 3, `D1 מצגת: היצירה מחזירה מזהה ייחודי לכל שקופית (${ids.length})`);
  const slide = outlineSlide;
  const saved = await read("/api/presentations", { action: "save", deck: { title: "מצגת", ...OUTLINE, slides: [slide("א", { id: A }), slide("ב"), slide("ג", { id: A }), slide("ד", { id: "slide-4", junk: "x" })] } });
  const out = saved.data.presentation?.slides ?? [];
  ok(saved.status === 200 && out[0]?.id === A && out.slice(1).every((x) => UUID.test(x.id) && x.id !== A) && new Set(out.map((x) => x.id)).size === 4,
    `D1 מצגת: בשמירה מזהה תקין נשמר, וחסר / כפול / לא תקין מקבל חדש (${out.map((x) => x.id?.slice(0, 8)).join(", ")})`);
  ok(out.every((x) => Object.keys(x).sort().join(",") === "blocks,id,notes,title,visual_brief"), "D1 מצגת: שדה לא מוכר לא נשמר");
  const stored = fake.runs.presentations.at(-1);
  ok(JSON.stringify(stored?.slides) === JSON.stringify(out), "D1 מצגת: מה שחזר הוא מה שנשמר במסד");
  const again = await read("/api/presentations", { action: "save", deck: { title: "מצגת", ...OUTLINE, slides: out } });
  ok(JSON.stringify(again.data.presentation?.slides?.map((x) => x.id)) === JSON.stringify(out.map((x) => x.id)), "D1 מצגת: שמירה חוזרת עם המזהים מחזירה את אותם מזהים");

  const story = await read("/api/storyboards", { action: "generate", idea: "ים", count: 3 });
  const sceneIds = story.data.story?.scenes?.map((x) => x.id) ?? [];
  ok(story.status === 200 && sceneIds.length > 0 && sceneIds.every((x) => UUID.test(x)), `D1 לוח סיפור: היצירה מחזירה מזהה לכל סצנה (${sceneIds.length})`);
  const scene = (title, extra = {}) => ({ title, description: "", dialogue: "", visual: "", ...extra });
  const savedStory = await read("/api/storyboards", { action: "save", story: { title: "סיפור", characters: "", scenes: [scene("1", { id: A }), scene("2", { id: A }), scene("3")] } });
  const scenes = savedStory.data.story?.scenes ?? [];
  ok(savedStory.status === 200 && scenes[0]?.id === A && scenes.slice(1).every((x) => UUID.test(x.id) && x.id !== A) && JSON.stringify(fake.storyboards.at(-1)?.scenes) === JSON.stringify(scenes),
    "D1 לוח סיפור: בשמירה מזהה תקין נשמר, כפול וחסר מקבלים חדש — ומה שחזר הוא מה שנשמר");

  // מזהה שהמודל החזיר — גם UUID תקין — לא נשמר: השרת מחליף אותו (deckFromModel, ‏storyFromModel)
  const ownDeck = await read("/api/presentations", { action: "generate", topic: `ים ${MODEL_IDS}`, count: 3 });
  const ownIds = ownDeck.data.deck?.slides?.map((x) => x.id) ?? [];
  ok(ownDeck.status === 200 && ownIds.length === 3 && ownIds.every((x) => UUID.test(x) && x !== MODEL_ID) && new Set(ownIds).size === 3,
    `D1 מצגת: מזהה שהמודל החזיר לא נשמר — כל שקופית מקבלת מזהה מהשרת (${ownIds.map((x) => x?.slice(0, 8)).join(", ")})`);
  const ownStory = await read("/api/storyboards", { action: "generate", idea: `ים ${MODEL_IDS}`, count: 3 });
  const ownScene = ownStory.data.story?.scenes?.[0]?.id;
  ok(ownStory.status === 200 && UUID.test(ownScene ?? "") && ownScene !== MODEL_ID, `D1 לוח סיפור: מזהה שהמודל החזיר לא נשמר (${ownScene?.slice(0, 8)})`);
  // מצגת ישנה עם מזהה מטיפוס אחר (נשמרה לפני D1) — נשמרת, והמזהים מוחלפים, ולא 400
  const legacy = await read("/api/presentations", { action: "save", deck: { title: "ישנה", ...OUTLINE, slides: [slide("א", { id: 1 }), slide("ב", { id: null })] } });
  const legacyIds = legacy.data.presentation?.slides?.map((x) => x.id) ?? [];
  ok(legacy.status === 200 && legacyIds.length === 2 && legacyIds.every((x) => UUID.test(x)) && legacyIds[0] !== legacyIds[1], `D1 מצגת ישנה עם id: 1 / null: נשמרת עם מזהים חדשים (${legacy.status})`);
}

/**
 * D3 — Context Manifest: היצירה מחזירה מה שנשלח למודל כהקשר (הבריף), וה-hash שבו הוא של מה שהגיע בפועל ל-OpenAI המדומה; השמירה
 * בודקת אותו (רשומה של פרויקט של משתמש אחר נזרקת, צורה לא תקינה — לא נשמר כלום), ועדכון בלי manifest לא מוחק את מה שנשמר. ותמונת
 * סצנה: עם סיפור שמור — רשומת סצנה ו-scene_id; בלי סיפור שמור — רק scene_id
 */
async function manifestChecks(fake) {
  const read = async (path, body) => { const res = await post(path, body); return { status: res.status, data: await res.json().catch(() => ({})) }; };
  const lastAi = () => fake.log.filter((c) => c.path === "/v1/chat/completions").at(-1)?.body;
  const brief = (m) => m?.entries?.find((e) => e.kind === "brief");

  const gen = await read("/api/presentations", { action: "generate", topic: "ים", count: 3, projectId: PROJECT_ID });
  const sentBrief = JSON.parse(lastAi()?.messages?.[1]?.content ?? "{}").project?.brief;
  const entry = brief(gen.data.manifest);
  ok(gen.status === 200 && gen.data.manifest?.v === 1 && entry?.id === PROJECT_ID && entry.revision === BRIEF_VERSION && JSON.stringify(entry.parts) === JSON.stringify(["goal", "tone", "rejected"]),
    `D3 מצגת: היצירה מחזירה manifest עם הבריף — הפרויקט, הגרסה, והשדות שנשלחו (${JSON.stringify(entry?.parts)})`);
  ok(sentBrief && entry?.contentHash === contentHash(sentBrief), "D3 מצגת: ה-hash הוא של שדה הבריף כפי שהגיע למודל");
  ok(!JSON.stringify(gen.data.manifest).includes(PROJECT_BRIEF.goal), "D3 מצגת: בלי תוכן ב-manifest — רק מזהים, גרסה, hash ושמות שדות");

  const foreign = { kind: "brief", id: OTHER_PROJECT_ID, revision: 1, contentHash: "d".repeat(64), parts: ["goal"] };
  const slide = outlineSlide("א");
  const saved = await read("/api/presentations", { action: "save", projectId: PROJECT_ID, deck: { title: "מצגת", ...OUTLINE, slides: [slide] }, manifest: { v: 1, entries: [entry, foreign] } });
  const row = fake.runs.presentations.find((p) => p.id === saved.data.presentation?.id);
  ok(saved.status === 200 && JSON.stringify(row?.source_manifest) === JSON.stringify({ v: 1, entries: [entry] }), "D3 מצגת: השמירה שומרת את ה-manifest, ורשומה של פרויקט של משתמש אחר נזרקת");
  ok(saved.data.presentation?.revision === 1, `מונה שמירות: מצגת חדשה חוזרת עם revision 1 (${saved.data.presentation?.revision})`);
  const updated = await read("/api/presentations", { action: "save", id: row?.id, baseRevision: 1, projectId: PROJECT_ID, deck: { title: "מצגת אחרי עריכה", ...OUTLINE, slides: [slide] } });
  ok(updated.status === 200 && row?.title === "מצגת אחרי עריכה" && JSON.stringify(row?.source_manifest) === JSON.stringify({ v: 1, entries: [entry] }), "D3 מצגת: עדכון בלי manifest לא מוחק את מה שנשמר ביצירה");
  ok(updated.data.presentation?.revision === 2 && row?.revision === 2, `מונה שמירות: העדכון עבר דרך save_presentation, והמונה התקדם ל-2 (${updated.data.presentation?.revision}, ${row?.revision})`);
  // עותק ישן (לשונית אחרת שעוד מחזיקה את גרסה 1): 409 עם המונה העדכני, ושום דבר לא נדרס
  const stale = await read("/api/presentations", { action: "save", id: row?.id, baseRevision: 1, projectId: PROJECT_ID, deck: { title: "עותק ישן", ...OUTLINE, slides: [slide] } });
  ok(stale.status === 409 && stale.data.code === "conflict" && stale.data.revision === 2 && row?.title === "מצגת אחרי עריכה" && row?.revision === 2,
    `מונה שמירות: שמירה מעותק ישן מקבלת 409 עם המונה העדכני, והמצגת השמורה לא נדרסת (${stale.status}, ${row?.title})`);
  const noBase = await read("/api/presentations", { action: "save", id: row?.id, projectId: PROJECT_ID, deck: { title: "בלי מונה", ...OUTLINE, slides: [slide] } });
  ok(noBase.status === 400 && row?.title === "מצגת אחרי עריכה", `מונה שמירות: עדכון בלי baseRevision נדחה (400), ושום דבר לא נכתב (${noBase.status})`);
  const badId = await read("/api/presentations", { action: "save", id: "not-a-uuid", baseRevision: 1, deck: { title: "x", ...OUTLINE, slides: [slide] } });
  ok(badId.status === 404, `מונה שמירות: מזהה לא תקין מחזיר 404, לא 500 (${badId.status})`);
  const bad = await read("/api/presentations", { action: "save", deck: { title: "מצגת", ...OUTLINE, slides: [slide] }, manifest: { v: 2, entries: [] } });
  ok(bad.status === 200 && fake.runs.presentations.find((p) => p.id === bad.data.presentation?.id)?.source_manifest === undefined, "D3 מצגת: manifest בצורה לא תקינה — נזרק כולו, והשמירה מצליחה");

  const story = await read("/api/storyboards", { action: "generate", idea: "ים", count: 3, projectId: PROJECT_ID });
  ok(story.status === 200 && brief(story.data.manifest)?.id === PROJECT_ID, "D3 לוח סיפור: היצירה מחזירה manifest עם הבריף");
  const scene = { ...story.data.story.scenes[0], visual: "חוף בשקיעה" };
  const storyEntry = brief(story.data.manifest);
  const savedStory = await read("/api/storyboards", { action: "save", projectId: PROJECT_ID, story: { ...story.data.story, scenes: [scene] }, manifest: { v: 1, entries: [storyEntry, foreign] } });
  const storyRow = fake.storyboards.find((x) => x.id === savedStory.data.story?.id);
  ok(JSON.stringify(storyRow?.source_manifest) === JSON.stringify({ v: 1, entries: [storyEntry] }), "D3 לוח סיפור: ה-manifest נשמר עם הסיפור, ורשומה של פרויקט של משתמש אחר נזרקת");
  const storyUpdated = await read("/api/storyboards", { action: "save", id: storyRow?.id, projectId: PROJECT_ID, story: { ...story.data.story, title: "סיפור אחרי עריכה", scenes: [scene] } });
  ok(storyUpdated.status === 200 && storyRow?.title === "סיפור אחרי עריכה" && JSON.stringify(storyRow?.source_manifest) === JSON.stringify({ v: 1, entries: [storyEntry] }),
    "D3 לוח סיפור: עדכון בלי manifest לא מוחק את מה שנשמר ביצירה");
  const badStory = await read("/api/storyboards", { action: "save", story: { ...story.data.story, scenes: [scene] }, manifest: { v: 1, entries: "לא רשימה" } });
  ok(badStory.status === 200 && fake.storyboards.find((x) => x.id === badStory.data.story?.id)?.source_manifest === undefined, "D3 לוח סיפור: manifest בצורה לא תקינה — נזרק כולו, והשמירה מצליחה");

  // תמונת סצנה מסיפור שמור — הסצנה במסד זהה לתיאור שנשלח
  const img = await read("/api/images", { prompt: "חוף בשקיעה", style: "illustration", ratio: "landscape", source: { storyboardId: storyRow?.id, sceneId: scene.id } });
  const meta = fake.assets.at(-1)?.metadata;
  ok(img.status === 200 && meta?.scene_id === scene.id && JSON.stringify(meta?.manifest?.entries?.find((e) => e.kind === "storyboard")) === JSON.stringify({ kind: "storyboard", id: storyRow?.id, contentHash: contentHash({ visual: "חוף בשקיעה" }), parts: [scene.id] }),
    "D3 תמונת סצנה: מסיפור שמור — scene_id ורשומת סצנה עם ה-hash של התיאור החזותי");
  await read("/api/images", { prompt: "חוף בשקיעה", style: "illustration", ratio: "landscape", source: { storyboardId: null, sceneId: scene.id } });
  const unsaved = fake.assets.at(-1)?.metadata;
  ok(unsaved?.scene_id === scene.id && JSON.stringify(unsaved?.manifest) === JSON.stringify({ v: 1, entries: [] }), "D3 תמונת סצנה: סיפור שעוד לא נשמר — scene_id בלבד, בלי רשומה");
  ok((await read("/api/images", { prompt: "x", style: "photo", ratio: "square", source: { sceneId: "not-a-uuid" } })).status === 400, "D3 תמונה: source בצורה לא תקינה — 400");
}

/**
 * Presentation Studio V2, שלב 2ב — שלוש הבקשות: תוכן, כיוון אמנותי ועיצוב, דרך הנתיב האמיתי. ה-Art Director וה-Slide Designer המדומים
 * מחזירים טוקן שהניקוי צריך לדחות וסקריפט שהניקוי צריך להסיר (tests/e2e/fake-backend.mjs). נבדק מה שמגיע לדפדפן, מה שנשלח למודל,
 * סוגי התקציב, והשמירה: העיצוב נשמר אחרי ניקוי, עיצוב שהדפדפן שינה מנוקה שוב, וכיוון לא תקין נדחה
 */
async function designChecks(fake) {
  const read = async (path, body) => { const res = await post(path, body); return { status: res.status, data: await res.json().catch(() => ({})) }; };
  const made = await read("/api/presentations", { action: "generate", topic: "השקת בית קפה", count: 3, audience: "שכנים" });
  const deck = made.data.deck;
  ok(made.status === 200 && deck?.slides?.length === 3, `עיצוב: התוכן נוצר (${made.status})`);
  const reserved = () => fake.budget.reserved.map((x) => x.kind);
  const before = reserved().length;
  const dir = await read("/api/presentations", { action: "direction", deck, audience: "שכנים" });
  ok(dir.status === 200 && dir.data.direction?.name_he === "פנקס הקלייה" && !("--c-bad" in (dir.data.direction?.tokens ?? {})) && dir.data.warnings?.length === 1,
    `עיצוב: הכיוון חוזר אחרי בדיקה — הטוקן הפגום הוסר, עם הערה (${dir.status})`);
  const des = await read("/api/presentations", { action: "design", deck, direction: dir.data.direction, audience: "שכנים" });
  const slides = des.data.design?.slides ?? {};
  ok(des.status === 200 && Object.keys(slides).length === 3 && Object.values(slides).every((x) => !x.html.includes("script")),
    `עיצוב: שקופית לכל שקופית, והסקריפט הוסר (${des.status}, ${Object.keys(slides).length})`);
  ok(Object.values(slides).every((x) => /section\[data-slide="[^"]+"\] \.x\{color:red\}/.test(x.css)), "עיצוב: ה-CSS של כל שקופית מוצמד לשקופית שלה");
  ok(JSON.stringify(reserved().slice(before)) === JSON.stringify(["art_direction", "slide_design"]), `עיצוב: כל קריאה בסוג תקציב משלה (${reserved().slice(before).join(", ")})`);
  const sentToDesigner = fake.log.filter((l) => l.path === "/v1/chat/completions" && String(l.body?.messages?.[0]?.content ?? "").includes("# Role: Slide Designer")).at(-1);
  const designerData = JSON.parse(sentToDesigner?.body?.messages?.[1]?.content ?? "{}");
  ok(designerData.deck?.slides?.[0]?.id === deck.slides[0].id && designerData.art_direction?.name_he === "פנקס הקלייה", "עיצוב: המעצב קיבל את המצגת עם המזהים, ואת הכיוון");
  // מה שה-runner של ערכת הבדיקות שולח (lib/evals/requests.ts, הערכות art-director ו-slide-designer) — אותן הודעות ואותו אורך תשובה,
  // כדי שההערכה תמדוד את מה שהנתיב שולח באמת ולא העתק שהתיישן
  const sentToDirector = fake.log.filter((l) => l.path === "/v1/chat/completions" && String(l.body?.messages?.[0]?.content ?? "").includes("# Role: Art Director")).at(-1);
  ok(JSON.stringify(sentToDirector?.body?.messages) === JSON.stringify(artDirectorMessages({ deck, audience: "שכנים", project: null, assets: [], fonts: fontListForModel() }))
    && sentToDirector?.body?.max_completion_tokens === ART_DIRECTOR_ANSWER_TOKENS + REASONING_ALLOWANCE_TOKENS,
    "עיצוב: ההודעות ל-Art Director ואורך התשובה זהים למה שהפונקציות ב-lib בונות (מה שה-runner של ערכת הבדיקות שולח)");
  ok(JSON.stringify(sentToDesigner?.body?.messages) === JSON.stringify(slideDesignerMessages({ direction: dir.data.direction, deck, audience: "שכנים", assets: [] }))
    && sentToDesigner?.body?.max_completion_tokens === SLIDE_DESIGNER_ANSWER_TOKENS + REASONING_ALLOWANCE_TOKENS,
    "עיצוב: ההודעות ל-Slide Designer ואורך התשובה זהים למה שהפונקציות ב-lib בונות (מה שה-runner של ערכת הבדיקות שולח)");

  // כיוון לא תקין מהדפדפן — 400, בלי קריאה למודל
  const calls = fake.log.filter((l) => l.path === "/v1/chat/completions").length;
  const badDir = await read("/api/presentations", { action: "design", deck, direction: { ...dir.data.direction, type: { display_font: "Comic Sans MS", text_font: "Heebo" } } });
  ok(badDir.status === 400 && fake.log.filter((l) => l.path === "/v1/chat/completions").length === calls, `עיצוב: כיוון לא תקין מהדפדפן — 400, בלי קריאה למודל (${badDir.status})`);

  // שמירה עם העיצוב, ועיצוב שהדפדפן שינה — מנוקה שוב בשרת
  const tampered = structuredClone(des.data.design);
  const firstId = deck.slides[0].id;
  tampered.slides[firstId].html += "<img src=x onerror=alert(1)>";
  const saved = await read("/api/presentations", { action: "save", deck, design: tampered });
  const row = fake.runs.presentations.find((p) => p.id === saved.data.presentation?.id);
  ok(saved.status === 200 && row?.design?.slides?.[firstId] && !/onerror/.test(row.design.slides[firstId].html), `עיצוב: נשמר עם המצגת, ומה שהדפדפן הוסיף מנוקה (${saved.status})`);
  const badSave = await read("/api/presentations", { action: "save", deck, design: { ...des.data.design, v: 2 } });
  ok(badSave.status === 400, `עיצוב: צורה לא תקינה בשמירה — 400 (${badSave.status})`);

  // התצוגה (שלב 3א, פעולה render): ההרכבה האמיתית מהעיצוב שהנתיב החזיר. המעצב המדומה כותב רק את הכותרת וסקריפט — לכן בכל שקופית
  // חסר טקסט (content-missing), והסקריפט שלו לא נכנס למסמך
  const shown = await read("/api/presentations", { action: "render", deck, design: des.data.design });
  const doc = typeof shown.data.document === "string" ? shown.data.document : "";
  ok(shown.status === 200 && /^[0-9a-f]{32}$/.test(shown.data.token ?? "") && doc.includes(`token: "${shown.data.token}"`), `תצוגה: המסמך חוזר עם ה-token שבסקריפט (${shown.status})`);
  ok((doc.match(/<script/g) ?? []).length === 1 && !doc.includes("alert(1)"), "תצוגה: רק הסקריפט שלנו — הסקריפט של המעצב לא במסמך");
  ok(doc.includes("img-src data:;"), "תצוגה: בלי תמונות, ה-CSP לא מתיר אף מקור לתמונה");
  ok(deck.slides.every((s) => shown.data.findings?.[s.id]?.some((f) => f.check === "content-missing")), "תצוגה: טקסט שחסר בעיצוב מדווח לכל שקופית");
  // תמונות: רק נכס של המשתמש בפרויקט נחתם (K12); המקור של הקישור נכנס ל-CSP. נכס של משתמש אחר — מוסתר, ולא נשלח לחתימה בכלל
  const OWN_ASSET = "33333333-3333-4333-8333-333333333301", FOREIGN_ASSET = "33333333-3333-4333-8333-333333333302";
  fake.assets.push(
    { id: OWN_ASSET, user_id: USER_ID, project_id: PROJECT_ID, asset_type: "image", storage_path: `${USER_ID}/${PROJECT_ID}/own.png` },
    { id: FOREIGN_ASSET, user_id: "99999999-9999-4999-8999-999999999999", project_id: PROJECT_ID, asset_type: "image", storage_path: "other/foreign.png" },
  );
  const first = deck.slides[0].id;
  const withImages = structuredClone(des.data.design);
  withImages.slides[first].html = withImages.slides[first].html.replace("</section>", `<img data-asset="${OWN_ASSET}"><img data-asset="${FOREIGN_ASSET}"></section>`);
  const signsBefore = fake.log.filter((l) => l.path === "/storage/v1/object/sign/creative-assets").length;
  const imaged = await read("/api/presentations", { action: "render", deck, design: withImages, projectId: PROJECT_ID });
  const imgDoc = typeof imaged.data.document === "string" ? imaged.data.document : "";
  const signs = fake.log.filter((l) => l.path === "/storage/v1/object/sign/creative-assets").slice(signsBefore);
  ok(imaged.status === 200 && imgDoc.includes(`src="http://127.0.0.1:${FAKE_PORT}/storage/v1/object/sign/creative-assets/${USER_ID}/${PROJECT_ID}/own.png?token=e2e"`), `תצוגה: נכס של המשתמש מקבל קישור חתום (${imaged.status})`);
  ok(imgDoc.includes(`img-src data: http://127.0.0.1:${FAKE_PORT};`), "תצוגה: המקור של הקישור — ורק הוא — ב-CSP");
  ok(signs.length === 1 && JSON.stringify(signs[0].body) === JSON.stringify({ expiresIn: 3600, paths: [`${USER_ID}/${PROJECT_ID}/own.png`] }), `תצוגה: רק הנכס של המשתמש נשלח לחתימה, לשעה (${JSON.stringify(signs.map((x) => x.body))})`);
  ok(imaged.data.findings?.[first]?.some((f) => f.check === "unknown-asset" && f.detail === FOREIGN_ASSET), "תצוגה: נכס של משתמש אחר — מוסתר, עם ממצא");
  // שגיאות: מצגת או עיצוב לא תקינים — 400; פרויקט שאינו של המשתמש — 404
  const renderBad = [
    await read("/api/presentations", { action: "render", deck: { ...deck, slides: [] }, design: des.data.design }),
    await read("/api/presentations", { action: "render", deck, design: { ...des.data.design, v: 2 } }),
    await read("/api/presentations", { action: "render", deck, design: des.data.design, projectId: OTHER_PROJECT_ID }),
  ].map((r) => r.status);
  ok(JSON.stringify(renderBad) === JSON.stringify([400, 400, 404]), `תצוגה: מצגת לא תקינה 400, עיצוב לא תקין 400, פרויקט זר 404 (${renderBad.join(",")})`);

  // הייצוא (שלב 4א, פעולה export): מסמך הייצוא — הספרייה וסקריפט הייצוא עם ה-nonce, connect-src למקור שהעורך שלח, הערות המרצה, ובלי
  // קריאה למודל; מקור לא תקין, עיצוב לא תקין — 400; פרויקט זר — 404
  const exportCalls = fake.log.filter((l) => l.path === "/v1/chat/completions").length;
  const notedDeck = { ...deck, slides: deck.slides.map((s, i) => (i === 0 ? { ...s, notes: "הערה <b>לא תגית</b>" } : { ...s, notes: "" })) };
  const exported = await read("/api/presentations", { action: "export", deck: notedDeck, design: des.data.design, origin: "https://app.example.org" });
  const exDoc = typeof exported.data.document === "string" ? exported.data.document : "";
  ok(exported.status === 200 && exDoc.includes("connect-src https://app.example.org;") && exDoc.includes('src="https://app.example.org/vendor/dom-to-pptx/2.1.3/dom-to-pptx.bundle.js"')
    && exDoc.includes('"cm-pptx"') && !exDoc.includes('"cm-measure"') && /^[0-9a-f]{32}$/.test(exported.data.token ?? "") && exDoc.includes(`token: "${exported.data.token}"`),
    `ייצוא: מסמך הייצוא — הספרייה, סקריפט הייצוא וה-CSP עם המקור של העורך (${exported.status})`);
  // ההערות בפרמטרים של סקריפט הייצוא (הוא מוסיף אותן לשקופית אחרי ההקפאה), עם "<" מוחלף — ולא כאלמנט בשקופית
  ok(/"notes":\{"[0-9a-f-]{36}":"הערה \\u003cb>לא תגית\\u003c\/b>"\}/.test(exDoc) && !/<[a-z]+[^>]*\sdata-pptx-notes/.test(exDoc)
    && fake.log.filter((l) => l.path === "/v1/chat/completions").length === exportCalls,
    "ייצוא: הערות המרצה של השקופית בפרמטרים של הסקריפט, כטקסט ולא כ-HTML, ובלי קריאה למודל");
  const exportBad = [
    await read("/api/presentations", { action: "export", deck, design: des.data.design, origin: "https://app.example.org; script-src *" }),
    await read("/api/presentations", { action: "export", deck, design: des.data.design }),
    await read("/api/presentations", { action: "export", deck, design: { ...des.data.design, v: 2 }, origin: "https://app.example.org" }),
    await read("/api/presentations", { action: "export", deck, design: des.data.design, origin: "https://app.example.org", projectId: OTHER_PROJECT_ID }),
  ].map((r) => r.status);
  ok(JSON.stringify(exportBad) === JSON.stringify([400, 400, 400, 404]), `ייצוא: מקור לא תקין או חסר, עיצוב לא תקין — 400; פרויקט זר — 404 (${exportBad.join(",")})`);

  // התיקון (שלב 3ב, פעולה fix): הדפדפן שולח את העיצוב ואת הפגמים של שקופית 2. המעצב המדומה במצב תיקון מחזיר אותה עם כל הטקסט, עם
  // סקריפט, ועם גיליון משותף שמסתיר הכול (tests/e2e/fake-backend.mjs)
  const [s1, s2, s3] = deck.slides.map((s) => s.id);
  const issue = { slide_id: s2, checks: [{ check: "content-missing", detail: "לקוחות בבוקר" }, { check: "overflow", element: "h1#0" }] };
  const designBefore = reserved().length;
  const fixed = await read("/api/presentations", { action: "fix", deck, design: des.data.design, issues: [issue], audience: "שכנים" });
  const fd = fixed.data.design;
  ok(fixed.status === 200 && JSON.stringify(fixed.data.replaced) === JSON.stringify([s2]), `תיקון: רק שקופית 2 הוחלפה (${fixed.status}, ${JSON.stringify(fixed.data.replaced)})`);
  ok(fd?.slides?.[s2]?.html !== des.data.design.slides[s2].html && !fd?.slides?.[s2]?.html.includes("script") && /section\[data-slide="[^"]+"\] \.x\{color:blue\}/.test(fd?.slides?.[s2]?.css ?? ""),
    "תיקון: השקופית החדשה עברה ניקוי, וה-CSS שלה מוצמד אליה");
  ok(fd?.slides?.[s1]?.html === des.data.design.slides[s1].html && fd?.slides?.[s3]?.html === des.data.design.slides[s3].html && fd?.css === des.data.design.css,
    "תיקון: שאר השקופיות והגיליון המשותף כמו שהיו — הגיליון שהמעצב שינה לא נכנס");
  const fixDoc = typeof fixed.data.document === "string" ? fixed.data.document : "";
  ok(/^[0-9a-f]{32}$/.test(fixed.data.token ?? "") && fixDoc.includes(`token: "${fixed.data.token}"`) && !fixDoc.includes("alert(1)"), "תיקון: המסמך של המועמד חוזר עם ה-token שלו, בלי הסקריפט של המעצב");
  ok(!fixed.data.findings?.[s2]?.some((f) => f.check === "content-missing") && fixed.data.findings?.[s1]?.some((f) => f.check === "content-missing"),
    "תיקון: הממצאים של המועמד — בשקופית 2 כבר לא חסר טקסט, בשקופית 1 עדיין כן");
  ok(JSON.stringify(reserved().slice(designBefore)) === JSON.stringify(["slide_design"]), `תיקון: בסוג התקציב של העיצוב (${reserved().slice(designBefore).join(", ")})`);
  const sentFix = fake.log.filter((l) => l.path === "/v1/chat/completions" && String(l.body?.messages?.[0]?.content ?? "").includes("# Role: Slide Designer")).at(-1);
  const prev = des.data.design.slides[s2];
  ok(JSON.stringify(sentFix?.body?.messages) === JSON.stringify(slideDesignerFixMessages({ direction: des.data.design.direction, deck, audience: "שכנים", assets: [],
    previous: { css: des.data.design.css, slides: [{ id: s2, html: prev.html, css: prev.css }] }, issues: [issue] }))
    && sentFix?.body?.max_completion_tokens === SLIDE_DESIGNER_ANSWER_TOKENS + REASONING_ALLOWANCE_TOKENS,
    "תיקון: ההודעות למעצב — מצב תיקון, רק שקופית 2 כגרסה קודמת, הגיליון הנעול והפגמים — זהות למה שהפונקציה ב-lib בונה");
  // העיצוב מחדש (שלב 5, הכפתור "עיצוב מחדש"): אותה פעולה fix, כששקופית 2 נערכה אחרי העיצוב (stale) ושקופית נוספה אחריה (not-designed).
  // השרת מקבל את שתי הבדיקות, שולח למעצב את הנוסח העדכני, את הגרסה הקודמת רק של מה שכבר עוצב ואת הכרטיס עם השורה stale, ומחזיר את
  // שתיהן עם טביעת האצבע של התוכן העדכני — כך שבתצוגה הבאה הן כבר לא מסומנות
  const added = newSlide();
  const editedDeck = { ...deck, slides: [deck.slides[0], { ...deck.slides[1], title: `${deck.slides[1].title} עודכן` }, added, ...deck.slides.slice(2)] };
  const redesign = [{ slide_id: s2, checks: [{ check: "stale" }] }, { slide_id: added.id, checks: [{ check: "not-designed" }] }];
  const redone = await read("/api/presentations", { action: "fix", deck: editedDeck, design: des.data.design, issues: redesign, audience: "שכנים" });
  const rd = redone.data.design;
  ok(redone.status === 200 && JSON.stringify(redone.data.replaced) === JSON.stringify([s2, added.id])
    && rd?.slides?.[s2]?.content_hash === slideContentHash(editedDeck.slides[1]) && rd?.slides?.[added.id]?.content_hash === slideContentHash(added),
    `עיצוב מחדש: השקופית שנערכה והשקופית שנוספה הוחלפו, עם טביעת האצבע של התוכן העדכני (${redone.status}, ${JSON.stringify(redone.data.replaced)})`);
  ok(redone.status === 200 && typeof redone.data.findings === "object" && redone.data.findings !== null
    && ![s2, added.id].some((id) => redone.data.findings[id]?.some((f) => f.check === "stale" || f.check === "not-designed")), "עיצוב מחדש: במסמך של המועמד הן כבר לא מסומנות");
  const sentRedo = fake.log.filter((l) => l.path === "/v1/chat/completions" && String(l.body?.messages?.[0]?.content ?? "").includes("# Role: Slide Designer")).at(-1);
  ok(JSON.stringify(sentRedo?.body?.messages) === JSON.stringify(slideDesignerFixMessages({ direction: des.data.design.direction, deck: withOutlineIds(editedDeck), audience: "שכנים", assets: [],
    previous: { css: des.data.design.css, slides: [{ id: s2, html: prev.html, css: prev.css }] }, issues: redesign }))
    && String(sentRedo?.body?.messages?.[0]?.content ?? "").includes("- stale: the slide's content changed after you designed it"),
    "עיצוב מחדש: ההודעות למעצב — הנוסח העדכני, גרסה קודמת רק לשקופית שנערכה, והשורה stale בכרטיס");
  // שגיאות: בקשת תיקון לא תקינה ועיצוב לא תקין — 400 בלי קריאה למודל; תקציב שנוצל — 429; פרויקט זר — 404
  const modelCalls = () => fake.log.filter((l) => l.path === "/v1/chat/completions").length;
  const callsBefore = modelCalls();
  const fixBad = [
    await read("/api/presentations", { action: "fix", deck, design: des.data.design, issues: [{ slide_id: s2, checks: [{ check: "made-up" }] }] }),
    await read("/api/presentations", { action: "fix", deck, design: des.data.design, issues: [issue, issue] }),
    await read("/api/presentations", { action: "fix", deck, design: des.data.design, issues: [{ slide_id: s2, checks: [{ check: "overflow", detail: "א".repeat(6001) }] }] }),
    await read("/api/presentations", { action: "fix", deck, design: { ...des.data.design, v: 2 }, issues: [issue] }),
    await read("/api/presentations", { action: "fix", deck, design: des.data.design, issues: [issue], projectId: OTHER_PROJECT_ID }),
  ];
  ok(JSON.stringify(fixBad.map((r) => r.status)) === JSON.stringify([400, 400, 400, 400, 404]) && fixBad[0].data.error === "בקשת תיקון לא תקינה" && fixBad[3].data.error === "עיצוב לא תקין"
    && modelCalls() === callsBefore, `תיקון: בדיקה שלא ברשימה, שקופית כפולה, פירוט ארוך מהתקרה ועיצוב לא תקין — 400; פרויקט זר — 404; בלי קריאה למודל (${fixBad.map((r) => r.status).join(",")})`);
  fake.state.budgetRefusal = "user";
  const fixRefused = await read("/api/presentations", { action: "fix", deck, design: des.data.design, issues: [issue] });
  fake.state.budgetRefusal = null;
  ok(fixRefused.status === 429 && fixRefused.data.error === BUDGET_MESSAGES.user && modelCalls() === callsBefore, `תיקון: תקציב שנוצל — 429 עם ההודעה, בלי קריאה למודל (${fixRefused.status})`);
}

const fake = await startFakeBackend(FAKE_PORT);
try {
  await designChecks(fake);
  await idChecks(fake);
  await manifestChecks(fake);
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
    if (route.tools) {
      // הכלים שנשלחים הם הכלים שההקשר מתאר (capabilitiesText) — אותה רשימה, מאותו מקור (lib/ai/tools/definitions.ts)
      ok(JSON.stringify(sent.tools) === JSON.stringify(route.tools) && !("tool_choice" in sent),
        `${route.label}: הכלים של ההקשר נשלחים (${sent.tools?.map((t) => t.name).join(", ")}), בלי tool_choice בסבב הראשון`);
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
  await toolChecks(fake);
} finally {
  fake.close();
}
