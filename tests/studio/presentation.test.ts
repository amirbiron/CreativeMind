/*
 * בדיקות לכרטיס של המצגות (lib/studio/presentation-prompt.ts, ‏presentation@4 — Presentation Architect של Presentation Studio V2),
 * להודעות שנשלחות למודל, ולכללי המזהים של התוכן החדש (lib/studio/deck-outline.ts): מזהה שהמודל החזיר לא נשמר, סבב תיקון שומר על
 * מזהי השקופיות לפי מקום, והמזהים לא מגיעים למודל.
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 * הבדיקה של המבנה עצמו (מה עובר, התקרות, withOutlineIds, ה-hash): tests/studio/deck-outline.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  deckFromColumns, isDeckOutline, keepOutlineIdsByPosition, outlineColumns, outlineForModel, outlineFromModel, withOutlineIds, type DeckOutlineInput,
} from "../../lib/studio/deck-outline.ts";
import { isUuid } from "../../lib/uuid.ts";
import { PRESENTATION_ROLE, PRESENTATION_SYSTEM, presentationMessages, presentationRetryMessages } from "../../lib/studio/presentation-prompt.ts";
import { BASE } from "../../lib/prompts/layers/base.ts";
import { VOICE } from "../../lib/prompts/layers/voice.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
// מצגת לדוגמה במבנה החדש, בלי מזהים — כמו שה-Architect מחזיר (tests/fixtures/deck-outline.json)
const sample = (): DeckOutlineInput => JSON.parse(readFileSync(root + "tests/fixtures/deck-outline.json", "utf8"));
const counter = () => { let n = 0; return () => `cccccccc-0000-4000-8000-${String(++n).padStart(12, "0")}`; };
// כל המזהים במבנה, בכל רמה
const idsOf = (v: unknown): unknown[] => (Array.isArray(v) ? v.flatMap(idsOf)
  : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => (k === "id" ? [x] : idsOf(x))) : []);

test("הדוגמה המשותפת תקינה במבנה החדש", () => {
  assert.equal(isDeckOutline(sample()), true);
});

test("הוראות המערכת: Base, ‏Voice, ואז כרטיס ה-Architect בגרסה 4 — בלי Conversation", () => {
  assert.equal(PRESENTATION_SYSTEM.text, [BASE.text, VOICE.text, PRESENTATION_ROLE.text].join("\n\n"));
  assert.deepEqual(PRESENTATION_SYSTEM.versions, ["base@1", "voice@1", "presentation@4"]);
});

test("הכרטיס: Presentation Architect מ-Ck, עם ארבע התוספות של הפרודקשן", () => {
  const t = PRESENTATION_ROLE.text;
  assert.match(t, /^# Role: Presentation Architect\n/);
  // מהכרטיס של Ck: הבלוקים, ההנחיה החזותית והסכמה DeckOutline v2
  assert.match(t, /## Content blocks\n/);
  assert.match(t, /## Visual brief \(one per slide\)\n/);
  assert.match(t, /Artifact kind "deck" \(DeckOutline v2 schema\)/);
  // ארבע התוספות (docs/presentation-studio-v2.md, שלב 2א)
  assert.match(t, /When project\.brief is present, follow its audience, key message, tone and constraints, and use nothing it lists as rejected\./);
  assert.match(t, /\{\n {2}"title": string,\n {2}"governing_thought": string,/, "כותרת המצגת היא השדה הראשון בסכמה");
  assert.match(t, /When source_document is present \(a document from the project\), build the deck from it/);
  assert.match(t, /When revise is present .* Keep every slide, block and text that no issue mentions exactly as it is\./);
  // מהמבנה הקודם לא נשאר כלום
  assert.doesNotMatch(t, /bullets/);
});

test("presentationMessages: הקשר הפרויקט נכנס כנתון בהודעת המשתמש, לא בהוראות המערכת", () => {
  const project = { title: "בית קפה בחיפה", description: "השקה של בית קפה שכונתי" };
  const [system, user] = presentationMessages({ topic: "תוכנית שיווק", count: 6, audience: "תושבי השכונה", project });
  assert.deepEqual(system, { role: "system", content: PRESENTATION_SYSTEM.text });
  assert.equal(user.role, "user");
  assert.deepEqual(JSON.parse(user.content), { topic: "תוכנית שיווק", count: 6, audience: "תושבי השכונה", project });
  assert.doesNotMatch(system.content, /בית קפה/);
});

test("presentationMessages: בלי פרויקט אין שדה project", () => {
  const [, user] = presentationMessages({ topic: "ים", count: 3, audience: "", project: null });
  assert.equal(user.content, JSON.stringify({ topic: "ים", count: 3, audience: "" }));
});

test("presentationMessages: מסמך המקור וסבב התיקון נכנסים כנתונים, והמצגת בסבב התיקון — בלי מזהים", () => {
  const project = { title: "בית קפה", description: "" };
  const deck = withOutlineIds(sample(), counter());
  const [, user] = presentationMessages({ topic: "השקה", count: 3, audience: "", project, source_document: { title: "תוכנית", content: "נפתח ב-1.3" }, revise: { deck, issues: [{ fix: "לשנות כותרת" }] } });
  assert.equal(user.content, JSON.stringify({ topic: "השקה", count: 3, audience: "", project, source_document: { title: "תוכנית", content: "נפתח ב-1.3" }, revise: { deck: outlineForModel(deck), issues: [{ fix: "לשנות כותרת" }] } }));
  assert.ok(!user.content.includes('"id"') && !user.content.includes("cccccccc"), "אף מזהה לא נשלח למודל");
});

test("presentationRetryMessages: אותה שיחה, התשובה הקודמת, והבעיות — עם ההוראה לתקן רק אותן", () => {
  const first = presentationMessages({ topic: "ים", count: 3, audience: "", project: null });
  const retry = presentationRetryMessages(first, '{"slides":[]}', ["slides: 0 items, expected 1–30"]);
  assert.deepEqual(retry.slice(0, 2), first);
  assert.deepEqual(retry[2], { role: "assistant", content: '{"slides":[]}' });
  assert.deepEqual(JSON.parse(retry[3].content), { schema_errors: ["slides: 0 items, expected 1–30"], instruction: "Return the whole deck again as valid JSON in the schema, fixing only these errors." });
  assert.equal(retry[3].role, "user");
});

test("outlineFromModel: מזהה שהמודל החזיר — גם UUID תקין — לא נשמר; כל המזהים מהשרת, והתוכן לא משתנה", () => {
  const A = "aaaaaaaa-0000-4000-8000-000000000001";
  const fromModel = sample() as DeckOutlineInput & { slides: { id?: unknown }[] };
  fromModel.slides[0].id = A;
  const out = outlineFromModel(fromModel, counter());
  const ids = idsOf(out);
  assert.ok(ids.length > 0 && ids.every(isUuid) && !ids.includes(A), "המזהה של המודל הוחלף, וכל השאר קיבלו מזהה מהשרת");
  assert.deepEqual(outlineForModel(out), outlineForModel(sample()), "אותו תוכן ואותו סדר");
});

test("keepOutlineIdsByPosition (סבב תיקון): אותו מספר שקופיות — מזהי השקופיות לפי מקום; מספר אחר — מזהים חדשים", () => {
  const before = withOutlineIds(sample(), counter());
  const next = outlineFromModel(sample());
  const kept = keepOutlineIdsByPosition(before, next);
  assert.deepEqual(kept.slides.map((s) => s.id), before.slides.map((s) => s.id), "כל שקופית קיבלה את המזהה של השקופית שבאותו מקום");
  assert.notEqual(kept.slides[0].blocks[0].id, before.slides[0].blocks[0].id, "הבלוקים שומרים על המזהים החדשים");
  const shorter = outlineFromModel({ ...sample(), slides: sample().slides.slice(0, 2) });
  assert.deepEqual(keepOutlineIdsByPosition(before, shorter).slides.map((s) => s.id), shorter.slides.map((s) => s.id), "מספר אחר — נשארים המזהים החדשים");
});

test("outlineColumns ו-deckFromColumns: המצגת נשמרת בשלוש עמודות, וחוזרת מהן כמו שהייתה", () => {
  const deck = withOutlineIds(sample(), counter());
  const cols = outlineColumns(deck);
  assert.deepEqual(Object.keys(cols).sort(), ["outline", "slides", "title"]);
  assert.deepEqual(Object.keys(cols.outline).sort(), ["arc", "assumptions", "governing_thought", "live"]);
  assert.deepEqual(deckFromColumns(cols), deck);
  assert.equal(isDeckOutline(deckFromColumns({ title: deck.title, slides: deck.slides, outline: null })), false, "שורה בלי outline לא עוברת את הבדיקה");
});

test("הנתיב והעורך בודקים את אותו מבנה, ואף אחד מהם לא מחזיק תקרה משלו", () => {
  const route = readFileSync(root + "app/api/presentations/route.ts", "utf8");
  const page = readFileSync(root + "app/presentations/page.tsx", "utf8");
  const fields = readFileSync(root + "components/studio/OutlineBlockFields.tsx", "utf8");
  assert.match(route, /isDeckOutline\(b\.deck\)/);
  assert.match(page, /isDeckOutline\(deck\)/);
  // שדות התוכן בעורך: שם המצגת, כותרת השקופית והערות המרצה — מ-OUTLINE_LIMITS. (שדה הנושא בטופס היצירה הוא תקרה של הבקשה, לא של התוכן)
  assert.match(page, /aria-label="שם המצגת"[^>]*maxLength=\{OUTLINE_LIMITS\.shortChars\}/);
  assert.match(page, /aria-label="כותרת"[^>]*maxLength=\{OUTLINE_LIMITS\.shortChars\}/);
  assert.match(page, /aria-label="הערות מרצה"[^>]*maxLength=\{OUTLINE_LIMITS\.notesChars\}/);
  assert.match(fields, /OUTLINE_LIMITS/);
  assert.doesNotMatch(fields, /maxLength=\{\d/, "שדות הבלוקים: תקרה כמספר קבוע במקום מ-OUTLINE_LIMITS");
});
