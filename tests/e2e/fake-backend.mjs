/*
 * שרת מדומה אחד שעומד במקום Supabase (auth ו-PostgREST) ובמקום OpenAI, בשביל tests/e2e/ai-routes.e2e.mjs.
 *
 * בצד OpenAI הוא קפדן כמו gpt-6.2-sol: בקשה עם פרמטר שמדריך המעבר של OpenAI אומר להשמיט (temperature, top_p,
 * logprobs, top_logprobs), או עם max_tokens, מקבלת 400 — כדי שבדיקה מול קוד ששולח אותם תיכשל כמו בפרודקשן.
 * בצד Supabase הוא מחזיר משתמש קבוע, true לכל פונקציית מכסה, ושורות מינימליות לטבלאות שהנתיבים קוראים. הצעות הפעולה
 * של שלב 6 (action_proposals והפונקציות שלה) מדומות עם אותם כללים של המסד, בזיכרון, כדי לבדוק אישור, דחייה וביצוע פעם אחת.
 * כל בקשה נרשמת ב-log, והבדיקה קוראת ממנו מה הנתיב שלח בפועל.
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { slideTexts } from "../../lib/studio/design/design.ts";
import { RpcError, createRunsStore } from "./fake-runs.mjs";
import { PROJECT_CONVERSATION_ID, createInspirationStore, isInspirationRequest } from "./fake-inspiration.mjs";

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
// D1: נושא של מצגת או רעיון של לוח סיפור שמכיל MODEL_IDS — המודל המדומה מחזיר שקופיות וסצנות עם מזהה משלו (MODEL_ID, UUID תקין),
// כדי לבדוק שהשרת מחליף אותו במזהה שלו. מודל אמיתי לא מתבקש להחזיר מזהים, אבל הסכמה לא אוסרת שדה נוסף
export const MODEL_IDS = "מזהים-מהמודל";
export const MODEL_ID = "aaaaaaaa-0000-4000-8000-0000000000aa";
// תמונה של פיקסל אחד (PNG), בשביל תשובת המחולל המדומה
const PIXEL_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
// title ו-content — בשביל התבנית "מצגת ממסמך" (שלב 7): ה-Director רואה את השם, ושלב המצגת את התוכן
// revision — הגרסה של המסמך, שנרשמת ב-manifest של מצגת ממסמך (D3)
const DOCUMENTS = [{ id: DOCUMENT_ID, user_id: USER_ID, project_id: PROJECT_ID, title: "תוכנית עסקית", content: "בית קפה ברחוב הרצל, 40 מקומות ישיבה.", revision: 2, updated_at: "2026-12-09T00:00:00Z" }];

/**
 * שלב 6: תרחישי כלים. הודעה שמכילה את אחד המפתחות מקבלת בסבב הראשון קריאה לכלי (function_call) במקום טקסט, ואחרי שהתוצאה
 * חוזרת (function_call_output בקלט) — את TOOL_ANSWER. ‏TOOL_LOOP קורא לכלי בכל סבב שבו מותר (עד tool_choice: "none"), כדי
 * לבדוק את התקרה של הסבבים.
 */
export const TOOL_SCENARIOS = {
  "הצעת-שמירה": { name: "save_document", args: { title: "מסמך מהעוזר", content: "# כותרת\n\nתוכן המסמך" } },
  "הצעת-בריף": { name: "update_brief", args: { goal: "להשיק בית קפה שכונתי", audience: null, key_message: null, tone: null, constraints: null, rejected: null } },
  // מטרה אחרת — כדי להבחין בין הבריף שלפני העדכון לבריף שאחריו (טעינה ישנה שחוזרת מאוחר, copilot-ui.e2e.mjs)
  "בריף-חדש": { name: "update_brief", args: { goal: "לפתוח סניף שני", audience: null, key_message: null, tone: null, constraints: null, rejected: null } },
  "הצעת-תמונה": { name: "generate_image", args: { description: "כוס קפה על שולחן עץ", style: "photo", ratio: "landscape" } },
  "הצעת-סטודיו": { name: "open_studio", args: { studio: "presentations", text: "השקת בית הקפה", count: 5, audience: "תושבי השכונה", genre: null, style: null, ratio: null } },
  "שיטת-שמות": { name: "use_playbook", args: { name: "naming" } },
  "הצעה-שבורה": { name: "save_document", args: { title: "", content: "תוכן" } },
  // שלב 7: הצעה להכין תוכנית. המטרה קובעת מה ה-Director המדומה מחזיר (directorReply): השקה, מצגת ממסמך, או חסר מידע
  "הצעת-תוכנית": { name: "propose_plan", args: { goal: "השקה של בית קפה שכונתי" } },
  "תוכנית-ממסמך": { name: "propose_plan", args: { goal: "מצגת ממסמך התוכנית העסקית" } },
  "תוכנית-חסרה": { name: "propose_plan", args: { goal: "חסר-מידע" } },
  "תוכנית-מחמירה": { name: "propose_plan", args: { goal: "השקה של בית קפה, ביקורת-מחמירה" } },
};

