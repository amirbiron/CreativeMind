/*
 * שלב 7 מקצה לקצה: מהשיחה בפרויקט עד ריצה שהסתיימה — שרת Next אמיתי מול השרת המדומה (tests/e2e/fake-backend.mjs, והריצות ב-
 * tests/e2e/fake-runs.mjs). העוזר קורא ל-propose_plan, המשתמש מאשר, ה-Creative Director המדומה בונה תוכנית, הצעת run_workflow מגיעה
 * לכרטיס (next) ונשמרת מקושרת לאותה הודעה, האישור שלה יוצר ריצה, והדף מקדם אותה דרך app/api/runs/[id]: שמות ← בחירה ← מצגת ← שתי
 * תמונות ← ביקורת, ובתרחיש המחמיר גם סבב תיקון. ובנוסף: מצגת ממסמך, חסר מידע, עצירה, ניסיון חוזר אחרי כשל, ובידוד.
 *
 * הרצה — כמו tests/e2e/ai-routes.e2e.mjs (build עם ה-URL המדומה, next start, ואז):
 *     BASE=http://127.0.0.1:3100 node tests/e2e/runs.e2e.mjs
 *
 * מה שלא נבדק כאן: הסמנטיקה של הפונקציות במסד מול Postgres (tests/db/runs.sql.mjs ו-runs-concurrency.mjs), lease שפג באמצע שלב
 * (שם, עם זמן אמיתי), והמודל האמיתי (ערכת הבדיקות).
 */
import { BUDGET_MESSAGES } from "../../lib/ai/budget-messages.ts";
import { parseChatEvent } from "../../lib/ai/chat-events.ts";
import { STEP_LABELS } from "../../lib/runs/plan.ts";
import { RUN_SKIP_MESSAGES } from "../../lib/runs/steps.ts";
import { contentHash } from "../../lib/provenance/build.ts";
import { CONVERSATION_ID, DOCUMENT_ID, FIXED_DECK_TITLE, PROJECT, PROJECT_ID, USER_ID, startFakeBackend } from "./fake-backend.mjs";

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const FAKE_PORT = Number(process.env.FAKE_PORT || 54399);
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

// עוגיית הסשן — כמו ב-tests/e2e/ai-routes.e2e.mjs
const b64url = (s) => Buffer.from(s).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const accessToken = [b64url(JSON.stringify({ alg: "HS256", typ: "JWT" })), b64url(JSON.stringify({ sub: USER_ID, exp: now + 3600, role: "authenticated", aud: "authenticated" })), "e2e"].join(".");
const session = { access_token: accessToken, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "e2e", user: { id: USER_ID, aud: "authenticated", role: "authenticated" } };
const cookie = "sb-127-auth-token=base64-" + b64url(JSON.stringify(session));
const RANDOM_ID = "abababab-abab-4bab-8bab-abababababab";

async function readStream(res) {
  const events = [];
  let buffer = "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop();
    for (const line of lines) { const e = parseChatEvent(line); if (e) events.push(e); }
    if (done) break;
  }
  return events;
}

const json = async (res) => ({ status: res.status, data: await res.json().catch(() => ({})) });
const post = (path, body, headers = { cookie }) => fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }).then(json);
const get = (path, headers = { cookie }) => fetch(BASE + path, { headers }).then(json);

/** תור בשיחה של הפרויקט; מחזיר את ההצעות שהגיעו בזרם */
async function turn(prompt) {
  const res = await fetch(BASE + `/api/workspace/${PROJECT_ID}`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ action: "send", conversationId: CONVERSATION_ID, prompt }) });
  const events = await readStream(res);
  const completed = events.at(-1);
  return { status: res.status, completed, proposals: completed?.type === "completed" ? completed.proposals : [] };
}

const approve = (p) => post(`/api/proposals/${p.id}`, { action: "approve", argsHash: p.argsHash });
const advance = (id) => post(`/api/runs/${id}`, { action: "advance" });
const step = (run, key) => run?.steps?.find((s) => s.key === key);

