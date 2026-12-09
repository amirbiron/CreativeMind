/*
 * בדיקות לשכבת הפרומפטים (lib/prompts): נעילת הגרסאות, ההרכבה, ומי מקבל את הבסיס.
 *     npm test        (או: node --test "tests/prompts/*.test.ts")
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compose, type PromptBlock } from "../../lib/prompts/compose.ts";
import { CORE, FOUNDATION, HEBREW_STYLE } from "../../lib/prompts/foundation.ts";
import { lockProblems, withNewBlocks, type VersionLock } from "../../lib/prompts/lock.ts";
import { PROMPT_BLOCKS } from "../../lib/prompts/registry.ts";
import { ASSISTANT_ROLE_BLOCKS, homeSystemPrompt, projectSystemPrompt } from "../../lib/ai/assistants.ts";
import { DOCUMENT_BLOCKS, DOCUMENT_SYSTEM, documentPromptVersions } from "../../lib/documents/ai-actions.ts";
import { PRESENTATION_ROLE } from "../../lib/studio/presentation-prompt.ts";
import { STORYBOARD_ROLE } from "../../lib/studio/storyboard-prompt.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const LOCK = JSON.parse(readFileSync(ROOT + "lib/prompts/versions.lock.json", "utf8")) as VersionLock;

test("כל בלוק בקוד רשום בקובץ הנעילה, והטקסט שלו זהה לגרסה שנרשמה", () => {
  assert.deepEqual(lockProblems(PROMPT_BLOCKS, LOCK), []);
});

test("lockProblems: עריכה של גרסה שפורסמה, בלוק שלא נרשם ומפתח כפול — כולם בעיות", () => {
  const edited: PromptBlock = { ...CORE, text: CORE.text + " " };
  assert.match(lockProblems([edited], LOCK).join(), /core@1: הטקסט של גרסה שפורסמה השתנה — צריך גרסה חדשה \(core@2\)/);
  assert.match(lockProblems([{ id: "brand-new", version: 1, text: "x" }], LOCK).join(), /brand-new@1: בלוק חדש שלא נרשם/);
  assert.match(lockProblems([CORE, CORE], LOCK).join(), /core@1: מופיע פעמיים/);
  assert.match(lockProblems([{ id: "Bad Id", version: 0, text: "x" }], {}).join(), /מזהה או גרסה לא תקינים/);
});

test("withNewBlocks: מוסיף רק בלוקים חדשים, ולעולם לא משנה hash של גרסה שכבר רשומה", () => {
  const edited: PromptBlock = { ...CORE, text: "טקסט אחר" };
  const { lock, added } = withNewBlocks([edited, { id: "new-one", version: 1, text: "x" }], LOCK);
  assert.equal(lock["core@1"], LOCK["core@1"]);
  assert.deepEqual(added, ["new-one@1"]);
  // ולכן אחרי ההוספה, הבלוק הערוך עדיין בעיה
  assert.match(lockProblems([edited], lock).join(), /core@1: הטקסט של גרסה שפורסמה השתנה/);
});

test("compose: שורה ריקה בין בלוקים, tail צמוד לסוף, וגרסאות לפי הסדר", () => {
  const a = { id: "a", version: 1, text: "א" };
  const b = { id: "b", version: 2, text: "ב: " };
  assert.deepEqual(compose([a, b], "{}"), { text: "א\n\nב: {}", versions: ["a@1", "b@2"] });
  assert.deepEqual(compose([]), { text: "", versions: [] });
});

/**
 * גרסה 1 של כל כרטיס תפקיד היא בדיוק ההוראה שהנתיב שלח ב-baseline (evals/runs/2026-12-09-baseline, תמונת המצב של
 * הוראות המערכת). כך ההבדל היחיד בין ה-baseline לשלב 3 הוא הבסיס, וההשוואה ביניהם מודדת אותו ולא שינוי אחר.
 */
test("כרטיסי התפקיד בגרסה 1 זהים להוראות שנשלחו ב-baseline", () => {
  const baseline = JSON.parse(readFileSync(ROOT + "evals/runs/2026-12-09-baseline/results.json", "utf8")) as { prompts: Record<string, string> };
  const sent = new Set(Object.values(baseline.prompts));
  const homeRoles = ASSISTANT_ROLE_BLOCKS.filter((b) => b.id.startsWith("assistant-home-"));
  assert.equal(homeRoles.length, 3);
  for (const role of [...homeRoles, PRESENTATION_ROLE, STORYBOARD_ROLE, DOCUMENT_BLOCKS[0]]) {
    assert.ok(sent.has(role.text), `${role.id}: לא זהה לאף הוראה ב-baseline`);
  }
  // בעוזר של הפרויקט ה-baseline שלח את הכרטיס ואחריו JSON — הכרטיס הוא הקידומת
  const projectRole = ASSISTANT_ROLE_BLOCKS.find((b) => b.id === "assistant-project")!;
  assert.ok([...sent].some((p) => p.startsWith(projectRole.text + "{")), "assistant-project: הקידומת לא נמצאה ב-baseline");
});

test("העוזרים, המצגות ולוחות הסיפור מתחילים בבסיס; העורך לא מקבל אותו בכלל (החלטה מ-9.12.2026)", () => {
  const prefix = CORE.text + "\n\n" + HEBREW_STYLE.text + "\n\n";
  assert.ok(homeSystemPrompt("writing").text.startsWith(prefix));
  const project = projectSystemPrompt({ id: "p", title: "ת", description: "ד" });
  assert.ok(project.text.startsWith(prefix));
  assert.ok(project.text.endsWith('{"id":"p","title":"ת","description":"ד"}'), "הפרויקט אחרי כל הבלוקים — הקידומת הקבועה נשמרת");
  assert.deepEqual(homeSystemPrompt("ideas").versions, ["core@1", "hebrew-style@1", "assistant-home-ideas@1"]);
  assert.equal(FOUNDATION.length, 2);

  assert.ok(!DOCUMENT_SYSTEM.text.includes(CORE.text) && !DOCUMENT_SYSTEM.text.includes(HEBREW_STYLE.text));
  assert.deepEqual(DOCUMENT_SYSTEM.versions, ["document-editor@1"]);
  assert.deepEqual(documentPromptVersions("shorten"), ["document-editor@1", "document-action-shorten@1"]);
  assert.deepEqual(documentPromptVersions("custom"), ["document-editor@1", "document-action-custom@1"]);
});