/**
 * ה-Creative Director המדומה (שלב 7): לפי המטרה בבקשה — "חסר-מידע" מחזיר blocked; "ממסמך" — מצגת מהמסמך "תוכנית עסקית" שברשימה;
 * כל השאר — השקה. "ביקורת-מחמירה" במטרה גורם ל-Reviewer המדומה לבקש תיקון בביקורת הראשונה (reviewerReply)
 */
export const PLAN_BRIEF = { objective: "להשיק בית קפה", audience: "תושבי השכונה", message: "המקום הקבוע שלך", tone: "חם", constraints: "", success: "100 לקוחות בחודש" };
function directorReply(data) {
  if (data.goal.includes("חסר-מידע")) return { status: "blocked", questions: ["מי הקהל של ההשקה?"] };
  if (data.goal.includes("ממסמך")) {
    // המסמך לפי השם — הרשימה ממוינת מהחדש לישן, ומסמכי שמות מריצות קודמות בבדיקה חדשים ממנו
    const doc = data.documents.find((d) => d.title === "תוכנית עסקית");
    return { status: "ok", template: "deck_from_document", brief: PLAN_BRIEF, document_id: doc?.id, deck: { count: 3, audience: "משקיעים" }, acceptance: { deck: ["נאמן למסמך", "קריאה לפעולה"] } };
  }
  return {
    status: "ok", template: "launch", brief: PLAN_BRIEF, names: { count: 4 }, deck: { count: 3, audience: "משקיעים" },
    images: [{ description: "כוס קפה על שולחן עץ", style: "photo", ratio: "landscape" }, { description: "חזית בית הקפה", style: "illustration", ratio: "square" }],
    acceptance: { names: ["קל להגייה", "בעברית"], deck: ["כותרות טענה", "קריאה לפעולה"], images: ["בלי טקסט", "אור טבעי"] },
    assumptions: [{ text: "הקהל מקומי", impact: "טון חם" }],
  };
}
// המצגת של סבב התיקון — כדי שהביקורת השנייה תראה שהמצגת השתנתה
export const FIXED_DECK_TITLE = "מצגת מתוקנת";
function reviewerReply(data) {
  const strict = String(data.request?.goal ?? "").includes("ביקורת-מחמירה") && data.artifact?.deck?.title !== FIXED_DECK_TITLE;
  return strict
    ? { verdict: "revise", criteria: [{ criterion: "קריאה לפעולה", pass: false, evidence: "אין שקופית סיום" }], issues: [{ severity: "major", location: "שקופית 3", evidence: "ג", why: "אין קריאה לפעולה", fix: "להוסיף קריאה לפעולה בסוף" }] }
    : { verdict: "pass", criteria: [{ criterion: "כותרות טענה", pass: true, evidence: "כל הכותרות טענות" }], issues: [] };
}
export const TOOL_LOOP = "לולאת-כלים";
export const TOOL_ANSWER = "הכנתי הצעה, והיא מחכה לאישור שלכם בכרטיס.";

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
    // in.(a,b) — בדיקת הבעלות על ה-manifest (D3, ‏verifyManifest) שואלת על כמה פרויקטים בבת אחת
    if (op === "in" && expected.startsWith("(") && expected.endsWith(")")) return expected.slice(1, -1).split(",").includes(String(row[key]));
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
  const data = (() => { try { return JSON.parse(user); } catch { return {}; } })();
  if (body.response_format?.type === "json_object" && system.includes("# Role: Presentation Architect")) {
    const own = String(data.topic ?? "").includes(MODEL_IDS) ? { id: MODEL_ID } : {};
    // מצגת במבנה DeckOutline v2 (presentation@4), מהדוגמה המשותפת של הבדיקות (tests/fixtures/deck-outline.json)
    const sample = JSON.parse(readFileSync(new URL("../fixtures/deck-outline.json", import.meta.url), "utf8"));
    const slide = (title) => ({ ...own, ...sample.slides[1], title });
    content = JSON.stringify({ ...sample, title: data.revise ? FIXED_DECK_TITLE : "מצגת", slides: [slide("א"), slide("ב"), slide("ג")] });
  } else if (body.response_format?.type === "json_object" && system.includes("# Role: Art Director")) {
    // כיוון אמנותי בצורה של הכרטיס (art-director@1), עם טוקן אחד שהניקוי צריך לדחות
    content = JSON.stringify({ name_he: "פנקס הקלייה", concept_he: "פנקס עבודה של קולה",
      palette: { background: "#F7F2E9", text: "#2B2118", text_muted: "#6B5B4B", accent: "#A63D1F" },
      type: { display_font: "Frank Ruhl Libre", text_font: "Heebo" },
      tokens: { "--c-bg": "#F7F2E9", "--c-text": "#2B2118", "--f-display": "Frank Ruhl Libre", "--f-text": "Heebo", "--c-bad": "red;}body{x:y" } });
  } else if (body.response_format?.type === "json_object" && system.includes("# Role: Slide Designer")) {
    // שקופית לכל מזהה שהמעצב קיבל, עם סקריפט שהניקוי צריך להסיר. רק הכותרת — ולכן בכל שקופית חסר טקסט, והעורך שולח תיקון
    const slides = Array.isArray(data.deck?.slides) ? data.deck.slides : [];
    if (data.mode === "fix") {
      // מצב תיקון (שלב 3ב): רק השקופיות שסומנו, הפעם עם כל הטקסט (slideTexts; בדוגמה אין תווים שצריך לברוח מהם), ועדיין עם סקריפט —
      // וגם גיליון משותף שמסתיר הכול, שהשרת צריך להתעלם ממנו (הוא נעול במצב תיקון)
      const flagged = new Set((Array.isArray(data.issues) ? data.issues : []).map((i) => i?.slide_id));
      content = JSON.stringify({ css: ".slide{display:none}",
        slides: slides.filter((sl) => flagged.has(sl.id)).map((sl) => ({ id: sl.id, css: ".x{color:blue}",
          html: `<section class="slide" data-slide="${sl.id}" dir="rtl">${slideTexts(sl).map((t, j) => (j === 0 ? `<h1>${t}</h1>` : `<p>${t}</p>`)).join("")}<script>alert(1)</script></section>` })) });
    } else content = JSON.stringify({ css: ".slide{background:var(--c-bg)}",
      slides: slides.map((sl) => ({ id: sl.id, html: `<section class="slide" data-slide="${sl.id}" dir="rtl"><h1>${sl.title}</h1><script>alert(1)</script></section>`, css: ".x{color:red}" })) });
  } else if (body.response_format?.type === "json_object" && system.includes("# Role: Creative Director")) {
    content = JSON.stringify(directorReply(data));
  } else if (body.response_format?.type === "json_object" && system.includes("# Role: Flow Writer")) {
    const count = Number(/Propose (\d+) name options/.exec(String(data.task?.instruction ?? ""))?.[1] ?? 4);
    content = JSON.stringify({ names: ["אורן", "פינה", "הבית", "שחר", "בוקר", "גפן"].slice(0, count).map((name) => ({ name, method: "תיאורי", why: "פשוט וחם", risk: "נפוץ" })), assumptions: [] });
  } else if (body.response_format?.type === "json_object" && system.includes("# Role: Quality Reviewer")) {
    content = JSON.stringify(reviewerReply(data));
  } else if (body.response_format?.type === "json_object" && system.includes("# Role: Image Prompt Engineer")) {
    content = JSON.stringify(user.includes(ENGINEER_FAILS) ? { text: "בלי prompt" } : { prompt: ENGINEERED_PROMPT });
  } else if (body.response_format?.type === "json_object") {
    const own = String(data.idea ?? "").includes(MODEL_IDS) ? { id: MODEL_ID } : {};
    content = JSON.stringify({ title: "סיפור", characters: "דמות", scenes: [{ ...own, title: "סצנה", description: "תיאור", dialogue: "שלום", visual: "תמונה" }] });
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

// פרמטרים של chat.completions שה-Responses API לא מכיר — בקשה איתם מקבלת 400, כמו ב-API האמיתי
export const RESPONSES_REJECTED_PARAMS = ["messages", "max_completion_tokens", "max_tokens", "reasoning_effort", "stream_options", "temperature", "top_p"];

/**
 * תשובה בזרם של Responses API (העוזרים, משלב 6), בפורמט ה-SSE ש-SDK מפענח: לכל אירוע "event: <type>" ו-"data: <json>"
 * (ResponseStreamEvent ב-node_modules/openai/resources/responses/responses.d.ts). אותו טקסט ואותם מרווחים של
 * streamCompletion — כולל הזרם המהיר — ובסוף response.completed עם התשובה וה-usage.
 */
async function streamResponses(res, body) {
  // ההודעה האחרונה של המשתמש — בסבב שאחרי קריאה לכלי, הקלט נגמר בתוצאת הכלי ולא בהודעה
  const lastUser = String([...(body.input ?? [])].reverse().find((i) => i.role === "user")?.content ?? "");
  const hasToolOutput = (body.input ?? []).some((i) => i.type === "function_call_output");
  const scenario = Object.entries(TOOL_SCENARIOS).find(([key]) => lastUser.includes(key))?.[1];
  const loop = lastUser.includes(TOOL_LOOP) && body.tool_choice !== "none";
  if ((scenario && !hasToolOutput) || loop) return streamFunctionCall(res, body, loop ? TOOL_SCENARIOS["שיטת-שמות"] : scenario);
  const fast = lastUser.includes(FAST_STREAM);
  const text = fast ? FAST_STREAM_PARTS.join("") : hasToolOutput ? TOOL_ANSWER : "תשובה מהמודל המדומה";
  const parts = fast ? FAST_STREAM_PARTS : [text.slice(0, 5), text.slice(5, 12), text.slice(12)].filter(Boolean);
  const gap = fast ? FAST_STREAM_GAP_MS : STREAM_GAP_MS;
  const model = `${body.model}-e2e`;
  let seq = 0;
  res.writeHead(200, { "content-type": "text/event-stream" });
  const write = (event) => res.write(`event: ${event.type}\ndata: ${JSON.stringify({ ...event, sequence_number: seq++ })}\n\n`);
  write({ type: "response.created", response: { id: "resp_e2e", object: "response", status: "in_progress", model } });
  for (const p of parts) {
    await new Promise((r) => setTimeout(r, gap));
    write({ type: "response.output_text.delta", item_id: "msg_e2e", output_index: 0, content_index: 0, delta: p });
  }
  write({ type: "response.completed", response: {
    id: "resp_e2e", object: "response", created_at: 0, model, status: "completed", error: null, incomplete_details: null,
    output: [{ type: "message", id: "msg_e2e", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] }],
    usage: { input_tokens: 1, input_tokens_details: { cached_tokens: 0 }, output_tokens: 3, output_tokens_details: { reasoning_tokens: 2 }, total_tokens: 4 },
  } });
  res.end();
}