/** מקדם עד שהריצה עוצרת (בחירה, סיום, כשל, עצירה) — עד max צעדים */
async function drive(id, max = 12) {
  const outcomes = [];
  let last = null;
  for (let i = 0; i < max; i++) {
    last = await advance(id);
    const status = last.data.outcome?.status;
    outcomes.push(status === "ran" ? `ran:${last.data.outcome.key}` : status);
    if (status !== "ran" && status !== "lease_lost") break;
  }
  return { outcomes, run: last?.data.run, last };
}

/** מהשיחה ועד ריצה: propose_plan ← אישור ← הצעת run_workflow (next) ← אישור. מחזיר את מה שקרה בכל שלב */
async function planAndRun(fake, scenario) {
  const t = await turn(`בואי נעבוד: ${scenario}`);
  const plan = t.proposals.find((p) => p.tool === "propose_plan");
  const from = fake.log.length;
  const approved = await approve(plan);
  const directorCalls = fake.log.slice(from).filter((c) => c.path === "/v1/chat/completions" && String(c.body?.messages?.[0]?.content).includes("# Role: Creative Director"));
  const next = approved.data.next;
  const started = next ? await approve(next) : null;
  const runId = started?.data.proposal?.url?.split("/").pop();
  return { t, plan, approved, next, started, runId, directorCalls };
}

