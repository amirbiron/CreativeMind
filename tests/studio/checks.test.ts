/*
 * הבדיקות בזמן ריצה של הסטודיו (lib/studio/checks.ts): הערה כשמספר השקופיות או הסצנות שונה ממה שהתבקש, וכשלסצנה אין
 * הנחיה חזותית. מערך ריק כשהכול תקין — כי הדף מציג רכיב הערות רק כשיש מה להציג.
 *     npm test        (או: node --test tests/studio/checks.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { deckWarnings, storyWarnings } from "../../lib/studio/checks.ts";

// רק מספר השקופיות נבדק כאן; השקופיות במבנה DeckOutline v2, עם בלוק משפט אחד
const deck = (n: number) => ({ slides: Array.from({ length: n }, (_, i) => ({ title: `שקופית ${i + 1}`, blocks: [{ type: "statement" as const, text: "א" }], notes: "", visual_brief: { role: "evidence" as const, focal: "x", show: "x", form: "x", density: "x", energy: "normal" as const, image: "none" as const } })) });
const story = (visuals: string[]) => ({ title: "סיפור", characters: "נועה", scenes: visuals.map((visual, i) => ({ title: `${i}`, description: "", dialogue: "", visual })) });

test("deckWarnings: בדיוק המספר — בלי הערות; אחר — הערה עם שני המספרים", () => {
  assert.deepEqual(deckWarnings(deck(6), 6), []);
  assert.deepEqual(deckWarnings(deck(7), 6), ["התבקשו 6 שקופיות, והמצגת כוללת 7."]);
  assert.deepEqual(deckWarnings(deck(5), 6), ["התבקשו 6 שקופיות, והמצגת כוללת 5."]);
});

test("storyWarnings: מספר הסצנות, וסצנות בלי הנחיה חזותית (גם רווחים בלבד) — לפי המספר שהמשתמש רואה", () => {
  assert.deepEqual(storyWarnings(story(["א", "ב", "ג"]), 3), []);
  assert.deepEqual(storyWarnings(story(["א", "ב"]), 3), ["התבקשו 3 סצנות, ולוח הסיפור כולל 2."]);
  assert.deepEqual(storyWarnings(story(["א", "  ", "ג"]), 3), ["בסצנה 2 אין הנחיה חזותית, ולכן אי אפשר ליצור לה תמונה עד שתכתבו אותה."]);
  const both = storyWarnings(story(["", "ב", "", "ד"]), 3);
  assert.equal(both.length, 2);
  assert.equal(both[0], "התבקשו 3 סצנות, ולוח הסיפור כולל 4.");
  assert.equal(both[1], "בסצנות 1, 3 אין הנחיה חזותית, ולכן אי אפשר ליצור להן תמונה עד שתכתבו אותה.");
});
