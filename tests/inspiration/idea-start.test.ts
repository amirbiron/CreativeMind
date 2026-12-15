/*
 * "בוא נתחיל" (החלטה של אמיר, 15.12.2026) — החלקים הטהורים: המזהה של הרעיון בגוף הבקשה (chosenIdeaId), והמעבר מהמדף לעמוד הבית
 * (readStartIdea ב-lib/inspiration/draft.ts: sessionStorage הוא קלט חיצוני לעמוד). הנתיבים, הטעינה מהמסד ומה שמגיע למודל —
 * ב-tests/e2e/inspiration.e2e.mjs ו-inspiration-ui.e2e.mjs.
 *     npm test        (או: node --test tests/inspiration/idea-start.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chosenIdeaId } from "../../lib/inspiration/service.ts";
import { START_IDEA_KEY, readStartIdea } from "../../lib/inspiration/draft.ts";
import { IDEA_LIMITS } from "../../lib/inspiration/ideas.ts";

const ID = "11111111-1111-4111-8111-111111111111";

test("chosenIdeaId: בלי השדה — תור רגיל; UUID — המזהה; כל ערך אחר — invalid (טיפוס לפני שימוש)", () => {
  assert.equal(chosenIdeaId(undefined), null);
  assert.equal(chosenIdeaId(null), null);
  assert.equal(chosenIdeaId(ID), ID);
  for (const bad of ["", "abc", 5, {}, [ID], `${ID} `, true]) assert.equal(chosenIdeaId(bad), "invalid", JSON.stringify(bad));
});

test("readStartIdea: { id, title } תקין חוזר כמו שהוא; כל דבר אחר — null, והעמוד נפתח בלי טיוטה", () => {
  assert.equal(START_IDEA_KEY, "creativemind:start-idea");
  assert.deepEqual(readStartIdea(JSON.stringify({ id: ID, title: "מסמך על דיאטה" })), { id: ID, title: "מסמך על דיאטה" });
  assert.equal(readStartIdea(null), null);
  assert.equal(readStartIdea(""), null);
  assert.equal(readStartIdea("בוא נתחיל עם הרעיון „ישן”: טיוטה מהפורמט הקודם"), null, "טקסט מהפורמט הקודם");
  assert.equal(readStartIdea("null"), null);
  assert.equal(readStartIdea(JSON.stringify([ID, "x"])), null);
  assert.equal(readStartIdea(JSON.stringify({ id: "abc", title: "x" })), null, "מזהה שאינו UUID");
  assert.equal(readStartIdea(JSON.stringify({ id: ID, title: "   " })), null, "שם ריק");
  assert.equal(readStartIdea(JSON.stringify({ id: ID, title: 5 })), null, "שם שאינו מחרוזת");
  // התקרה בתווים, כמו ב-parseInspiration: 80 אותיות עבריות עוברות (160 בייטים), 81 לא
  assert.ok(readStartIdea(JSON.stringify({ id: ID, title: "א".repeat(IDEA_LIMITS.title) })));
  assert.equal(readStartIdea(JSON.stringify({ id: ID, title: "א".repeat(IDEA_LIMITS.title + 1) })), null);
});
