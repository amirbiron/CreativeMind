/*
 * בדיקות למבנה המצגת (lib/studio/presentation.ts) ולהוראות שלה (lib/studio/presentation-prompt.ts): תקרת הנקודות אחת
 * לפרומפט, לשרת ולעורך, וההודעות נבנות מהשכבות המשותפות של המצגות (Base ו-Voice) ומכרטיס התפקיד.
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 * העורך עצמו (הדבקה ותווית) נמדד בדפדפן: tests/browser/presentations.browser.mjs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MAX_BULLETS_PER_SLIDE, bulletsFromText, deckForModel, deckFromModel, isDeck, isSlide, keepSlideIdsByPosition, withSlideIds } from "../../lib/studio/presentation.ts";
import { isUuid } from "../../lib/uuid.ts";
import { PRESENTATION_ROLE, PRESENTATION_SYSTEM, presentationMessages } from "../../lib/studio/presentation-prompt.ts";
import { BASE } from "../../lib/prompts/layers/base.ts";
import { VOICE } from "../../lib/prompts/layers/voice.ts";

const slide = (n: number) => ({ title: "כותרת", bullets: Array.from({ length: n }, (_, i) => `נקודה ${i + 1}`), notes: "" });

test("התקרה היא 5", () => {
  assert.equal(MAX_BULLETS_PER_SLIDE, 5);
});

test("isSlide: 5 נקודות עוברות, 6 נדחות", () => {
  assert.equal(isSlide(slide(5)), true);
  assert.equal(isSlide(slide(6)), false);
  assert.equal(isSlide(slide(0)), true);
  assert.equal(isDeck({ title: "מצגת", slides: [slide(5), slide(2)] }), true);
  assert.equal(isDeck({ title: "מצגת", slides: [slide(5), slide(6)] }), false, "שקופית אחת חורגת פוסלת את המצגת");
});

test("isSlide: מבנה לא תקין נדחה, בלי לזרוק", () => {
  for (const bad of [null, "x", 5, [], { title: "t", bullets: "לא מערך", notes: "" }, { title: "t", bullets: [1], notes: "" }, { title: "t", bullets: [] }]) {
    assert.equal(isSlide(bad), false, JSON.stringify(bad));
  }
  assert.equal(isSlide({ title: "t", bullets: ["א".repeat(501)], notes: "" }), false);
});

test("הפרומפט מבקש את אותה תקרה", () => {
  assert.ok(PRESENTATION_ROLE.text.includes(`Up to ${MAX_BULLETS_PER_SLIDE} short bullets per slide.`));
});

test("bulletsFromText: הדבקה של 7 שורות משאירה 5, וכל נקודה עד 500 תווים", () => {
  const seven = Array.from({ length: 7 }, (_, i) => `שורה ${i + 1}`).join("\n");
  assert.deepEqual(bulletsFromText(seven), ["שורה 1", "שורה 2", "שורה 3", "שורה 4", "שורה 5"]);
  assert.equal(bulletsFromText("א".repeat(600))[0].length, 500);
  // מה שהעורך משאיר עובר את הבדיקה בשרת
  assert.equal(isSlide({ title: "t", bullets: bulletsFromText(seven), notes: "" }), true);
});

test("אף קובץ לא מחזיק עוד תקרה משלו: הנתיב והעורך מייבאים מהמודול המשותף", () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const route = readFileSync(root + "app/api/presentations/route.ts", "utf8");
  const page = readFileSync(root + "app/presentations/page.tsx", "utf8");
  assert.match(route, /from "@\/lib\/studio\/presentation"/);
  assert.match(page, /from "@\/lib\/studio\/presentation"/);
  // הערכים הישנים: "עד 8", ‏slice(0,8), ‏bullets.length<=8
  for (const [name, code] of [["route", route], ["page", page]]) {
    assert.doesNotMatch(code, /עד 8|slice\(0,\s*8\)|length\s*<=\s*8/, name);
  }
});

test("presentationMessages: הקשר הפרויקט נכנס כנתון בהודעת המשתמש, לא בהוראות המערכת", () => {
  const project = { title: "בית קפה בחיפה", description: "השקה של בית קפה שכונתי" };
  const [system, user] = presentationMessages({ topic: "תוכנית שיווק", count: 6, audience: "תושבי השכונה", project });
  assert.deepEqual(system, { role: "system", content: PRESENTATION_SYSTEM.text });
  // הסדר: Base, ‏Voice, ואז כרטיס התפקיד (הקבוע ראשון, בשביל המטמון). בלי Conversation — המצגות לא מדברות עם המשתמש
  assert.equal(system.content, [BASE.text, VOICE.text, PRESENTATION_ROLE.text].join("\n\n"));
  assert.deepEqual(PRESENTATION_SYSTEM.versions, ["base@1", "voice@1", "presentation@3"]);
  assert.equal(user.role, "user");
  assert.deepEqual(JSON.parse(user.content), { topic: "תוכנית שיווק", count: 6, audience: "תושבי השכונה", project });
  assert.doesNotMatch(system.content, /בית קפה/);
});

test("presentationMessages: בלי פרויקט אין שדה project — הבקשה זהה למה שנשלח קודם", () => {
  const [, user] = presentationMessages({ topic: "ים", count: 3, audience: "", project: null });
  assert.equal(user.content, JSON.stringify({ topic: "ים", count: 3, audience: "" }));
});

test("presentationMessages (שלב 7): מסמך המקור וסבב התיקון נכנסים כנתונים, אחרי הבקשה — ורק כשהריצה שולחת אותם", () => {
  const project = { title: "בית קפה", description: "" };
  const deck = { title: "מצגת", slides: [{ title: "א", bullets: [], notes: "" }] };
  const [, user] = presentationMessages({ topic: "השקה", count: 3, audience: "", project, source_document: { title: "תוכנית", content: "נפתח ב-1.3" }, revise: { deck, issues: [{ fix: "לשנות כותרת" }] } });
  assert.equal(user.content, JSON.stringify({ topic: "השקה", count: 3, audience: "", project, source_document: { title: "תוכנית", content: "נפתח ב-1.3" }, revise: { deck, issues: [{ fix: "לשנות כותרת" }] } }));
  // בלי השדות — בדיוק מה שהסטודיו שולח (הבייטים לא השתנו)
  const [, plain] = presentationMessages({ topic: "השקה", count: 3, audience: "", project });
  assert.equal(plain.content, JSON.stringify({ topic: "השקה", count: 3, audience: "", project }));
});

// ---------- D1: מזהה יציב לכל שקופית

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const counter = () => { let n = 0; return () => `cccccccc-0000-4000-8000-${String(++n).padStart(12, "0")}`; };
const sl = (title: string, id?: string) => ({ ...(id === undefined ? {} : { id }), title, bullets: ["נקודה"], notes: "" });

test("withSlideIds: בלי מזהה — UUID חדש; מזהה תקין נשמר; לא תקין מוחלף; כפול מוחלף רק מההופעה השנייה; הסדר והתוכן לא משתנים", () => {
  const out = withSlideIds({ title: "מצגת", slides: [sl("א"), sl("ב", A), sl("ג", "slide-3"), sl("ד", A), sl("ה", B)] }, counter());
  assert.deepEqual(out.slides.map((s) => s.id), [
    "cccccccc-0000-4000-8000-000000000001", A, "cccccccc-0000-4000-8000-000000000002", "cccccccc-0000-4000-8000-000000000003", B,
  ]);
  assert.deepEqual(out.slides.map((s) => s.title), ["א", "ב", "ג", "ד", "ה"]);
  assert.equal(out.title, "מצגת");
  // ברירת המחדל — crypto.randomUUID: מזהים תקינים ושונים
  const real = withSlideIds({ title: "מ", slides: [sl("א"), sl("ב")] });
  assert.ok(real.slides.every((s) => isUuid(s.id)) && real.slides[0].id !== real.slides[1].id);
});

test("withSlideIds: מזהה כפול גם באותיות גדולות נחשב כפול; שדה לא מוכר שהגיע מהדפדפן לא נשמר", () => {
  const out = withSlideIds({ title: "מ", slides: [sl("א", A), sl("ב", A.toUpperCase())] }, counter());
  assert.equal(out.slides[0].id, A);
  assert.notEqual(out.slides[1].id.toLowerCase(), A);
  const junk = withSlideIds({ title: "מ", slides: [{ ...sl("א", A), evil: "x".repeat(10) } as never] });
  assert.deepEqual(Object.keys(junk.slides[0]).sort(), ["bullets", "id", "notes", "title"]);
});

test("isSlide / isDeck: המזהה לא נבדק — בלעדיו, מחרוזת או טיפוס אחר (מצגת ישנה עם id: 1) — תקין; withSlideIds מחליפה מזהה שאינו UUID", () => {
  assert.equal(isSlide(sl("א")), true);
  assert.equal(isSlide(sl("א", A)), true);
  assert.equal(isSlide(sl("א", "לא UUID")), true);
  const odd = [5, null, {}, ["x"], true];
  for (const id of odd) assert.equal(isSlide({ ...sl("א"), id }), true, `id=${JSON.stringify(id)}`);
  const legacy = { title: "מ", slides: odd.map((id, i) => ({ ...sl(String(i)), id })) };
  assert.equal(isDeck(legacy), true);
  assert.deepEqual(withSlideIds(legacy, counter()).slides.map((s) => s.id), odd.map((_, i) => `cccccccc-0000-4000-8000-${String(i + 1).padStart(12, "0")}`));
  // התוכן עדיין נבדק
  assert.equal(isSlide({ id: A, title: 5, bullets: [], notes: "" }), false);
});

test("deckFromModel: מזהה שהמודל החזיר — גם UUID תקין — לא נשמר; כל שקופית מקבלת מזהה חדש מהשרת, והתוכן והסדר לא משתנים", () => {
  const fromModel = { title: "מ", slides: [sl("א", A), sl("ב", B), { ...sl("ג", A), extra: 1 } as never] };
  const out = deckFromModel(fromModel, counter());
  assert.deepEqual(out.slides.map((s) => s.id), ["cccccccc-0000-4000-8000-000000000001", "cccccccc-0000-4000-8000-000000000002", "cccccccc-0000-4000-8000-000000000003"]);
  assert.deepEqual(out.slides.map((s) => s.title), ["א", "ב", "ג"]);
  assert.deepEqual(Object.keys(out.slides[2]).sort(), ["bullets", "id", "notes", "title"]);
  // סבב תיקון שבו מספר השקופיות השתנה: גם כאן המזהים של המודל לא עוברים
  const previous = { title: "מ", slides: [sl("א", "dddddddd-0000-4000-8000-000000000001")] };
  const revised = keepSlideIdsByPosition(previous, deckFromModel(fromModel));
  assert.ok(revised.slides.every((s) => isUuid(s.id) && s.id !== A && s.id !== B));
});

test("keepSlideIdsByPosition (סבב תיקון): אותו מספר שקופיות — המזהים לפי מקום; מספר אחר — מזהים חדשים; מזהה קודם לא תקין לא עובר", () => {
  const previous = { title: "מ", slides: [sl("א", A), sl("ב", B)] };
  const next = withSlideIds({ title: "מ2", slides: [sl("א מתוקנת"), sl("ב")] }, counter());
  assert.deepEqual(keepSlideIdsByPosition(previous, next).slides.map((s) => s.id), [A, B]);
  assert.equal(keepSlideIdsByPosition(previous, next).slides[0].title, "א מתוקנת");
  const longer = withSlideIds({ title: "מ", slides: [sl("א"), sl("ב"), sl("ג")] }, counter());
  assert.deepEqual(keepSlideIdsByPosition(previous, longer), longer);
  const legacy = { title: "מ", slides: [sl("א"), sl("ב", B)] };
  assert.deepEqual(keepSlideIdsByPosition(legacy, next).slides.map((s) => s.id), [next.slides[0].id, B]);
});

test("המזהים לא מגיעים למודל: deckForModel, ו-revise ב-presentationMessages", () => {
  const deck = { title: "מ", slides: [sl("א", A), sl("ב", B)] };
  assert.deepEqual(deckForModel(deck), { title: "מ", slides: [sl("א"), sl("ב")] });
  const sent = presentationMessages({ topic: "נושא", count: 2, audience: "", project: null, revise: { deck, issues: [{ fix: "x" }] } })[1].content;
  assert.ok(!sent.includes(A) && !sent.includes(B) && !sent.includes('"id"'), sent);
});
