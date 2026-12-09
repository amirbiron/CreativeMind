/*
 * בדיקות למבנה לוח הסיפור (lib/studio/storyboard.ts): הבדיקה של הפלט ובניית ההודעות.
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isStory } from "../../lib/studio/storyboard.ts";
import { STORYBOARD_ROLE, STORYBOARD_SYSTEM, storyboardMessages } from "../../lib/studio/storyboard-prompt.ts";
import { BASE } from "../../lib/prompts/layers/base.ts";
import { VOICE } from "../../lib/prompts/layers/voice.ts";

const scene = { title: "סצנה", description: "תיאור", dialogue: "שלום", visual: "תמונה" };

test("isStory: לוח תקין עובר, ומבנה לא תקין נדחה בלי לזרוק", () => {
  assert.equal(isStory({ title: "סיפור", characters: "דמות", scenes: [scene] }), true);
  for (const bad of [
    null, "x", [], {},
    { title: " ", characters: "", scenes: [scene] },
    { title: "t", characters: "", scenes: [] },
    { title: "t", characters: "", scenes: [{ ...scene, visual: 5 }] },
    { title: "t", characters: "", scenes: [null] },
    { title: "t", characters: "", scenes: ["סצנה"] },
    { title: "t", characters: "", scenes: Array(25).fill(scene) },
    { title: "t", characters: "", scenes: [{ ...scene, dialogue: "א".repeat(4001) }] },
  ]) {
    assert.equal(isStory(bad), false, JSON.stringify(bad)?.slice(0, 80));
  }
});

test("storyboardMessages: הקשר הפרויקט כנתון בהודעת המשתמש, ובלי פרויקט אין שדה project", () => {
  const project = { title: "סרט קצר", description: "סרט סטודנטים על הים" };
  const [system, user] = storyboardMessages({ idea: "דייג וגל", count: 4, genre: "דרמה", project });
  assert.deepEqual(system, { role: "system", content: STORYBOARD_SYSTEM.text });
  assert.equal(system.content, [BASE.text, VOICE.text, STORYBOARD_ROLE.text].join("\n\n"));
  assert.deepEqual(STORYBOARD_SYSTEM.versions, ["base@1", "voice@1", "storyboard@3"]);
  assert.deepEqual(JSON.parse(user.content), { idea: "דייג וגל", count: 4, genre: "דרמה", project });
  assert.doesNotMatch(system.content, /סרט קצר/);
  const [, plain] = storyboardMessages({ idea: "ים", count: 3, genre: "", project: null });
  assert.equal(plain.content, JSON.stringify({ idea: "ים", count: 3, genre: "" }));
});
