/*
 * Context Manifest (D3; lib/provenance): ה-JSON הקנוני וה-hash, הבדיקה של הצורה, בניית הרשומות (בריף, מסמך, סצנה) מאותו אובייקט
 * שנשלח למודל, הבדיקה של manifest שמגיע מהדפדפן בשמירה (צורה ובעלות), והרישום בתמונה — בריף, ותמונת סצנה מלוח סיפור. המסד והמודל —
 * הדמויות ב-tests/runs/fakes.ts.
 *     npm test   (או: node --test "tests/provenance/*.test.ts")
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { canonicalJson, parseEntry, parseManifest, MAX_MANIFEST_ENTRIES } from "../../lib/provenance/manifest.ts";
import { briefEntry, contentHash, documentEntry, projectContext, sceneEntry, verifyManifest } from "../../lib/provenance/build.ts";
import { createImageAsset } from "../../lib/studio/image-service.ts";
import { PROJECT, USER, fakeDb, model, quietly, resetEnv, type Row } from "../runs/fakes.ts";

const OTHER = "99999999-9999-4999-8999-999999999999";
const STORY = "77777777-7777-4777-8777-777777777777";
const SCENE = "88888888-8888-4888-8888-888888888888";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const EMPTY = { goal: "", audience: "", message: "", tone: "", constraints: "", rejected: "" };

beforeEach(resetEnv);

test("canonicalJson: מפתחות ממוינים בכל רמה ובלי רווחים; מערכים בסדר שלהם; undefined מושמט", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [3, 1], c: "ש" } }), '{"a":{"c":"ש","d":[3,1]},"b":1}');
  assert.equal(canonicalJson({ a: 1, skip: undefined }), '{"a":1}');
  assert.equal(canonicalJson([1, undefined]), "[1,null]");
  assert.equal(canonicalJson("טקסט"), '"טקסט"');
  assert.throws(() => canonicalJson(undefined));
});

test("contentHash: אותו תוכן בסדר מפתחות שונה — אותו hash; תו אחד שונה — hash אחר; sha256 של ה-JSON הקנוני", () => {
  assert.equal(contentHash({ goal: "השקה", tone: "חם" }), contentHash({ tone: "חם", goal: "השקה" }));
  assert.notEqual(contentHash({ goal: "השקה" }), contentHash({ goal: "השקה." }));
  assert.equal(contentHash({ b: 2, a: 1 }), sha('{"a":1,"b":2}'));
});

test("parseEntry / parseManifest: צורה תקינה עוברת ונבנית מחדש; רשומה לא תקינה נזרקת לבד; צורה לא תקינה — null", () => {
  const good = { kind: "brief", id: PROJECT, revision: 3, contentHash: "a".repeat(64), parts: ["goal"], extra: "x" };
  assert.deepEqual(parseEntry(good), { kind: "brief", id: PROJECT, revision: 3, contentHash: "a".repeat(64), parts: ["goal"] });
  for (const bad of [
    { ...good, kind: "doc" }, { ...good, id: "x" }, { ...good, contentHash: "abc" }, { ...good, revision: -1 },
    { ...good, revision: 1.5 }, { ...good, parts: "goal" }, { ...good, parts: [""] }, { ...good, parts: ["x".repeat(65)] }, null, "s",
  ]) assert.equal(parseEntry(bad), null, JSON.stringify(bad));
  assert.deepEqual(parseManifest({ v: 1, entries: [good, { kind: "x" }] }), { manifest: { v: 1, entries: [parseEntry(good)] }, dropped: 1 });
  for (const bad of [null, [], { v: 2, entries: [] }, { v: 1 }, { v: 1, entries: {} }, { v: 1, entries: Array(MAX_MANIFEST_ENTRIES + 1).fill(good) }]) {
    assert.equal(parseManifest(bad), null, JSON.stringify(bad)?.slice(0, 40));
  }
});

test("briefEntry: רק השדות שנשלחו (הלא ריקים), הגרסה מאותה קריאה, וה-hash על מה שנשלח; בריף שלא נטען או ריק — אין רשומה", () => {
  const stored = { brief: { ...EMPTY, goal: "השקה", message: "המקום שלך" }, version: 7 };
  const sent = { goal: "השקה", key_message: "המקום שלך" };
  assert.deepEqual(briefEntry(PROJECT, stored, sent), { kind: "brief", id: PROJECT, revision: 7, contentHash: contentHash(sent), parts: ["goal", "message"] });
  assert.equal(briefEntry(PROJECT, null, sent), null, "הבריף לא נטען");
  assert.equal(briefEntry(PROJECT, { brief: EMPTY, version: 0 }, undefined), null, "שום שדה לא נשלח");
  assert.equal(briefEntry(PROJECT, { brief: EMPTY, version: 0 }, {}), null);
});

test("documentEntry ו-sceneEntry: מסמך — הגרסה וה-hash של הכותרת והתוכן; סצנה — ה-hash של התיאור החזותי בלבד, וה-parts הוא מזהה הסצנה", () => {
  assert.deepEqual(documentEntry({ id: OTHER, revision: 4, title: "ת", content: "ג" }), { kind: "document", id: OTHER, revision: 4, contentHash: contentHash({ title: "ת", content: "ג" }) });
  const e = sceneEntry(STORY, SCENE, "חוף בשקיעה");
  assert.deepEqual(e, { kind: "storyboard", id: STORY, contentHash: contentHash({ visual: "חוף בשקיעה" }), parts: [SCENE] });
  assert.equal(e.revision, undefined, "לסיפור אין מונה גרסה");
});

const projectRow = (brief: Partial<Record<string, string>>, version = 2): Row => ({
  id: PROJECT, user_id: USER, title: "בית קפה", description: "", status: "active", brief_version: version,
  brief_goal: brief.goal ?? "", brief_audience: brief.audience ?? "", brief_message: brief.message ?? "", brief_tone: brief.tone ?? "", brief_constraints: "", brief_rejected: "",
});

test("projectContext: הפרויקט כפי שנשלח ורשומת הבריף נבנים מאותה קריאה — ה-hash הוא של שדה ה-brief שנשלח", async () => {
  const fake = fakeDb({ tables: { projects: [projectRow({ goal: "השקה", tone: "חם" }, 5)] } });
  const { project, entries } = await projectContext(fake.db, USER, { id: PROJECT, title: "בית קפה", description: "" }, "test");
  assert.deepEqual(project?.brief, { goal: "השקה", tone: "חם" });
  assert.deepEqual(entries, [{ kind: "brief", id: PROJECT, revision: 5, contentHash: contentHash(project?.brief), parts: ["goal", "tone"] }]);
  assert.deepEqual(await projectContext(fake.db, USER, null, "test"), { project: null, entries: [] });
  // תקלה בקריאת הבריף: הפרויקט נשלח בלי בריף, ואין רשומה
  const broken = fakeDb({ failTable: "projects" });
  const r = await quietly(() => projectContext(broken.db, USER, { id: PROJECT, title: "בית קפה", description: "" }, "test"));
  assert.deepEqual(r.value, { project: { title: "בית קפה" }, entries: [] });
});

test("verifyManifest: רשומה של פרויקט של משתמש אחר, פרויקט מחוק או סוג שלא שייך לתוצר — נזרקת, והשאר נשמרות בסדר שלהן; צורה לא תקינה — null", async () => {
  const fake = fakeDb({ tables: {
    projects: [projectRow({}), { id: OTHER, user_id: "someone-else", status: "active" }, { id: "55555555-5555-4555-8555-555555555555", user_id: USER, status: "deleted" }],
  } });
  const entry = (id: string, kind = "brief") => ({ kind, id, revision: 1, contentHash: "b".repeat(64), parts: ["goal"] });
  const raw = { v: 1, entries: [entry(OTHER), entry(PROJECT), entry("55555555-5555-4555-8555-555555555555"), entry(STORY, "storyboard"), { junk: true }] };
  const r = await quietly(() => verifyManifest(fake.db, USER, raw, ["brief"], "test"));
  assert.deepEqual(r.value, { v: 1, entries: [entry(PROJECT)] });
  assert.ok(r.errors.some((e) => e.includes("רשומות שנזרקו") && e.includes("1 בצורה לא תקינה")), r.errors.join(" | "));
  // כל רשומה שנזרקת נרשמת בלוג (K11) — גם סוג שלא שייך לתוצר, ולא רק בעלות וצורה
  assert.ok(r.errors.some((e) => e.includes("סוג storyboard לא שייך לתוצר הזה")), r.errors.join(" | "));
  assert.ok(r.errors.some((e) => e.includes("brief שלא של המשתמש")), r.errors.join(" | "));
  assert.ok(!r.errors.some((e) => e.includes(OTHER)), "בלי מזהים בלוג");
  const bad = await quietly(() => verifyManifest(fake.db, USER, { v: 2, entries: [] }, ["brief"], "test"));
  assert.equal(bad.value, null);
});

test("verifyManifest: כמה רשומות מכמה סוגים — כולן נשמרות בסדר המקורי שלהן, לא מקובצות לפי סוג", async () => {
  const P2 = "66666666-6666-4666-8666-666666666666";
  const fake = fakeDb({ tables: { projects: [projectRow({}), { id: P2, user_id: USER, status: "active" }], documents: [{ id: OTHER, user_id: USER }] } });
  const doc = { kind: "document", id: OTHER, revision: 2, contentHash: "d".repeat(64) };
  const brief = (id: string) => ({ kind: "brief", id, revision: 1, contentHash: "b".repeat(64), parts: ["goal"] });
  const raw = { v: 1, entries: [doc, brief(PROJECT), brief(P2)] };
  const r = await quietly(() => verifyManifest(fake.db, USER, raw, ["brief", "document"], "test"));
  assert.deepEqual(r.value, raw);
  assert.deepEqual(r.errors, [], "שום דבר לא נזרק — ולכן שום דבר לא נרשם בלוג");
});

test("מזהה באותיות גדולות: עובר את בדיקת הצורה, נשמר באותיות קטנות (כמו ש-Postgres מחזיר uuid), ולכן גם נשאר בבדיקת הבעלות", async () => {
  const lower = "abcdef12-3456-4789-8abc-def123456789";
  const raw = { kind: "brief", id: lower.toUpperCase(), revision: 1, contentHash: "b".repeat(64), parts: ["goal"] };
  assert.equal(parseEntry(raw)?.id, lower);
  const fake = fakeDb({ tables: { projects: [{ id: lower, user_id: USER, status: "active" }] } });
  const r = await quietly(() => verifyManifest(fake.db, USER, { v: 1, entries: [raw] }, ["brief"], "test"));
  assert.deepEqual(r.value, { v: 1, entries: [{ ...raw, id: lower }] });
});

// ---------- תמונה: הבריף, ותמונת סצנה

const scene = (visual: string, id = SCENE) => ({ id, title: "סצנה", description: "", dialogue: "", visual });
async function makeImage(opts: { tables?: Partial<Record<string, Row[]>>; source?: { storyboardId: string | null; sceneId: string }; project?: boolean; description?: string }) {
  const fake = fakeDb({ tables: { projects: [projectRow({ goal: "השקה" }, 4)], ...opts.tables } });
  const project = opts.project === false ? null : { id: PROJECT, title: "בית קפה", description: "" };
  const { value } = await quietly(() => createImageAsset(fake.db, USER, { description: opts.description ?? "חוף בשקיעה", style: "photo", ratio: "square", project, source: opts.source }, "test"));
  const row = fake.inserts.find((i) => i.table === "assets")?.row;
  return { result: value, metadata: row?.metadata as { manifest?: { v: number; entries: Row[] }; scene_id?: string } | undefined };
}

test("תמונה: הבריף נרשם כשההנחיה של המוח שימשה ליצירה; בחזרה לתיאור המקורי — לא, כי הבריף לא השפיע על התמונה", async () => {
  const ok = await makeImage({});
  assert.equal(ok.result.ok, true);
  assert.deepEqual(ok.metadata?.manifest?.entries.map((e) => [e.kind, e.revision, e.parts]), [["brief", 4, ["goal"]]]);
  assert.equal(ok.metadata?.scene_id, undefined);
  model.replies.image = "לא JSON";
  const fallback = await makeImage({});
  assert.deepEqual(fallback.metadata?.manifest, { v: 1, entries: [] });
});

test("תמונת סצנה: סיפור שמור וסצנה זהה — רשומת סיפור עם ה-hash של התיאור החזותי; לא שמור, של משתמש אחר או שונה במסד — בלי רשומה, ו-scene_id נשמר", async () => {
  const story = (user: string, visual: string): Row => ({ id: STORY, user_id: user, scenes: [scene("אחרת", "11111111-0000-4000-8000-000000000000"), scene(visual)] });
  const saved = await makeImage({ project: false, source: { storyboardId: STORY, sceneId: SCENE }, tables: { storyboards: [story(USER, "חוף בשקיעה")] } });
  assert.deepEqual(saved.metadata?.manifest?.entries, [{ kind: "storyboard", id: STORY, contentHash: contentHash({ visual: "חוף בשקיעה" }), parts: [SCENE] }]);
  assert.equal(saved.metadata?.scene_id, SCENE);

  const cases: [string, { source: { storyboardId: string | null; sceneId: string }; tables: Partial<Record<string, Row[]>> }][] = [
    ["סיפור שעוד לא נשמר", { source: { storyboardId: null, sceneId: SCENE }, tables: {} }],
    ["סיפור של משתמש אחר", { source: { storyboardId: STORY, sceneId: SCENE }, tables: { storyboards: [story(OTHER, "חוף בשקיעה")] } }],
    ["הסצנה ערוכה ולא נשמרה", { source: { storyboardId: STORY, sceneId: SCENE }, tables: { storyboards: [story(USER, "חוף בבוקר")] } }],
    ["סצנה שלא בסיפור", { source: { storyboardId: STORY, sceneId: "22222222-0000-4000-8000-000000000000" }, tables: { storyboards: [story(USER, "חוף בשקיעה")] } }],
  ];
  for (const [label, opts] of cases) {
    const r = await makeImage({ project: false, ...opts });
    assert.deepEqual(r.metadata?.manifest, { v: 1, entries: [] }, label);
    assert.equal(r.metadata?.scene_id, opts.source.sceneId, `${label}: scene_id נשמר`);
  }
});

test("רשומה שעברה בדיקה (parseEntry) זהה בייט לבייט לרשומה שהיצרן בנה — אותו סדר מפתחות, כך שה-manifest שנשמר נראה בדיוק כמו שנוצר", () => {
  const produced = [
    briefEntry(PROJECT, { brief: { ...EMPTY, goal: "השקה" }, version: 2 }, { goal: "השקה" }),
    documentEntry({ id: OTHER, revision: 1, title: "ת", content: "ג" }),
    sceneEntry(STORY, SCENE, "חוף"),
  ];
  for (const e of produced) assert.equal(JSON.stringify(parseEntry(e)), JSON.stringify(e));
});
