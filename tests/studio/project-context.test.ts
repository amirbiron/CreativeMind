/*
 * בדיקות לטעינת הקשר הפרויקט (lib/projects/context.ts): השאילתה מסננת לפי המשתמש ולפי פרויקט שאינו מחוק, מזהה
 * לא תקין לא מגיע למסד, ושגיאה של המסד נזרקת ולא הופכת ל"לא נמצא".
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 * המסד כאן דמה שרושמת את השאילתה. השאילתה האמיתית, כפי ש-supabase-js שולח אותה, נבדקת מול השרת המדומה
 * ב-tests/e2e/ai-routes.e2e.mjs, שמסנן לפי הפילטרים שהגיעו בפועל.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadOwnedProject, projectForModel } from "../../lib/projects/context.ts";
import { EMPTY_BRIEF } from "../../lib/projects/brief.ts";
import { briefOrEmpty } from "../../lib/projects/brief-db.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";

function fakeDb(result: { data: unknown; error: unknown }) {
  const calls: unknown[][] = [];
  const chain = {
    select: (c: string) => { calls.push(["select", c]); return chain; },
    eq: (c: string, v: unknown) => { calls.push(["eq", c, v]); return chain; },
    neq: (c: string, v: unknown) => { calls.push(["neq", c, v]); return chain; },
    maybeSingle: () => { calls.push(["maybeSingle"]); return Promise.resolve(result); },
  };
  const db = { from: (t: string) => { calls.push(["from", t]); return chain; } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { db: db as any, calls };
}

test("השאילתה: הפרויקט, של המשתמש המחובר, ולא מחוק", async () => {
  const { db, calls } = fakeDb({ data: { id: PROJECT, title: "פרויקט", description: "תיאור" }, error: null });
  const project = await loadOwnedProject(db, USER, PROJECT);
  assert.deepEqual(project, { id: PROJECT, title: "פרויקט", description: "תיאור" });
  assert.deepEqual(calls, [
    ["from", "projects"], ["select", "id,title,description"],
    ["eq", "id", PROJECT], ["eq", "user_id", USER], ["neq", "status", "deleted"], ["maybeSingle"],
  ]);
  // הסדר ב-JSON שהעוזר של הפרויקט שולח נשאר id, ‏title, ‏description
  assert.equal(JSON.stringify(project), `{"id":"${PROJECT}","title":"פרויקט","description":"תיאור"}`);
  assert.deepEqual(projectForModel(project!, EMPTY_BRIEF), { title: "פרויקט", description: "תיאור" });
});

test("projectForModel: תיאור ריק ובריף ריק מושמטים; מהבריף — רק השדות שמולאו, בשמות שהמודל רואה", () => {
  assert.deepEqual(projectForModel({ title: "פרויקט", description: "  " }, EMPTY_BRIEF), { title: "פרויקט" });
  const brief = { ...EMPTY_BRIEF, message: "המקום הקבוע שלך", rejected: "שם באנגלית", tone: "  " };
  assert.deepEqual(projectForModel({ title: "פרויקט", description: "" }, brief), { title: "פרויקט", brief: { key_message: "המקום הקבוע שלך", rejected: "שם באנגלית" } });
});

test("לא נמצא (של משתמש אחר, מחוק, או לא קיים): null", async () => {
  const { db } = fakeDb({ data: null, error: null });
  assert.equal(await loadOwnedProject(db, USER, PROJECT), null);
});

test("מזהה שאינו UUID: null, בלי שאילתה", async () => {
  for (const bad of ["abc", "", 5, null, { id: PROJECT }, PROJECT + "x"]) {
    const { db, calls } = fakeDb({ data: { id: PROJECT }, error: null });
    assert.equal(await loadOwnedProject(db, USER, bad), null);
    assert.deepEqual(calls, [], JSON.stringify(bad));
  }
});

test("שגיאה של המסד נזרקת", async () => {
  const { db } = fakeDb({ data: null, error: { message: "connection refused" } });
  await assert.rejects(loadOwnedProject(db, USER, PROJECT), { message: "connection refused" });
});

test("שדות חסרים בשורה לא מגיעים למודל כ-undefined", async () => {
  const { db } = fakeDb({ data: { id: PROJECT, title: null }, error: null });
  assert.deepEqual(await loadOwnedProject(db, USER, PROJECT), { id: PROJECT, title: "", description: "" });
});

test("briefOrEmpty: כשל בקריאה לא מפיל את הנתיב — onError מקבל את השגיאה, והבריף ריק; פרויקט שלא נמצא — ריק בלי שגיאה", async () => {
  const errors: unknown[] = [];
  // מוגדרת לפני ה-assert הראשון: assert.deepEqual מצמצם את הטיפוס של errors, וקריאה מאוחרת ל-push הייתה נכשלת בבדיקת הטיפוסים
  const onError = (err: unknown) => void errors.push(err);
  const failure = new Error("column projects.brief_goal does not exist");
  const { db } = fakeDb({ data: null, error: failure });
  assert.deepEqual(await briefOrEmpty(db, USER, PROJECT, onError), EMPTY_BRIEF);
  assert.deepEqual(errors, [failure]);

  const notFound = fakeDb({ data: null, error: null });
  assert.deepEqual(await briefOrEmpty(notFound.db, USER, PROJECT, onError), EMPTY_BRIEF);
  assert.equal(errors.length, 1);

  const row = { id: PROJECT, brief_goal: "להשיק", brief_audience: "", brief_message: "", brief_tone: "חם", brief_constraints: "", brief_rejected: "", brief_version: 2 };
  const found = fakeDb({ data: row, error: null });
  assert.deepEqual(await briefOrEmpty(found.db, USER, PROJECT, onError), { ...EMPTY_BRIEF, goal: "להשיק", tone: "חם" });
  // הבעלות נבדקת גם כאן, בשאילתה עצמה (K12)
  assert.deepEqual(found.calls.filter((c) => c[0] === "eq" || c[0] === "neq"), [["eq", "id", PROJECT], ["eq", "user_id", USER], ["neq", "status", "deleted"]]);
});