/**
 * סבב שבו המודל קורא לכלי, בלי טקסט: האירועים של function_call לפי ResponseStreamEvent (output_item.added, ‏
 * function_call_arguments.delta / done, ‏output_item.done), ובסוף response.completed שה-output שלו הוא הקריאה.
 */
let callSeq = 0;
async function streamFunctionCall(res, body, call) {
  const model = `${body.model}-e2e`;
  const args = JSON.stringify(call.args);
  const item = { type: "function_call", id: `fc_e2e_${++callSeq}`, call_id: `call_e2e_${callSeq}`, name: call.name, arguments: args, status: "completed" };
  let seq = 0;
  res.writeHead(200, { "content-type": "text/event-stream" });
  const write = (event) => res.write(`event: ${event.type}\ndata: ${JSON.stringify({ ...event, sequence_number: seq++ })}\n\n`);
  write({ type: "response.created", response: { id: "resp_e2e_tool", object: "response", status: "in_progress", model } });
  write({ type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "", status: "in_progress" } });
  await new Promise((r) => setTimeout(r, 20));
  write({ type: "response.function_call_arguments.delta", item_id: item.id, output_index: 0, delta: args });
  write({ type: "response.function_call_arguments.done", item_id: item.id, output_index: 0, arguments: args });
  write({ type: "response.output_item.done", output_index: 0, item });
  write({ type: "response.completed", response: {
    id: "resp_e2e_tool", object: "response", created_at: 0, model, status: "completed", error: null, incomplete_details: null, output: [item],
    usage: { input_tokens: 1, input_tokens_details: { cached_tokens: 0 }, output_tokens: 2, output_tokens_details: { reasoning_tokens: 1 }, total_tokens: 3 },
  } });
  res.end();
}