async function launchFlow(fake) {
  // ---------- בלי סשן ----------
  ok((await get(`/api/runs/${RANDOM_ID}`, {})).status === 401, "בלי סשן: GET ריצה — 401");
  ok((await post(`/api/runs/${RANDOM_ID}`, { action: "advance" }, {})).status === 401, "בלי סשן: advance — 401");
  ok((await get("/api/runs", {})).status === 401, "בלי סשן: רשימת הריצות — 401");

  const budgetFrom = fake.budget.reserved.length;
  const flow = await planAndRun(fake, "הצעת-תוכנית");
  const { plan, approved, next, started, runId } = flow;

  // ---------- propose_plan ----------
  ok(flow.t.status === 200 && plan?.level === "click" && plan.status === "pending" && plan.messageId, `propose_plan: הצעה בלחיצה אחת, מקושרת להודעה (${JSON.stringify(plan)?.slice(0, 100)})`);
  ok(approved.status === 200 && approved.data.proposal?.status === "done" && approved.data.proposal.planStatus === "ready", `propose_plan: בוצע, והתוכנית מוכנה (${approved.status}, ${approved.data.proposal?.planStatus})`);
  const director = flow.directorCalls[0]?.body;
  const directorData = director ? JSON.parse(director.messages[1].content) : {};
  ok(flow.directorCalls.length === 1 && directorData.goal === "השקה של בית קפה שכונתי" && JSON.stringify(directorData.documents) === JSON.stringify([{ id: DOCUMENT_ID, title: "תוכנית עסקית" }]),
    "propose_plan: ה-Director קיבל את המטרה מההצעה ואת המסמכים של הפרויקט");
  ok(director?.response_format?.type === "json_object", "propose_plan: ה-Director במצב JSON");

  // ---------- run_workflow: הכרטיס הבא ----------
  ok(next?.tool === "run_workflow" && next.level === "explicit" && next.status === "pending" && next.messageId === plan.messageId && approved.data.proposal.nextProposalId === next.id,
    `run_workflow: ההצעה הבאה חזרה בתשובה (next), באותה הודעה, עם אישור מפורש (${next?.messageId === plan?.messageId})`);
  const details = Object.fromEntries((next?.details ?? []).map((d) => [d.label, d.value]));
  ok(details["תבנית"] === "השקה: שמות, מצגת ותמונות" && details["שלבים"]?.startsWith("שמות ← מצגת ← תמונה ראשונה ← תמונה שנייה ← ביקורת") && /^עד \d+% מהתקציב היומי$/.test(details["עלות משוערת"] ?? ""),
    `run_workflow: הכרטיס מציג את התבנית, השלבים והערכת העלות (${details["עלות משוערת"]})`);
  const stored = fake.proposals.find((p) => p.id === next?.id);
  ok(stored?.message_id === plan.messageId && stored.args.goal === "השקה של בית קפה שכונתי", "run_workflow: נשמר במסד כבר מקושר להודעה, עם המטרה מההצעה");
  ok(!fake.log.some((c) => c.path === "/rest/v1/rpc/attach_action_proposals" && c.body?.p_ids?.includes(next?.id)), "run_workflow: בלי כתיבה שנייה לקישור");
  const reloaded = await post(`/api/workspace/${PROJECT_ID}`, { action: "load", conversationId: CONVERSATION_ID });
  ok(reloaded.data.proposals?.some((p) => p.id === next?.id && p.messageId === plan.messageId), "run_workflow: מופיע גם אחרי טעינה מחדש של השיחה");
  const polled = await get(`/api/proposals/${plan.id}`);
  ok(polled.data.next?.id === next?.id, "GET הצעה: propose_plan שבוצע מחזיר גם את ההצעה הבאה (לכרטיס שאושר בלשונית אחרת)");

  // ---------- יצירת הריצה ----------
  ok(started?.status === 200 && started.data.proposal?.status === "done" && /^\/runs\/[0-9a-f-]{36}$/.test(started.data.proposal.url ?? ""), `run_workflow: בוצע, והקישור לעמוד הריצה (${started?.data.proposal?.url})`);
  const created = fake.runs.runs.find((r) => r.id === runId);
  ok(created?.project_id === PROJECT_ID && created.proposal_id === next?.id && fake.runs.steps.filter((s) => s.run_id === runId).length === 7, "הריצה נוצרה בפרויקט, מההצעה, עם שבעה שלבים");
  const again = await approve(next);
  ok(again.status === 409 && fake.runs.runs.filter((r) => r.proposal_id === next.id).length === 1, "אישור שני של אותה הצעה — 409, ובלי ריצה שנייה");

  // ---------- GET הריצה: שדות מפורשים בלבד ----------
  const first = await get(`/api/runs/${runId}`);
  const raw = JSON.stringify(first.data);
  ok(first.status === 200 && first.data.run?.status === "queued" && first.data.run.steps.length === 7, `GET ריצה: queued, שבעה שלבים (${first.data.run?.status})`);
  ok(first.data.run?.steps.map((s) => s.label).join(",") === ["names", "deck", "image_1", "image_2", "review", "fix", "review_2"].map((k) => STEP_LABELS[k]).join(","), "GET ריצה: התוויות בסדר של התבנית");
  ok(!/lease|prompt_versions|"input"|user_id|proposal_id/.test(raw), "GET ריצה: בלי lease, בלי prompt_versions, בלי input ובלי מזהי משתמש והצעה (K6)");
  ok(first.data.run?.steps.filter((s) => s.conditional).map((s) => s.key).join(",") === "fix,review_2", "GET ריצה: סבב התיקון מסומן כמותנה");

  // ---------- שמות ← עצירה ----------
  const names = await advance(runId);
  const namesStep = step(names.data.run, "names");
  ok(names.status === 200 && names.data.outcome?.status === "ran" && names.data.outcome.ok === true && names.data.run.status === "awaiting_approval", `שמות: רץ, והריצה מחכה לבחירה (${names.data.run?.status})`);
  ok(namesStep?.names?.length === 4 && namesStep.artifact?.type === "document" && namesStep.artifact.url.startsWith("/documents/"), "שמות: ארבע הצעות, ומסמך בפרויקט עם קישור");
  ok(fake.documents.some((d) => d.title === `שמות: ${PROJECT.title}` && d.project_id === PROJECT_ID), "שמות: המסמך נשמר בפרויקט");
  ok((await advance(runId)).data.outcome?.status === "awaiting_approval", "בזמן העצירה advance לא מריץ כלום");

  // ---------- הבחירה ----------
  const deckStep = step(names.data.run, "deck");
  ok((await post(`/api/runs/${runId}`, { action: "choose", stepId: namesStep.id, name: "   " })).status === 400, "בחירה ריקה — 400");
  ok((await post(`/api/runs/${runId}`, { action: "choose", stepId: namesStep.id, name: "א".repeat(61) })).status === 400, "שם ארוך מ-60 תווים — 400 (סירוב, לא חיתוך)");
  ok((await post(`/api/runs/${runId}`, { action: "choose", stepId: deckStep.id, name: "פינה" })).status === 400, "בחירה על שלב שאינו שלב השמות — 400");
  ok((await post(`/api/runs/${RANDOM_ID}`, { action: "choose", stepId: namesStep.id, name: "פינה" })).status === 400, "בחירה דרך כתובת של ריצה אחרת — 400");
  const chosen = await post(`/api/runs/${runId}`, { action: "choose", stepId: namesStep.id, name: "  קפה   פינה " });
  ok(chosen.status === 200 && chosen.data.run.status === "running" && step(chosen.data.run, "names").chosenName === "קפה פינה", `בחירה של שם משלי: נשמר מנורמל, והריצה חוזרת לרוץ (${step(chosen.data.run, "names")?.chosenName})`);
  ok((await post(`/api/runs/${runId}`, { action: "choose", stepId: namesStep.id, name: "פינה" })).status === 409, "בחירה שנייה — 409");

  // ---------- עד הסוף ----------
  const logFrom = fake.log.length;
  const rest = await drive(runId);
  ok(rest.outcomes.join(",") === "ran:deck,ran:image_1,ran:image_2,ran:review,succeeded", `הריצה התקדמה: ${rest.outcomes.join(",")}`);
  const deckReq = fake.log.slice(logFrom).find((c) => c.path === "/v1/chat/completions" && String(c.body?.messages?.[0]?.content).includes("# Role: Presentation Architect"));
  const deckData = deckReq ? JSON.parse(deckReq.body.messages[1].content) : {};
  ok(String(deckData.topic).includes("השם שנבחר: קפה פינה") && deckData.count === 3 && deckData.project?.title === PROJECT.title, "מצגת: מהשם שנבחר, במספר השקופיות של התוכנית, עם הפרויקט");
  const finalRun = rest.run;
  ok(finalRun?.status === "succeeded" && step(finalRun, "fix").status === "skipped" && step(finalRun, "review_2").status === "skipped", "הביקורת עברה: סבב התיקון דולג, והריצה הסתיימה");
  ok(step(finalRun, "review").review?.verdict === "pass", "דוח הביקורת מוצג בשלב");
  ok(step(finalRun, "deck").artifact?.url === `/presentations?id=${step(finalRun, "deck").artifact?.id}` && step(finalRun, "image_1").artifact?.url === "/images", "קישורים לתוצרים: המצגת פתוחה בסטודיו, התמונות בגלריה");
  ok(fake.runs.presentations.length === 1 && fake.assets.filter((a) => a.project_id === PROJECT_ID).length === 2, "נשמרו מצגת אחת ושתי תמונות בפרויקט");
  ok(step(finalRun, "deck").warnings.length === 0, "בלי הערות על מספר השקופיות (התבקשו 3, נוצרו 3)");
  const kinds = fake.budget.reserved.slice(budgetFrom).map((r) => r.kind);
  ok(kinds.join(",") === "chat,director,writer,presentation,image,image,review", `התקציב: כל קריאה עברה דרך התקציב היומי, בסוג שלה (${kinds.join(",")})`);
  ok((await advance(runId)).data.outcome?.status === "succeeded", "advance אחרי הסיום — succeeded, בלי שלב נוסף");

  // ---------- הרשימות ----------
  const list = await get(`/api/runs?projectId=${PROJECT_ID}`);
  ok(list.status === 200 && list.data.runs?.[0]?.id === runId && list.data.runs[0].status === "succeeded" && list.data.runs[0].goal === "השקה של בית קפה שכונתי", "רשימת הריצות של הפרויקט — הריצה, עם הסטטוס והמטרה");
  ok((await get("/api/runs")).data.runs?.some((r) => r.id === runId), "רשימת הריצות מכל הפרויקטים");
  ok((await get("/api/runs?projectId=not-a-uuid")).status === 400, "רשימה עם מזהה פרויקט לא תקין — 400");
  ok((await get(`/api/runs/${RANDOM_ID}`)).status === 404 && (await advance(RANDOM_ID)).status === 404, "ריצה שלא קיימת (או של מישהו אחר) — 404");
  return runId;
}

