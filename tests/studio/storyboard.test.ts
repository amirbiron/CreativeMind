/*
 * בדיקות למבנה לוח הסיפור (lib/studio/storyboard.ts): הבדיקה של הפלט ובניית ההודעות.
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isScene, isStory, storyFromModel, withSceneIds } from "../../lib/studio/storyboard.ts";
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

// ---------- D1: מזהה יציב לכל סצנה

test("withSceneIds: אותם כללים של השקופיות — חסר, לא תקין או כפול מקבל מזהה חדש; תקין נשמר; סדר, תוכן ושדות מוכרים בלבד", () => {
  const A = "aaaaaaaa-0000-4000-8000-000000000001";
  let n = 0;
  const next = () => `cccccccc-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const sc = (title: string, id?: string) => ({ ...(id === undefined ? {} : { id }), title, description: "ת", dialogue: "ד", visual: "ח" });
  const out = withSceneIds({ title: "ס", characters: "ד", scenes: [sc("1"), sc("2", A), sc("3", A), { ...sc("4", "x"), extra: 1 } as never] }, next);
  assert.deepEqual(out.scenes.map((s) => s.id), ["cccccccc-0000-4000-8000-000000000001", A, "cccccccc-0000-4000-8000-000000000002", "cccccccc-0000-4000-8000-000000000003"]);
  assert.deepEqual(out.scenes.map((s) => s.title), ["1", "2", "3", "4"]);
  assert.deepEqual(Object.keys(out.scenes[3]).sort(), ["description", "dialogue", "id", "title", "visual"]);
  assert.equal(out.characters, "ד");
});

test("isScene / isStory: המזהה לא נבדק — בלעדיו, מחרוזת או טיפוס אחר — תקין; withSceneIds מחליפה מזהה שאינו UUID", () => {
  const sc = { title: "ס", description: "", dialogue: "", visual: "" };
  assert.equal(isScene(sc), true);
  assert.equal(isScene({ ...sc, id: "aaaaaaaa-0000-4000-8000-000000000001" }), true);
  assert.equal(isScene({ ...sc, id: 7 }), true);
  const legacy = { title: "ס", characters: "", scenes: [{ ...sc, id: null }, { ...sc, id: 7 }] };
  assert.equal(isStory(legacy), true);
  let n = 0;
  assert.deepEqual(withSceneIds(legacy, () => `cccccccc-0000-4000-8000-${String(++n).padStart(12, "0")}`).scenes.map((s) => s.id),
    ["cccccccc-0000-4000-8000-000000000001", "cccccccc-0000-4000-8000-000000000002"]);
  assert.equal(isScene({ ...sc, id: 7, visual: 5 }), false, "התוכן עדיין נבדק");
});

test("storyFromModel: מזהה שהמודל החזיר — גם UUID תקין — לא נשמר; כל סצנה מקבלת מזהה חדש מהשרת, והתוכן והסדר לא משתנים", () => {
  const A = "aaaaaaaa-0000-4000-8000-000000000001";
  let n = 0;
  const next = () => `cccccccc-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const sc = (title: string) => ({ id: A, title, description: "ת", dialogue: "ד", visual: "ח" });
  const out = storyFromModel({ title: "ס", characters: "ד", scenes: [sc("1"), { ...sc("2"), extra: 1 } as never] }, next);
  assert.deepEqual(out.scenes.map((s) => s.id), ["cccccccc-0000-4000-8000-000000000001", "cccccccc-0000-4000-8000-000000000002"]);
  assert.deepEqual(out.scenes.map((s) => s.title), ["1", "2"]);
  assert.deepEqual(Object.keys(out.scenes[1]).sort(), ["description", "dialogue", "id", "title", "visual"]);
  assert.equal(out.characters, "ד");
});