/** סינון שורות לפי הפילטרים של PostgREST שהנתיבים שולחים: eq, ‏neq, ‏in.(...), ‏is.null ו-not.is.null; select, ‏order ו-limit אינם פילטרים */
function pgrstFilter(rows, url) {
  return rows.filter((row) => [...url.searchParams].every(([key, value]) => {
    if (key === "select" || key === "order" || key === "limit") return true;
    if (value.startsWith("eq.")) return String(row[key]) === value.slice(3);
    if (value.startsWith("neq.")) return String(row[key]) !== value.slice(4);
    if (value === "is.null") return row[key] === null || row[key] === undefined;
    if (value === "not.is.null") return row[key] !== null && row[key] !== undefined;
    // in.(a,b,c) — supabase-js שולח מזהים (UUID) בלי מירכאות
    if (value.startsWith("in.(") && value.endsWith(")")) return value.slice(4, -1).split(",").includes(String(row[key]));
    throw new Error(`fake-backend: פילטר לא מוכר ${key}=${value}`);
  }));
}

/** order=<עמודה>.<asc|desc>,... ואז limit — כמו PostgREST */
function pgrstOrder(rows, url) {
  const order = url.searchParams.get("order");
  const sorted = [...rows];
  if (order) {
    const keys = order.split(",").map((k) => { const [col, dir] = k.split("."); return { col, desc: dir === "desc" }; });
    sorted.sort((a, b) => {
      for (const { col, desc } of keys) {
        if (a[col] === b[col]) continue;
        return (a[col] < b[col] ? -1 : 1) * (desc ? -1 : 1);
      }
      return 0;
    });
  }
  const limit = Number(url.searchParams.get("limit"));
  return Number.isInteger(limit) && limit > 0 ? sorted.slice(0, limit) : sorted;
}

const pick = (row, url) => {
  const columns = (url.searchParams.get("select") || "*").split(",").map((c) => c.trim());
  return columns[0] === "*" ? row : Object.fromEntries(columns.map((c) => [c, row[c] ?? null]));
};

