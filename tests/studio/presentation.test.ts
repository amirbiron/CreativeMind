/*
 * בדיקות למבנה המצגת (lib/studio/presentation.ts): תקרת הנקודות אחת לפרומפט, לשרת ולעורך.
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 * העורך עצמו (הדבקה ותווית) נמדד בדפדפן: tests/browser/presentations.browser.mjs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  MAX_BULLETS_PER_SLIDE, PRESENTATION_SYSTEM_PROMPT, bulletsFromText, isDeck, isSlide,
} from "../../lib/studio/presentation.ts";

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
  assert.match(PRESENTATION_SYSTEM_PROMPT, new RegExp(`עד ${MAX_BULLETS_PER_SLIDE} נקודות קצרות בכל שקופית\\.$`));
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
