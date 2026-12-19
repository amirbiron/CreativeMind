/*
 * פעולות העורך של שלב 5 (lib/documents/ai-actions.ts, ‏ai-action-ids.ts, ‏ai-checks.ts): שלוש הפעולות החדשות, הבריף של
 * הפרויקט בהודעה, וההערות שהשרת מחזיר ליד ההצעה. ההערות לא מפילות את הבקשה (החלטה של אמיר, 9.12.2026) — ולכן הבדיקות
 * כאן בודקות מתי הערה מופיעה, ומתי לא: הערה על תוצאה תקינה היא רעש שמלמד את המשתמש להתעלם מהערות.
 *     npm test        (או: node --test tests/ai/document-actions.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DOCUMENT_ACTION_IDS, isDocumentAction } from "../../lib/documents/ai-action-ids.ts";
import { DOCUMENT_ACTIONS, DOCUMENT_BLOCKS, documentActionMessages } from "../../lib/documents/ai-actions.ts";
import { documentWarnings, MAX_FIX_EDIT_RATIO } from "../../lib/documents/ai-checks.ts";
import { wordingEditRatio } from "../../lib/ai/output-checks.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

test("isDocumentAction: שבע הפעולות, ושום דבר אחר — גם לא שם של מתודה של אובייקט", () => {
  assert.deepEqual([...DOCUMENT_ACTION_IDS], ["improve", "shorten", "expand", "fix", "summarize", "simplify", "casual"]);
  for (const id of DOCUMENT_ACTION_IDS) assert.equal(isDocumentAction(id), true, id);
  for (const bad of ["custom", "formalize", "toString", "constructor", "", null, 5, ["fix"]]) assert.equal(isDocumentAction(bad), false, String(bad));
});

test("DOCUMENT_ACTIONS: לכל פעולה ההוראה מהבלוק שלה", () => {
  for (const id of DOCUMENT_ACTION_IDS) {
    const block = DOCUMENT_BLOCKS.find((b) => b.id === `document-action-${id}`);
    assert.ok(block, id);
    assert.equal(DOCUMENT_ACTIONS[id], block.text, id);
  }
});

test("לכל פעולה יש כפתור בעורך (components/documents/AiTools.tsx), ואין כפתור בלי פעולה", () => {
  const code = readFileSync(ROOT + "components/documents/AiTools.tsx", "utf8");
  const list = code.slice(code.indexOf("const ACTIONS = ["), code.indexOf("] as const satisfies"));
  const ids = [...list.matchAll(/\{ id: "([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...ids].sort(), [...DOCUMENT_ACTION_IDS].sort());
});

test("documentActionMessages: הבריף בתגית משלו, כנתון; בלי בריף (או בריף ריק) — בלי הקטע בכלל", () => {
  const withBrief = documentActionMessages({ instruction: DOCUMENT_ACTIONS.casual, text: "שלום", brief: { tone: "חם", rejected: "<b>סלנג</b>" } })[1].content;
  assert.match(withBrief, /הבריף של הפרויקט שהמסמך שייך אליו \(להקשר בלבד\):\n<project_brief>\n\{"tone":"חם","rejected":"\\u003cb\\u003eסלנג\\u003c\/b\\u003e"\}\n<\/project_brief>/);
  // הבריף בא לפני הקטע: ההקשר קודם, והטקסט שעליו עובדים אחריו — כמו שם המסמך והטקסט שלפני הקטע
  assert.ok(withBrief.indexOf("<project_brief>") < withBrief.indexOf("<selection>"));
  for (const brief of [undefined, {}]) {
    const plain = documentActionMessages({ instruction: DOCUMENT_ACTIONS.casual, text: "שלום", brief })[1].content;
    assert.doesNotMatch(plain, /project_brief|הבריף/);
  }
});

const CODE_TEXT = "## התקנה\n\nמריצים את `npm install` ואז פותחים את [המדריך](https://example.com/guide).\n\n- שלב אחד\n- שלב שניים";

test("documentWarnings: הצעה תקינה — בלי הערות, בכל פעולה", () => {
  const sameShape = "## התקנה\n\nמריצים את `npm install`, ואז פותחים את [המדריך](https://example.com/guide).\n\n- שלב 1\n- שלב 2";
  for (const action of ["improve", "simplify", "casual"] as const) assert.deepEqual(documentWarnings(action, CODE_TEXT, sameShape), [], action);
  assert.deepEqual(documentWarnings("fix", "שלום עולם, מה נשמע", "שלום עולם, מה נשמע?"), []);
  assert.deepEqual(documentWarnings("shorten", "א".repeat(100), "א".repeat(50)), []);
  assert.deepEqual(documentWarnings("expand", "א".repeat(100), "א".repeat(200)), []);
  assert.deepEqual(documentWarnings("summarize", "א".repeat(100), "א".repeat(30)), []);
});

test("documentWarnings: קוד או קישור שהשתנו — הערה; בסיכום — לא, כי שם הקוד יכול לרדת", () => {
  const changed = CODE_TEXT.replace("`npm install`", "`npm i`").replace("https://example.com/guide", "https://example.com/other");
  assert.deepEqual(documentWarnings("improve", CODE_TEXT, changed), ["2 קטעי קוד או קישורים מהטקסט המקורי לא מופיעים בהצעה כמו שהיו. כדאי לבדוק לפני שמחליפים."]);
  assert.match(documentWarnings("casual", CODE_TEXT, CODE_TEXT.replace("`npm install`", "npm install"))[0], /^קטע קוד או קישור אחד/);
  assert.deepEqual(documentWarnings("summarize", CODE_TEXT, "מתקינים ופותחים את המדריך."), []);
});

test("documentWarnings: שלד שהשתנה — הערה בפעולות ששומרות מבנה; בהרחבה ובסיכום — לא", () => {
  const noList = "## התקנה\n\nמריצים את `npm install` ואז פותחים את [המדריך](https://example.com/guide). שלב אחד, ואחריו שלב שני.";
  assert.ok(documentWarnings("shorten", CODE_TEXT, noList).includes("המבנה של הקטע השתנה (כותרות, רשימות, טבלאות או בלוקי קוד). כדאי לבדוק לפני שמחליפים."));
  assert.ok(documentWarnings("simplify", CODE_TEXT, noList).some((w) => w.startsWith("המבנה של הקטע השתנה")));
  const withExample = CODE_TEXT + "\n\n```bash\nnpm install\n```";
  assert.equal(documentWarnings("expand", CODE_TEXT, withExample).some((w) => w.startsWith("המבנה")), false);
});

test("documentWarnings: תיקון שגיאות שמתקן תחביר Markdown שבור — בלי הערה על המבנה, כי שינוי המבנה הוא התיקון", () => {
  // מתוך doc-011 (evals/fixtures/document): כותרת בלי רווח אחרי ה-## וטבלה בלי שורת הפרדה מוצגות כפסקאות. המודל מתקן אותן
  // גם בלי הוראה מפורשת (3 מתוך 3 ריצות, ‏evals/runs/2026-12-19-editor-prompts-before*), ואז השלד משתנה בצדק: פסקה ← כותרת וטבלה
  const broken = "##פתיחת הסניף בחיפה\n\nאנו מחקים לכם ביום שישי.\n\n| משקה | מחיר |\n| אספרסו | 12 ₪ |";
  const repaired = "## פתיחת הסניף בחיפה\n\nאנו מחכים לכם ביום שישי.\n\n| משקה | מחיר |\n| --- | --- |\n| אספרסו | 12 ₪ |";
  assert.deepEqual(documentWarnings("fix", broken, repaired), []);
  // המדידה מתעלמת מרווחים ומסימני Markdown משני הצדדים, אבל סופרת כל אות שהשתנתה
  assert.equal(wordingEditRatio("1.להזמין את המאפה\n-חלב", "1. להזמין את המאפה\n- חלב"), 0);
  assert.ok(wordingEditRatio("אנו מחקים לכם", "אנו מחכים לכם")! > 0);
  // ושכתוב בתיקון עדיין מקבל הערה — דרך מרחק העריכה, שנשאר השומר של "תיקון שגיאות"
  assert.ok(documentWarnings("fix", broken, "## סניף חדש נפתח בחיפה\n\nמחכים לכם כבר ביום שישי הקרוב!").some((w) => w.startsWith("תיקון השגיאות שינה יותר מהצפוי")));
});

test("documentWarnings: תיקון שגיאות שמוחק או משנה בלוק תקין — הערה על המבנה, גם כשאף מילה לא השתנתה", () => {
  // מותר לתיקון להוסיף מבנה (תחביר שבור שתוקן), אבל לא להוריד בלוק שהיה תקין במקור
  const list = "### מה צריך לקנות\n\n- חלב שקדים\n- לחמניות";
  const flattened = "### מה צריך לקנות\n\nחלב שקדים לחמניות";
  assert.equal(wordingEditRatio(list, flattened), 0);
  assert.ok(documentWarnings("fix", list, flattened).some((w) => w.startsWith("המבנה של הקטע השתנה")));
  // וכותרת שהרמה שלה השתנתה — גם היא בלוק תקין שהשתנה
  assert.ok(documentWarnings("fix", "## כותרת\n\nטקסט", "### כותרת\n\nטקסט").some((w) => w.startsWith("המבנה של הקטע השתנה")));
});

test("wordingEditRatio: סימני Markdown נמחקים רק כשהם תחביר — מקף, פלוס ונקודתיים בתוך הטקסט הם תוכן", () => {
  assert.ok(wordingEditRatio("טווח של 1-2 שעות", "טווח של 12 שעות")! > 0);
  assert.ok(wordingEditRatio("נפתח ב-10:00", "נפתח ב-1000")! > 0);
  assert.ok(wordingEditRatio("גיל 18+", "גיל 18")! > 0);
  // ותחביר: שורת ההפרדה של טבלה, וסימן בתחילת שורה (גם בלי הרווח שאחריו — זה מה שהתיקון מוסיף)
  assert.equal(wordingEditRatio("| א | ב |\n| 1 | 2 |", "| א | ב |\n|:---|---:|\n| 1 | 2 |"), 0);
  assert.equal(wordingEditRatio("#כותרת\n>ציטוט\n+פריט", "# כותרת\n> ציטוט\n+ פריט"), 0);
});

test("documentWarnings: יחס אורך הפוך לפעולה — הערה עם האחוז", () => {
  assert.deepEqual(documentWarnings("shorten", "א".repeat(100), "א".repeat(97)), ["הקיצור כמעט לא קיצר: ההצעה היא 97% מאורך הקטע המקורי."]);
  assert.deepEqual(documentWarnings("shorten", "א".repeat(100), "א".repeat(20)), ["הקיצור הוריד הרבה: ההצעה היא 20% מאורך הקטע המקורי. כדאי לבדוק שלא נעלם מידע חשוב."]);
  assert.deepEqual(documentWarnings("expand", "א".repeat(100), "א".repeat(105)), ["ההרחבה כמעט לא הוסיפה: ההצעה היא 105% מאורך הקטע המקורי."]);
  assert.deepEqual(documentWarnings("summarize", "א".repeat(100), "א".repeat(85)), ["הסיכום כמעט באורך הקטע המקורי (85%)."]);
  // הגבולות עצמם בתוך הטווח
  assert.deepEqual(documentWarnings("shorten", "א".repeat(100), "א".repeat(95)), []);
  // קיצור קל של טקסט צפוף (doc-009: 82%) הוא תוצאה תקינה של document-action-shorten@2 — בלי הערה
  assert.deepEqual(documentWarnings("shorten", "א".repeat(100), "א".repeat(82)), []);
  assert.deepEqual(documentWarnings("shorten", "א".repeat(100), "א".repeat(30)), []);
});

test("documentWarnings: תיקון שגיאות ששינה יותר מ-15% מהתווים — הערה; קטעים ארוכים מדי לחישוב — בלי הערה, ולא ניחוש", () => {
  assert.equal(MAX_FIX_EDIT_RATIO, 0.15);
  const original = "הפגישה תתקיים ביום שלישי בשעה שש בערב בחדר הישיבות";
  const rewritten = "נפגשים ביום שלישי בערב, בשש, בחדר הישיבות הגדול";
  const ratio = wordingEditRatio(original, rewritten)!;
  assert.ok(ratio > MAX_FIX_EDIT_RATIO, String(ratio));
  assert.deepEqual(documentWarnings("fix", original, rewritten), [`תיקון השגיאות שינה יותר מהצפוי (${Math.round(ratio * 100)}% מהתווים). כדאי לבדוק שלא השתנה ניסוח תקין.`]);
  const long = "א".repeat(6000);
  assert.deepEqual(documentWarnings("fix", long, "ב".repeat(6000)), []);
});