async function strictReviewFlow(fake) {
  const flow = await planAndRun(fake, "תוכנית-מחמירה");
  const runId = flow.runId;
  const first = await drive(runId);
  await post(`/api/runs/${runId}`, { action: "choose", stepId: step(first.run, "names").id, name: "פינה" });
  const from = fake.log.length;
  const rest = await drive(runId);
  ok(rest.outcomes.join(",") === "ran:deck,ran:image_1,ran:image_2,ran:review,ran:fix,ran:review_2,succeeded", `ביקורת מחמירה: סבב תיקון אחד (${rest.outcomes.join(",")})`);
  const fixReq = fake.log.slice(from).filter((c) => c.path === "/v1/chat/completions" && String(c.body?.messages?.[0]?.content).includes("# Role: Presentation Architect"))[1];
  const revise = fixReq ? JSON.parse(fixReq.body.messages[1].content).revise : null;
  ok(revise?.deck?.title === "מצגת" && revise.issues?.some((i) => i.fix === "להוסיף קריאה לפעולה בסוף") && revise.issues.some((i) => i.failed_criterion === "קריאה לפעולה"),
    "תיקון: הכותב קיבל את המצגת, את הבעיה ואת הקריטריון שנכשל");
  const run = rest.run;
  ok(step(run, "fix").artifact?.id === step(run, "deck").artifact?.id && fake.runs.presentations.find((p) => p.id === step(run, "deck").artifact?.id)?.title === FIXED_DECK_TITLE,
    "תיקון: אותה מצגת עודכנה — בלי מצגת שנייה");
  ok(step(run, "review").review?.verdict === "revise" && step(run, "review_2").review?.verdict === "pass", "שני הדוחות מוצגים: הראשון ביקש תיקון, השני עבר");
}