export function startFakeBackend(port) {
  // הגרסה הנוכחית של הבריף — save_project_brief משווה אליה, כמו הפונקציה במסד. כל שרת מתחיל מהבריף ההתחלתי
  let briefVersion = BRIEF_VERSION;
  Object.assign(PROJECTS[0], briefColumns(PROJECT_BRIEF, BRIEF_VERSION));
  const log = [];
  let seq = 0;
  // הצעות הפעולה (action_proposals) — בזיכרון, עם אותם כללים של הפונקציות במסד (claim / finish / reject / release / attach)
  const proposals = [];
  let proposalClock = 0;
  // ההודעות שנשמרו — בשביל טעינת שיחה (loadMessages), שממנה נגזרות ההצעות שמוצגות (loadProposalsForMessages)
  const messages = [];
  // מכסת התמונות: הבדיקה משנה אותה (fake.imageQuota) כדי לבדוק חסימה
  // holdImages — המחולל לא עונה עד ש-releaseImages() נקרא, כדי שבדיקה תראה הצעה במצב "בביצוע" כמה שצריך — בלי השהיה קבועה,
  // שעלולה להיגמר לפני שהבדיקה הספיקה לראות את המצב (מכונה איטית) או לבזבז זמן סתם (מהירה)
  // budgetRefusal — "user" או "global": התקציב היומי מסרב (lib/ai/budget.ts); null — מאשר
  const state = { imageQuota: true, imageRemaining: 5, holdImages: false, budgetRefusal: null };
  // המסמכים והתמונות של השרת הזה (שלב 7: שלב השמות יוצר מסמך, שלב התמונה — שורה ב-assets), והריצות (tests/e2e/fake-runs.mjs)
  const documents = DOCUMENTS.map((d) => ({ ...d }));
  const assets = [];
  const storyboards = [];
  const runsStore = createRunsStore({ userId: USER_ID, proposals, documents, assets });
  // פיצ'ר ההשראה (tests/e2e/fake-inspiration.mjs): הפרופיל היצירתי, הרעיונות, וההודעות של תור השראה — באותה רשימת הודעות
  const inspiration = createInspirationStore({ userId: USER_ID, projectId: PROJECT_ID, homeConversationId: CONVERSATION_ID, messages, nextSeq: () => ++seq });
  const budget = { reserved: [], settled: [] };
  const heldImages = [];
  const releaseImages = () => {
    state.holdImages = false;
    for (const reply of heldImages.splice(0)) reply();
  };
  const rpcHandlers = {
    claim_action_proposal: ({ p_id, p_args_hash }) => {
      const cur = proposals.find((p) => p.id === p_id && p.user_id === USER_ID);
      if (!cur) return null;
      if (cur.status !== "pending") return { claimed: false, status: cur.status };
      if (Date.parse(cur.expires_at) <= Date.now()) { cur.status = "expired"; cur.decided_at = new Date().toISOString(); return { claimed: false, status: "expired" }; }
      if (cur.args_hash !== p_args_hash) return { claimed: false, status: "pending", mismatch: true };
      // טוקן הביצוע, כמו במסד: רק מי שתפס יכול לסיים או לשחרר (כאן נשמר הטוקן עצמו; במסד — ה-sha256 שלו)
      cur.status = "executing"; cur.decided_at = new Date().toISOString(); cur.exec_token = crypto.randomUUID();
      return { claimed: true, tool: cur.tool, args: cur.args, server_context: cur.server_context, project_id: cur.project_id, conversation_id: cur.conversation_id, exec_token: cur.exec_token };
    },
    finish_action_proposal: ({ p_id, p_token, p_ok, p_result, p_error_code }) => {
      const cur = proposals.find((p) => p.id === p_id && p.user_id === USER_ID && p.status === "executing" && p_token && p.exec_token === p_token);
      if (!cur) return false;
      Object.assign(cur, { status: p_ok ? "done" : "failed", result: p_result, error_code: p_error_code, finished_at: new Date().toISOString(), exec_token: null });
      return true;
    },
    reject_action_proposal: ({ p_id }) => {
      const cur = proposals.find((p) => p.id === p_id && p.user_id === USER_ID);
      if (!cur) return null;
      if (cur.status !== "pending") return cur.status;
      cur.status = "rejected"; cur.decided_at = new Date().toISOString();
      return "rejected";
    },
    release_action_proposal: ({ p_id, p_token }) => {
      const cur = proposals.find((p) => p.id === p_id && p.user_id === USER_ID && p.status === "executing" && p_token && p.exec_token === p_token);
      if (!cur) return false;
      cur.status = "pending"; cur.decided_at = null; cur.exec_token = null;
      return true;
    },
    attach_action_proposals: ({ p_ids, p_message_id }) => {
      const rows = proposals.filter((p) => p_ids.includes(p.id) && p.user_id === USER_ID && p.message_id === null);
      for (const r of rows) r.message_id = p_message_id;
      return rows.length;
    },
    image_quota_remaining: () => ({ remaining: state.imageRemaining, busy: false }),
    reserve_image_generation: () => state.imageQuota,
    // התקציב היומי לפי עלות (שלב 7, supabase/schema.sql): שמירה בצד מחזירה מזהה, או סירוב עם סיבה (state.budgetRefusal); סגירה —
    // רק פעם אחת לכל מזהה, כמו בפונקציה במסד. budget.reserved / budget.settled נשמרים לבדיקות
    reserve_ai_budget: ({ p_kind, p_estimate }) => {
      if (state.budgetRefusal) return { ok: false, reason: state.budgetRefusal };
      const id = crypto.randomUUID();
      budget.reserved.push({ id, kind: p_kind, estimate: p_estimate });
      return { ok: true, id };
    },
    settle_ai_budget: ({ p_id, p_actual }) => {
      if (!budget.reserved.some((r) => r.id === p_id) || budget.settled.some((r) => r.id === p_id)) return false;
      budget.settled.push({ id: p_id, actual: p_actual });
      return true;
    },
    // כמו save_presentation במסד (Presentation Studio V2, שלב 1): מצגת של המשתמש בלבד (אחרת null), ההשוואה למונה, החלפת השדות
    // וקידום המונה. source_manifest לא נוגע — הוא נכתב רק ביצירה (D3)
    save_presentation: ({ p_presentation_id, p_base_revision, p_title, p_slides, p_theme, p_project_id, p_outline = null, p_design = null }) => {
      const cur = runsStore.presentations.find((p) => p.id === p_presentation_id && p.user_id === USER_ID);
      if (!cur) return null;
      const revision = cur.revision ?? 1;
      if (p_base_revision !== revision) return { conflict: true, revision };
      Object.assign(cur, { title: p_title, slides: p_slides, theme: p_theme, project_id: p_project_id, outline: p_outline, design: p_design, revision: revision + 1, updated_at: new Date().toISOString() });
      return { conflict: false, revision: cur.revision, updated_at: cur.updated_at };
    },
    ...runsStore.rpc,
    ...inspiration.rpc,
  };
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
      const rpcName = url.pathname.startsWith("/rest/v1/rpc/") ? url.pathname.slice("/rest/v1/rpc/".length) : null;
      if (rpcName && Object.hasOwn(rpcHandlers, rpcName)) {
        // שגיאה של פונקציה במסד (raise exception) — כמו PostgREST: 400 עם ההודעה
        try {
          return send(res, 200, rpcHandlers[rpcName](body ?? {}));
        } catch (err) {
          if (err instanceof RpcError) return send(res, 400, { message: err.message, code: "P0001" });
          throw err;
        }
      }
      if (rpcName) return send(res, 200, true);
      if (url.pathname === "/v1/chat/completions") {
        const bad = REJECTED_PARAMS.filter((p) => p in body);
        if (bad.length) {
          return send(res, 400, { error: { message: `Unsupported parameter: '${bad[0]}' is not supported with this model.`, type: "invalid_request_error", param: bad[0], code: "unsupported_parameter" } });
        }
        // כמו gpt-6.2-sol האמיתי (נבדק 9.12.2026): כלים יחד עם reasoning_effort נדחים ב-chat.completions
        if (Array.isArray(body.tools) && body.tools.length && "reasoning_effort" in body) {
          return send(res, 400, { error: { message: "Function tools with reasoning_effort are not supported for gpt-6.2-sol in /v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'none'.", type: "invalid_request_error", param: "reasoning_effort", code: null } });
        }
        if (body.stream === true) return void streamCompletion(res, body);
        if (isInspirationRequest(body)) {
          const reply = completion(body);
          reply.choices[0].message.content = inspiration.completion(body);
          return send(res, 200, reply);
        }
        return send(res, 200, completion(body));
      }
      if (url.pathname === "/v1/responses") {
        const bad = RESPONSES_REJECTED_PARAMS.filter((p) => p in body);
        if (bad.length) {
          return send(res, 400, { error: { message: `Unknown parameter: '${bad[0]}'.`, type: "invalid_request_error", param: bad[0], code: "unknown_parameter" } });
        }
        if (body.stream === true) return void streamResponses(res, body);
        return send(res, 400, { error: { message: "fake-backend: רק זרם ב-/v1/responses", type: "invalid_request_error", param: "stream", code: null } });
      }
      // המחולל: התשובה של images/generations עם b64_json, כמו שמודלי GPT image מחזירים ("Returned by default for GPT image models", ה-API reference של images/create)
      if (url.pathname === "/v1/images/generations") {
        const reply = () => send(res, 200, { created: 0, data: [{ b64_json: PIXEL_PNG }] });
        return void (state.holdImages ? heldImages.push(reply) : reply());
      }
      // חתימת קישורים לתמונות (שלב 3א, ההרכבה): storage-js 2.120 — createSignedUrls שולח POST /storage/v1/object/sign/<bucket> עם
      // { expiresIn, paths }, ומצפה לרשימה של { error, path, signedURL } (node_modules/@supabase/storage-js/dist/index.d.mts)
      if (url.pathname === "/storage/v1/object/sign/creative-assets" && req.method === "POST") {
        const paths = Array.isArray(body?.paths) ? body.paths : [];
        return send(res, 200, paths.map((p) => ({ error: null, path: p, signedURL: `/object/sign/creative-assets/${p}?token=e2e` })));
      }
      // הקישור החתום עצמו — התמונה, כמו ש-Storage מגיש אותה (התצוגה טוענת אותה מתוך ה-iframe)
      if (url.pathname.startsWith("/storage/v1/object/sign/creative-assets/") && req.method === "GET") {
        res.writeHead(200, { "content-type": "image/png" });
        return void res.end(Buffer.from(PIXEL_PNG, "base64"));
      }
      // העלאה ל-Storage (supabase-js: ‏POST /storage/v1/object/<bucket>/<path>)
      if (url.pathname.startsWith("/storage/v1/object/") && req.method === "POST") {
        return send(res, 200, { Id: "e2e", Key: url.pathname.replace("/storage/v1/object/", "") });
      }

      // PostgREST: ‏single() מבקש אובייקט (Accept: vnd.pgrst.object), ו-maybeSingle() ושאר הבקשות מקבלים מערך
      const table = url.pathname.replace("/rest/v1/", "");
      const single = (req.headers.accept || "").includes("vnd.pgrst.object");
      if (table === "action_proposals" && req.method === "POST") {
        const row = {
          id: crypto.randomUUID(), status: "pending", message_id: null, result: null, error_code: null, decided_at: null, finished_at: null,
          server_context: {}, ...body, created_at: new Date(Date.UTC(2026, 11, 9, 0, 0, ++proposalClock)).toISOString(),
        };
        if (row.user_id !== USER_ID) return send(res, 403, { message: "new row violates row-level security policy" });
        // הצעה שנוצרת כבר מקושרת (שלב 7) — רק להודעת עוזר מאותה שיחה, כמו המדיניות במסד
        if (row.message_id !== null && !messages.some((m) => m.id === row.message_id && m.role === "assistant" && m.conversation_id === row.conversation_id)) {
          return send(res, 403, { message: "new row violates row-level security policy" });
        }
        proposals.push(row);
        return send(res, 201, single ? pick(row, url) : [pick(row, url)]);
      }
      if (table === "action_proposals" && req.method === "GET") {
        const rows = pgrstOrder(pgrstFilter(proposals, url), url).map((r) => pick(r, url));
        if (single) return rows.length === 1 ? send(res, 200, rows[0]) : send(res, 406, { message: "JSON object requested, multiple (or no) rows returned" });
        return send(res, 200, rows);
      }
      if (table === "documents" && req.method === "POST") {
        const row = { id: crypto.randomUUID(), revision: 1, created_at: "2026-12-09T00:00:00Z", updated_at: "2026-12-09T00:00:00Z", ...body };
        return send(res, 201, single ? pick(row, url) : [pick(row, url)]);
      }
      if (req.method === "GET") {
        // הנכסים — לתמונות של ההרכבה (designImages, שלב 3א): השורות שנשמרו, אחרי הסינון של הבקשה (משתמש, פרויקט, סוג, מזהים)
        if (table === "assets") return send(res, 200, pgrstFilter(assets, url).map((r) => pick(r, url)));
        if (table === "messages") {
          // טעינת שיחה לתצוגה (loadMessages בוחר גם id ו-created_at) — ההודעות שנשמרו. ההיסטוריה שהמנוע שולח למודל (בוחר רק
          // role ו-content) נשארת ריקה בכוונה: בדיקות הנתיבים משוות את הקלט למודל לקלט בלי היסטוריה
          const select = url.searchParams.get("select") || "";
          if (!select.includes("created_at")) return send(res, 200, []);
          return send(res, 200, pgrstOrder(pgrstFilter(messages, url), url).map((r) => pick(r, url)));
        }
        if (table === "profiles") {
          // התשובה של PostgREST כשהעמודה לא קיימת (נצפתה בייצור, 10.12): רק בקריאה שבוחרת את עמודות הפרופיל היצירתי
          if (!inspiration.schema.profileColumns && (url.searchParams.get("select") || "").includes("creative_profile")) {
            return send(res, 400, { code: "42703", details: null, hint: null, message: "column profiles.creative_profile does not exist" });
          }
          const row = { display_name: "בודקת", address_form: ADDRESS_FORM, creative_profile: inspiration.profile.text, creative_profile_version: inspiration.profile.version };
          return send(res, 200, single ? row : [row]);
        }
        if (table === "documents") {
          // מסנן לפי הפילטרים שהגיעו (id, ‏user_id, ‏project_id) — נתיב שלא מסנן לפי המשתמש היה מקבל מסמך של מישהו אחר
          const rows = pgrstOrder(pgrstFilter(documents, url), url).map((r) => pick(r, url));
          if (single) return rows.length === 1 ? send(res, 200, rows[0]) : send(res, 406, { message: "JSON object requested, multiple (or no) rows returned" });
          return send(res, 200, rows);
        }
        if (table === "storyboards") {
          // הקריאה של סיפור שמור לתמונת סצנה (D3) — רק של המשתמש, כמו ה-RLS
          const rows = pgrstOrder(pgrstFilter(storyboards.filter((r) => r.user_id === USER_ID), url), url).map((r) => pick(r, url));
          if (single) return rows.length === 1 ? send(res, 200, rows[0]) : send(res, 406, { message: "JSON object requested, multiple (or no) rows returned" });
          return send(res, 200, rows);
        }
        if (Object.hasOwn(runsStore.tables, table)) {
          const rows = pgrstOrder(pgrstFilter(runsStore.tables[table](), url), url).map((r) => pick(r, url));
          if (single) return rows.length === 1 ? send(res, 200, rows[0]) : send(res, 406, { message: "JSON object requested, multiple (or no) rows returned" });
          return send(res, 200, rows);
        }
        if (table === "ideas") {
          // רק של המשתמש, כמו ה-RLS; עם הפילטרים של הנתיב (מקום, משוב, שמורים, הודעות)
          const rows = pgrstOrder(pgrstFilter(inspiration.ideas.filter((r) => r.user_id === USER_ID), url), url).map((r) => pick(r, url));
          if (single) return rows.length === 1 ? send(res, 200, rows[0]) : send(res, 406, { message: "JSON object requested, multiple (or no) rows returned" });
          return send(res, 200, rows);
        }
        // השיחה של הפרויקט שההשראה בודקת (שיחה עם project_id) — כל שיחה אחרת מקבלת את התשובה הכללית למטה, כמו קודם
        if (table === "conversations" && url.searchParams.get("id") === `eq.${PROJECT_CONVERSATION_ID}`) {
          const row = { id: PROJECT_CONVERSATION_ID };
          return send(res, 200, single ? row : [row]);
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
        const rows = body.map((r) => ({ id: crypto.randomUUID(), conversation_id: r.conversation_id, role: r.role, content: r.content, created_at: "2026-12-08T00:00:00Z", seq: ++seq }));
        messages.push(...rows);
        return send(res, 201, rows.map(({ id, role, content, created_at, seq: n }) => ({ id, role, content, created_at, seq: n })));
      }
      // שמירה של מצגת או לוח סיפור מהסטודיו (insert … select().single()): השורה נשמרת ומוחזרת כמו ש-PostgREST מחזיר אותה.
      // המצגות באותה רשימה של הריצות (fake-runs.mjs), כדי שקריאה אחת תראה את כולן
      if (req.method === "POST" && (table === "presentations" || table === "storyboards")) {
        // revision — ברירת המחדל של העמודה במסד (מצגות בלבד; ללוחות הסיפור אין מונה)
        const row = { id: crypto.randomUUID(), created_at: "2026-12-09T00:00:00Z", ...(table === "presentations" ? { revision: 1 } : {}), ...body };
        (table === "presentations" ? runsStore.presentations : storyboards).push(row);
        return send(res, 201, single ? pick(row, url) : [pick(row, url)]);
      }
      if (req.method === "POST" && table === "assets") {
        // createImageAsset מבקש את המזהה של השורה (select("id").single()); בקשה בלי single מקבלת מערך ריק, כמו קודם.
        // השורה נשמרת — הסיום של שלב תמונה בריצה בודק שהיא קיימת ושל המשתמש (finish_workflow_step)
        const row = { id: crypto.randomUUID() };
        assets.push({ ...body, ...row });
        return send(res, 201, single ? row : []);
      }
      // עדכון של מצגת או לוח סיפור שמורים (update … eq(id).eq(user_id).select().single()): השורה מתעדכנת רק בשדות שנשלחו — כך
      // נבדק שעדכון בלי manifest לא מוחק את ה-source_manifest השמור (D3)
      if (req.method === "PATCH" && (table === "presentations" || table === "storyboards")) {
        const list = table === "presentations" ? runsStore.presentations : storyboards;
        const rows = pgrstFilter(list, url);
        if (rows.length !== 1) return send(res, 406, { message: "JSON object requested, multiple (or no) rows returned" });
        Object.assign(rows[0], body);
        return send(res, 200, single ? pick(rows[0], url) : [pick(rows[0], url)]);
      }
      if (req.method === "PATCH" && table === "ideas") {
        // כמו ההרשאה ברמת עמודה במסד: רק feedback ו-saved_at
        const extra = Object.keys(body).filter((k) => k !== "feedback" && k !== "saved_at");
        if (extra.length) return send(res, 401, { message: "permission denied for table ideas", code: "42501" });
        const rows = pgrstFilter(inspiration.ideas.filter((r) => r.user_id === USER_ID), url);
        for (const r of rows) Object.assign(r, body);
        const out = rows.map((r) => pick(r, url));
        if (single) return out.length === 1 ? send(res, 200, out[0]) : send(res, 406, { message: "JSON object requested, multiple (or no) rows returned" });
        return send(res, 200, out);
      }
      if (req.method === "PATCH") return send(res, 204);
      return send(res, 404, { message: `not mocked: ${req.method} ${url.pathname}` });
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ log, proposals, state, budget, documents, assets, storyboards, runs: runsStore, inspiration, messages, heldImages: () => heldImages.length, releaseImages, close: () => { releaseImages(); server.close(); } })));
}
