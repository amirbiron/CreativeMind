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
import { MAX_BULLETS_PER_SLIDE, bulletsFromText, isDeck, isSlide } from "../../lib/studio/presentation.ts";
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