// D6: המצגת נערכה (בסטודיו) אחרי הביקורת — סבב התיקון לא קורא למודל, לא דורס, ומדולג עם הסבר; הביקורת השנייה איתו, והריצה מסתיימת
async function editedAfterReviewFlow(fake) {
  const flow = await planAndRun(fake, "תוכנית-מחמירה");
  const runId = flow.runId;
  const first = await drive(runId);
  await post(`/api/runs/${runId}`, { action: "choose", stepId: step(first.run, "names").id, name: "פינה" });
  const upTo = [];
  for (let i = 0; i < 4; i++) { const r = await advance(runId); upTo.push(r.data.outcome?.status === "ran" ? r.data.outcome.key : r.data.outcome?.status); }
  ok(upTo.join(",") === "deck,image_1,image_2,review", `D6: הריצה עד הביקורת (${upTo.join(",")})`);
  const deckId = step((await get(`/api/runs/${runId}`)).data.run, "deck").artifact?.id;
  const deck = fake.runs.presentations.find((p) => p.id === deckId);
  deck.title = "עריכה ידנית אחרי הביקורת";
  const from = fake.log.length;
  const rest = await drive(runId);
  const architect = fake.log.slice(from).filter((c) => c.path === "/v1/chat/completions" && String(c.body?.messages?.[0]?.content).includes("# Role: Presentation Architect"));
  ok(rest.outcomes.join(",") === "ran:fix,succeeded" && architect.length === 0, `D6: סבב התיקון לא קרא למודל, והריצה הסתיימה (${rest.outcomes.join(",")})`);
  const run = rest.run;
  ok(deck.title === "עריכה ידנית אחרי הביקורת", "D6: העריכה נשארה — התיקון לא דרס אותה");
  ok(step(run, "fix").status === "skipped" && step(run, "fix").skipNote === RUN_SKIP_MESSAGES.deck_changed && step(run, "review_2").status === "skipped" && run.status === "succeeded",
    `D6: התיקון והביקורת השנייה מדולגים עם ההסבר בעמוד הריצה (${step(run, "fix").skipNote})`);
}

async function documentFlow(fake) {
  const flow = await planAndRun(fake, "תוכנית-ממסמך");
  const details = Object.fromEntries((flow.next?.details ?? []).map((d) => [d.label, d.value]));
  ok(details["מסמך המקור"] === "תוכנית עסקית" && details["תבנית"] === "מצגת ממסמך", `מצגת ממסמך: הכרטיס מציג את המסמך (${details["מסמך המקור"]})`);
  const from = fake.log.length;
  const done = await drive(flow.runId);
  ok(done.outcomes.join(",") === "ran:deck,ran:review,succeeded", `מצגת ממסמך: מצגת, ביקורת, סוף (${done.outcomes.join(",")})`);
  const deckReq = fake.log.slice(from).find((c) => c.path === "/v1/chat/completions" && String(c.body?.messages?.[0]?.content).includes("# Role: Presentation Architect"));
  const data = deckReq ? JSON.parse(deckReq.body.messages[1].content) : {};
  ok(data.source_document?.title === "תוכנית עסקית" && data.source_document.content === "בית קפה ברחוב הרצל, 40 מקומות ישיבה." && !String(data.topic).includes("השם שנבחר"),
    "מצגת ממסמך: המסמך נשלח כ-source_document, בלי שם שנבחר");
  // D3: המצגת שנוצרה בריצה שומרת את מה שנשלח למודל כהקשר — המסמך (מזהה, גרסה, hash של מה שנשלח) והבריף
  const deckId = step(done.run, "deck")?.artifact?.id;
  const manifest = fake.runs.presentations.find((p) => p.id === deckId)?.source_manifest;
  const docEntry = manifest?.entries?.find((e) => e.kind === "document");
  ok(docEntry?.id === DOCUMENT_ID && docEntry.revision === 2 && docEntry.contentHash === contentHash(data.source_document) && manifest.entries.some((e) => e.kind === "brief" && e.id === PROJECT_ID),
    "D3 מצגת ממסמך: נשמר manifest עם המסמך (גרסה ו-hash של מה שנשלח) ועם הבריף");
}

async function blockedAndControls(fake) {
  // ---------- חסר מידע ----------
  const t = await turn("תוכנית-חסרה");
  const plan = t.proposals.find((p) => p.tool === "propose_plan");
  const done = await approve(plan);
  ok(done.status === 200 && done.data.proposal?.planStatus === "blocked" && done.data.proposal.notes?.[0] === "מי הקהל של ההשקה?" && done.data.next === null,
    `חסר מידע: השאלה מוצגת בכרטיס, בלי הצעה הבאה (${JSON.stringify(done.data.proposal?.notes)})`);

  // ---------- עצירה ----------
  const flow = await planAndRun(fake, "הצעת-תוכנית");
  await drive(flow.runId);
  const stopped = await post(`/api/runs/${flow.runId}`, { action: "cancel" });
  ok(stopped.status === 200 && stopped.data.run?.status === "cancelled" && step(stopped.data.run, "deck").status === "cancelled" && step(stopped.data.run, "names").status === "cancelled",
    "עצירה: הריצה נעצרה, והשלבים שלא רצו בוטלו (גם נקודת העצירה)");
  ok((await advance(flow.runId)).data.outcome?.status === "cancelled", "advance אחרי עצירה — cancelled, בלי שלב");

  // ---------- כשל וניסיון חוזר ----------
  const retryFlow = await planAndRun(fake, "הצעת-תוכנית");
  fake.state.budgetRefusal = "user";
  const failed = await advance(retryFlow.runId);
  fake.state.budgetRefusal = null;
  const failedStep = step(failed.data.run, "names");
  ok(failed.data.outcome?.status === "ran" && failed.data.outcome.ok === false && failed.data.run.status === "failed" && failedStep.status === "failed" && failedStep.error === BUDGET_MESSAGES.user,
    `כשל בשלב (תקציב): השלב והריצה נכשלו, עם ההודעה בעברית (${failedStep?.error})`);
  ok((await post(`/api/runs/${retryFlow.runId}`, { action: "retry", stepId: step(failed.data.run, "deck").id })).status === 409, "ניסיון חוזר על שלב שלא נכשל — 409");
  const retried = await post(`/api/runs/${retryFlow.runId}`, { action: "retry", stepId: failedStep.id });
  ok(retried.status === 200 && retried.data.run.status === "running" && step(retried.data.run, "names").status === "queued", "ניסיון חוזר: השלב חוזר לתור והריצה לרוץ");
  const after = await advance(retryFlow.runId);
  ok(after.data.outcome?.status === "ran" && after.data.run.status === "awaiting_approval", "אחרי הניסיון החוזר השמות רצו, והריצה מחכה לבחירה");
}

const fake = await startFakeBackend(FAKE_PORT);
try {
  await launchFlow(fake);
  await strictReviewFlow(fake);
  await editedAfterReviewFlow(fake);
  await documentFlow(fake);
  await blockedAndControls(fake);
} finally {
  fake.close();
}
