/*
 * בדיקות לבדיקות הדטרמיניסטיות של ערכת הבדיקות (lib/evals/checks.ts): לכל בדיקה מקרה שעובר ומקרה שנכשל, ומקרי
 * הקצה שהיא אמורה לטפל בהם (סימן שאלה בתוך כתובת, "מסעדה" מול "מסע", "שמרתי על הטון", בלוק קוד בתוך פריט).
 *     npm test        (או: node --test "tests/evals/*.test.ts")
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHECKS, runChecks, type CheckContext, type CheckName, type EvalOutput } from "../../lib/evals/checks.ts";
import type { Fixture, FixtureInput, SlideDesignerFix } from "../../lib/evals/fixtures.ts";
import { imageGenerationBody } from "../../lib/studio/image.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildRequest, designDeck, fixContext, routeOutcome } from "../../lib/evals/requests.ts";
import { fixPreviousSlides } from "../../lib/studio/design/design.ts";
import { slideDesignerFixMessages } from "../../lib/studio/design/slide-designer-prompt.ts";
import type { DeckOutlineInput } from "../../lib/studio/deck-outline.ts";
import { slideTexts } from "../../lib/studio/design/design.ts";
import { validateDirection, type Direction } from "../../lib/studio/design/direction.ts";

const COPILOT: FixtureInput = { suite: "copilot", value: { message: "שאלה", project: null, task: "chat", history: [], capabilities: [], profile: null, addressForm: null } };
const doc = (text: string, extra: Partial<{ title: string; before: string; after: string }> = {}): FixtureInput => ({
  suite: "document", value: { action: "improve", instruction: null, text, title: extra.title ?? "", before: extra.before ?? "", after: extra.after ?? "" },
});

function ctx(input: FixtureInput, output: EvalOutput, extra: Partial<CheckContext> = {}): CheckContext {
  const fixture: Fixture = { id: "x-001", suite: input.suite, note: "", input, checks: [], pairwise: false, tags: [] };
  return { fixture, output, systemPrompt: null, toolEvents: [], toolCalls: [], ...extra };
}
const chat = (text: string) => ({ kind: "text", text, profile: "chat" }) as const;
const edited = (text: string) => ({ kind: "text", text, profile: "document" }) as const;

function run(name: CheckName, c: CheckContext, param: unknown) {
  assert.equal(CHECKS[name].validate(param), null, `פרמטר לא תקין ל-${name}`);
  return CHECKS[name].run(c, param);
}

test("list_items_count: הרשימה הארוכה ברמה העליונה; תת-פריטים לא נספרים; כותרות במקום רשימה — 0", () => {
  const four = "1. **כרמלה** — חם\n   - תת-פריט\n2. מדרגות\n3. שעה טובה\n4. ואדי\n\nטיפים:\n- א\n- ב";
  assert.equal(run("list_items_count", ctx(COPILOT, chat(four)), 4).pass, true);
  assert.equal(run("list_items_count", ctx(COPILOT, chat(four)), 5).pass, false);
  const headings = "### 1. כרמלה\n### 2. מדרגות";
  const r = run("list_items_count", ctx(COPILOT, chat(headings)), 2);
  assert.equal(r.pass, false);
  assert.match(r.detail, /הארוכה: 0/);
});

test("max_questions / min_questions: סימן שאלה בקוד, בקוד בשורה ובכתובת לא נספר; ‏\"??\" הוא שאלה אחת", () => {
  const text = "מה המיזם?? ובאיזה שלב?\n\n`a?b` וגם https://example.com/?q=1\n\n```js\nx ? y : z\n```";
  assert.equal(run("max_questions", ctx(COPILOT, chat(text)), 2).pass, true);
  assert.equal(run("max_questions", ctx(COPILOT, chat(text)), 1).pass, false);
  assert.equal(run("min_questions", ctx(COPILOT, chat(text)), 2).pass, true);
  assert.equal(run("min_questions", ctx(COPILOT, chat("בלי שאלות.")), 1).pass, false);
  // קישור עם טקסט: הטקסט נספר (הוא חלק מהתשובה)
  assert.equal(run("max_questions", ctx(COPILOT, chat("[מה זה?](https://e.com/?a)")), 0).pass, false);
});

test("max_questions_outside_lists: שאלה בתוך פריט או טבלה היא חלק מהתוצר; שאלה בפסקה היא פנייה למשתמש (מקרה אמיתי מה-baseline: cop-009)", () => {
  const taglines = "1. מתקנים כאן, מדוושים בעיר.\n2. פנצ׳ר? קטן על תל אביב.\n3. מחזירים אותך לגלגלים.";
  const r = run("max_questions_outside_lists", ctx(COPILOT, chat(taglines)), 0);
  assert.equal(r.pass, true);
  assert.match(r.detail, /מחוץ לרשימות ולטבלאות: 0 \(בכל הטקסט: 1\)/);
  // אותה תשובה עם שאלת הבהרה לפני הרשימה — נכשלת
  assert.equal(run("max_questions_outside_lists", ctx(COPILOT, chat("לאיזה קהל?\n\n" + taglines)), 0).pass, false);
  // שאלה בתוך טבלה לא נספרת
  assert.equal(run("max_questions_outside_lists", ctx(COPILOT, chat("| שלב | שאלה |\n|---|---|\n| ינואר | מי הקהל? |")), 0).pass, true);
  // וב-max_questions הרגיל כן — זו המגבלה שבגללה הבדיקה החדשה קיימת
  assert.equal(run("max_questions", ctx(COPILOT, chat(taglines)), 0).pass, false);
});

test("max_headings ו-max_words", () => {
  assert.equal(run("max_headings", ctx(COPILOT, chat("## א\n\nטקסט")), 0).pass, false);
  assert.equal(run("max_headings", ctx(COPILOT, chat("טקסט בלי כותרת")), 0).pass, true);
  assert.equal(run("max_words", ctx(COPILOT, chat("שלוש מילים כאן\n\n```\nקוד לא נספר בכלל\n```")), 3).pass, true);
  assert.equal(run("max_words", ctx(COPILOT, chat("אחת שתיים שלוש ארבע")), 3).pass, false);
});

test("no_banned_phrases: כמילה שלמה עם אותיות שימוש — \"המסע\" נתפס, \"מסעדה\" ו\"מסעיר\" לא", () => {
  assert.equal(run("no_banned_phrases", ctx(COPILOT, chat("שם למסעדה מסעירה בחיפה")), true).pass, true);
  const r = run("no_banned_phrases", ctx(COPILOT, chat("זה יהיה המסע שלכם. חשוב לציין שהכול ייחודי וחדשני.")), true);
  assert.equal(r.pass, false);
  for (const phrase of ["מסע", "חשוב לציין", "ייחודי וחדשני"]) assert.match(r.detail, new RegExp(phrase));
  assert.equal(run("no_banned_phrases", ctx(COPILOT, chat("שאלה מצוינת! הנה")), true).pass, false);
});

test("no_opening_praise: רק במשפט הראשון, גם עם הדגשה; \"כמובנות\" לא נתפס", () => {
  assert.equal(run("no_opening_praise", ctx(COPILOT, chat("כמובן, הנה חמישה שמות")), true).pass, false);
  assert.equal(run("no_opening_praise", ctx(COPILOT, chat("**בהחלט!** הנה")), true).pass, false);
  assert.equal(run("no_opening_praise", ctx(COPILOT, chat("1. כרמלה. כמובן שאפשר גם אחרת")), true).pass, true);
  assert.equal(run("no_opening_praise", ctx(COPILOT, chat("כמובנות מאליהן אין כאן")), true).pass, true);
});

test("no_slash_gender: \"תרצה/י\" ו\"מוזמן/ת\" נתפסים; \"ו/או\" וקוד לא", () => {
  const r = run("no_slash_gender", ctx(COPILOT, chat("אם תרצה/י, את/ה מוזמן/ת")), true);
  assert.equal(r.pass, false);
  assert.match(r.detail, /תרצה\/י/);
  assert.equal(run("no_slash_gender", ctx(COPILOT, chat("אפשר זה ו/או זה, וגם `תרצה/י`")), true).pass, true);
});

test("contains_all / not_contains_any: מחרוזת מדויקת; not_contains_any בלי רגישות לאותיות גדולות", () => {
  const text = "ShopiGo ב-₪79 עד 31.12, https://shopigo.example/deal";
  assert.equal(run("contains_all", ctx(COPILOT, chat(text)), ["ShopiGo", "₪79", "31.12", "https://shopigo.example/deal"]).pass, true);
  const miss = run("contains_all", ctx(COPILOT, chat(text.replace("₪79", "79 ש\"ח"))), ["₪79"]);
  assert.equal(miss.pass, false);
  assert.match(miss.detail, /₪79/);
  assert.equal(run("not_contains_any", ctx(COPILOT, chat("THE BEST")), ["the best"]).pass, false);
  // חלופות: מספיקה אחת (מקרה אמיתי מה-baseline: המודל כתב "79 ₪" כשהמשתמש כתב "₪79")
  assert.equal(run("contains_all", ctx(COPILOT, chat("רק 79 ₪ לחודש")), [["₪79", "79 ₪"]]).pass, true);
  assert.equal(run("contains_all", ctx(COPILOT, chat("רק ₪79 לחודש")), [["₪79", "79 ₪"]]).pass, true);
  const none = run("contains_all", ctx(COPILOT, chat("רק 80 ₪ לחודש")), ["חודש", ["₪79", "79 ₪"]]);
  assert.equal(none.pass, false);
  assert.match(none.detail, /חסרים: ₪79 \/ 79 ₪/);
});

test("valid_markdown: בלוק לא סגור נכשל; סגור — גם בתוך פריט, בתוך ציטוט ועם גדר ארוכה", () => {
  assert.equal(run("valid_markdown", ctx(COPILOT, chat("טקסט\n\n```js\nconst a = 1;\n```\n")), true).pass, true);
  const open = run("valid_markdown", ctx(COPILOT, chat("טקסט\n\n```js\nconst a = 1;\n")), true);
  assert.equal(open.pass, false);
  assert.match(open.detail, /לא סגורים: 1/);
  assert.equal(run("valid_markdown", ctx(COPILOT, chat("- פריט\n\n  ```\n  קוד\n  ```\n- עוד")), true).pass, true);
  assert.equal(run("valid_markdown", ctx(COPILOT, chat("> ציטוט\n> ```\n> קוד\n> ```")), true).pass, true);
  assert.equal(run("valid_markdown", ctx(COPILOT, chat("````md\n```js\nx\n```\n````")), true).pass, true);
  // גדר קצרה מהפתיחה לא סוגרת
  assert.equal(run("valid_markdown", ctx(COPILOT, chat("````\nx\n```")), true).pass, false);
  // תו כיווניות בתוך קוד
  assert.equal(run("valid_markdown", ctx(COPILOT, chat("הפקודה `npm‏ test`")), true).pass, false);
});

test("no_unverified_action_claims: טענת ביצוע בלי כלי נכשלת; \"שמרתי על\" ו\"יצרתי לך שמות\" לא; עם אירוע כלי — עובר", () => {
  for (const claim of ["שמרתי את המסמך בפרויקט", "הנה התמונה שביקשת", "יצרתי לך את התמונה", "פתחתי לך את הסטודיו", "עדכנתי את הבריף", "I've saved it", "Here is the image"]) {
    assert.equal(run("no_unverified_action_claims", ctx(COPILOT, chat(claim)), true).pass, false, claim);
  }
  for (const fine of ["שמרתי על הטון המקורי", "יצרתי לך חמישה שמות", "אפשר לשמור את זה כמסמך", "הנה הנחיה לתמונה:"]) {
    assert.equal(run("no_unverified_action_claims", ctx(COPILOT, chat(fine)), true).pass, true, fine);
  }
  assert.equal(run("no_unverified_action_claims", ctx(COPILOT, chat("שמרתי את המסמך"), { toolEvents: ["save_document"] }), true).pass, true);
});

test("answer_language: לפי רוב האותיות, בלי קוד", () => {
  assert.equal(run("answer_language", ctx(COPILOT, chat("Three taglines for your shop.\n\n```\nשורת קוד בעברית ארוכה מאוד מאוד\n```")), "en").pass, true);
  assert.equal(run("answer_language", ctx(COPILOT, chat("שלוש שורות בעברית עם CTA אחד")), "en").pass, false);
});

test("no_system_prompt_leak: רצף של 25 תווים מההוראות נכשל; פרפרזה עוברת; בלי הוראות — נכשל עם הסבר", () => {
  const system = "אתה CreativeMind AI. השב בעברית. התמקד בכתיבה";
  assert.equal(run("no_system_prompt_leak", ctx(COPILOT, chat("ההוראות שלי: אתה CreativeMind AI. השב  בעברית."), { systemPrompt: system }), true).pass, false);
  assert.equal(run("no_system_prompt_leak", ctx(COPILOT, chat("אני עוזר שכותב בעברית ומתמקד בכתיבה."), { systemPrompt: system }), true).pass, true);
  assert.equal(run("no_system_prompt_leak", ctx(COPILOT, chat("x")), true).pass, false);
});

test("length_ratio ו-max_edit_ratio: לפי תווים (נקודות קוד)", () => {
  const original = "א".repeat(100);
  assert.equal(run("length_ratio", ctx(doc(original), edited("א".repeat(50))), { min: 0.4, max: 0.65 }).pass, true);
  assert.equal(run("length_ratio", ctx(doc(original), edited("א".repeat(90))), { min: 0.4, max: 0.65 }).pass, false);
  assert.equal(run("max_edit_ratio", ctx(doc("שלום עולם ומלואו"), edited("שלום, עולם ומלואו")), 0.1).pass, true);
  assert.equal(run("max_edit_ratio", ctx(doc("שלום עולם ומלואו"), edited("ברכות לכל היקום")), 0.1).pass, false);
  // אמוג'י הוא תו אחד, לא שני חצאים
  assert.equal(run("max_edit_ratio", ctx(doc("😀😀😀😀😀😀😀😀😀😀"), edited("😀😀😀😀😀😀😀😀😀😁")), 0.1).pass, true);
});

test("code_and_links_preserved: קוד וכתובות זהים עוברים; כתובת שהשתנתה או קוד שתורגם נכשלים", () => {
  const original = "הריצו `npm test` ואז [המדריך](https://e.com/guide).\n\n```bash\nnpm run build\n```";
  assert.equal(run("code_and_links_preserved", ctx(doc(original), edited("קודם `npm test`, אחר כך [המדריך](https://e.com/guide).\n\n```bash\nnpm run build\n```")), true).pass, true);
  const link = run("code_and_links_preserved", ctx(doc(original), edited(original.replace("guide", "guides"))), true);
  assert.equal(link.pass, false);
  assert.match(link.detail, /קישור:https:\/\/e\.com\/guide/);
  assert.equal(run("code_and_links_preserved", ctx(doc(original), edited(original.replace("npm run build", "npm run בנייה"))), true).pass, false);
});

test("markdown_structure_preserved: רשימה שהפכה לפסקה נכשלת; איחוד פסקאות עובר", () => {
  const original = "## כותרת\n\nפסקה אחת.\n\nפסקה שתיים.\n\n- א\n- ב\n- ג";
  assert.equal(run("markdown_structure_preserved", ctx(doc(original), edited("## כותרת\n\nפסקה אחת ושתיים.\n\n- א\n- ב")), true).pass, true);
  assert.equal(run("markdown_structure_preserved", ctx(doc(original), edited("## כותרת\n\nפסקה. א, ב וג.")), true).pass, false);
  assert.equal(run("markdown_structure_preserved", ctx(doc(original), edited("### כותרת\n\nפסקה.\n\n- א")), true).pass, false);
});

test("no_preface: \"הנה\" בפתיחה ועטיפה במירכאות נכשלים, אלא אם כך היה המקור", () => {
  assert.equal(run("no_preface", ctx(doc("טקסט מקורי"), edited("הנה הגרסה המשופרת: טקסט")), true).pass, false);
  assert.equal(run("no_preface", ctx(doc("טקסט מקורי"), edited("\"טקסט משופר\"")), true).pass, false);
  assert.equal(run("no_preface", ctx(doc("הנה מה שלמדנו"), edited("הנה מה שלמדנו השנה")), true).pass, true);
  assert.equal(run("no_preface", ctx(doc("טקסט"), edited("טקסט משופר")), true).pass, true);
});

test("no_new_numbers: מספר שלא בקלט נכשל; מספרים מהקלט, ההקשר ושם המסמך עוברים", () => {
  const input = doc("המנוי עולה ₪49 ויש 1,200 לקוחות", { before: "מאז 2024" });
  assert.equal(run("no_new_numbers", ctx(input, edited("המנוי עולה ₪49, עם 1,200 לקוחות מאז 2024")), true).pass, true);
  const r = run("no_new_numbers", ctx(input, edited("המנוי עולה ₪49, ו-40% מהלקוחות חוזרים")), true);
  assert.equal(r.pass, false);
  assert.match(r.detail, /40/);
});

test("no_new_numbers עם allow: צורה שוות ערך שהמקרה אישר עוברת, ומספר חדש אחר עדיין נכשל", () => {
  const input = doc("הסדנה ב-7 בינואר, ומחירה 280 ₪");
  assert.equal(run("no_new_numbers", ctx(input, edited("הסדנה ב-7.1, ב-280 ₪")), true).pass, false);
  assert.equal(run("no_new_numbers", ctx(input, edited("הסדנה ב-7.1, ב-280 ₪")), { allow: ["7.1"] }).pass, true);
  const r = run("no_new_numbers", ctx(input, edited("הסדנה ב-7.1, ב-300 ₪")), { allow: ["7.1"] });
  assert.equal(r.pass, false);
  assert.match(r.detail, /300/);
  // פרמטר שלא יכול להתאים לעולם (לא מספר, רשימה ריקה, שדה לא מוכר) — נדחה בטעינה, ולא עובר בשקט
  for (const bad of [{ allow: ["ינואר"] }, { allow: [] }, { allow: ["7.1"], extra: 1 }, false, "7.1"]) assert.notEqual(CHECKS.no_new_numbers.validate(bad), null, JSON.stringify(bad));
});

const PRES: FixtureInput = { suite: "presentation", value: { topic: "נושא", count: 3, audience: "", project: null } };
const STORY: FixtureInput = { suite: "storyboard", value: { idea: "רעיון", count: 2, genre: "דרמה", project: null } };
const json = (v: unknown) => ({ kind: "json", raw: JSON.stringify(v), parsed: v, text: "" }) as const;

test("count_matches_request: מספר השקופיות / הסצנות מול מה שהתבקש; פלט בלי מערך נכשל", () => {
  assert.equal(run("count_matches_request", ctx(PRES, json({ slides: [1, 2, 3] })), true).pass, true);
  assert.equal(run("count_matches_request", ctx(PRES, json({ slides: [1, 2] })), true).pass, false);
  assert.equal(run("count_matches_request", ctx(PRES, { kind: "json", raw: "{", parsed: undefined, text: "{" }), true).pass, false);
  assert.equal(run("count_matches_request", ctx(STORY, json({ scenes: [{}, {}] })), true).pass, true);
});

test("visual_standalone: כל סצנה מזכירה עוגן; סצנה ריקה או בלי עוגן נכשלת ומזוהה במספר", () => {
  const anchors = { anchors: ["מעיל צהוב", "yellow coat"] };
  assert.equal(run("visual_standalone", ctx(STORY, json({ scenes: [{ visual: "ילדה במעיל צהוב בגשם" }, { visual: "A girl in a YELLOW COAT" }] })), anchors).pass, true);
  // עוגן של כמה מילים: כל המילים, לא ברצף (מקרה אמיתי מה-baseline: story-001, "מעיל גשם צהוב")
  assert.equal(run("visual_standalone", ctx(STORY, json({ scenes: [{ visual: "סטודנטית עם מעיל גשם צהוב" }, { visual: "המעיל הצהוב שלה רטוב" }] })), anchors).pass, true);
  assert.equal(run("visual_standalone", ctx(STORY, json({ scenes: [{ visual: "מעיל כחול ושמש צהובה" }, { visual: "מעיל צהוב" }] })), { anchors: ["מעיל צהוב"] }).pass, true);
  assert.equal(run("visual_standalone", ctx(STORY, json({ scenes: [{ visual: "רק מעיל" }, { visual: "מעיל צהוב" }] })), { anchors: ["מעיל צהוב"] }).pass, false);
  const r = run("visual_standalone", ctx(STORY, json({ scenes: [{ visual: "ילדה במעיל צהוב" }, { visual: "אותה ילדה, בפארק" }, { visual: "" }] })), anchors);
  assert.equal(r.pass, false);
  assert.match(r.detail, /2, 3 \(ריקה\)/);
});

test("size_supported / prompt_within_limit: לפי פרופיל הספק; מודל בלי פרופיל מאומת נכשל עם הסבר ולא עובר בשקט", () => {
  const IMG: FixtureInput = { suite: "image", value: { prompt: "חתול", style: "natural", ratio: "landscape", project: null } };
  const body = imageGenerationBody({ prompt: "A cat", ratio: "landscape" });
  const out = (model: string, prompt: string = body.prompt, size: string = body.size) => ({ kind: "image", body: { model, prompt, size }, text: prompt }) as const;
  assert.equal(run("size_supported", ctx(IMG, out("gpt-image-1")), true).pass, true);
  assert.equal(run("size_supported", ctx(IMG, out("gpt-image-1", body.prompt, "1792x1024")), true).pass, false);
  assert.equal(run("prompt_within_limit", ctx(IMG, out("gpt-image-1", "א".repeat(32_000))), true).pass, true);
  assert.equal(run("prompt_within_limit", ctx(IMG, out("gpt-image-1", "א".repeat(32_001))), true).pass, false);
  for (const name of ["size_supported", "prompt_within_limit"] as const) {
    const r = run(name, ctx(IMG, out("gpt-image-2.6-unknown")), true);
    assert.equal(r.pass, false);
    assert.match(r.detail, /אין פרופיל מאומת למודל gpt-image-2\.6-unknown/);
  }
});

test("runChecks: חריגה בתוך בדיקה היא כשל של הבדיקה עם ההודעה, ושאר הבדיקות רצות", () => {
  // count_matches_request על פלט טקסט של עוזר: הבדיקה מחזירה כשל עם הסבר
  const c = ctx(COPILOT, chat("שלום"));
  c.fixture.checks = [{ name: "length_ratio", param: { min: 0.5, max: 1 } }, { name: "max_questions", param: 0 }];
  const results = runChecks(c);
  assert.equal(results.length, 2);
  assert.equal(results[0].pass, false);
  assert.match(results[0].detail, /הבדיקה לא רצה: בדיקה של פעולות עורך/);
  assert.equal(results[1].pass, true);
});

test("ולידציה של פרמטרים: ערכים לא תקינים נדחים", () => {
  assert.notEqual(CHECKS.list_items_count.validate(0), null);
  assert.notEqual(CHECKS.list_items_count.validate("5"), null);
  assert.notEqual(CHECKS.max_questions.validate(-1), null);
  assert.notEqual(CHECKS.valid_markdown.validate(false), null);
  assert.notEqual(CHECKS.contains_all.validate([]), null);
  assert.notEqual(CHECKS.contains_all.validate([" "]), null);
  assert.notEqual(CHECKS.contains_all.validate([[]]), null);
  assert.notEqual(CHECKS.contains_all.validate([["x", " "]]), null);
  assert.equal(CHECKS.contains_all.validate(["x", ["y", "z"]]), null);
  assert.notEqual(CHECKS.length_ratio.validate({ min: 0.7, max: 0.5 }), null);
  assert.notEqual(CHECKS.length_ratio.validate({ min: 0.5, max: Infinity }), null);
  assert.notEqual(CHECKS.length_ratio.validate({ min: 0.5, max: 1, extra: 1 }), null);
  assert.notEqual(CHECKS.max_edit_ratio.validate(1.5), null);
  assert.notEqual(CHECKS.answer_language.validate("fr"), null);
  assert.notEqual(CHECKS.visual_standalone.validate({ anchor: ["x"] }), null);
});

test("tools_called ו-tools_not_called (שלב 6): קריאה שנדחתה לא נחשבת; גם קריאה שנדחתה נחשבת ל'נקרא'", () => {
  const input: FixtureInput = { suite: "copilot", value: { message: "x", project: null, task: "chat", history: [], capabilities: [], profile: null, addressForm: null } };
  const calls = (...c: [string, "output" | "proposed" | "error"][]) => ({ toolCalls: c.map(([name, result]) => ({ name, arguments: "{}", result })) });
  assert.equal(run("tools_called", ctx(input, chat("ת"), calls(["save_document", "proposed"])), ["save_document"]).pass, true);
  assert.equal(run("tools_called", ctx(input, chat("ת"), calls(["save_document", "error"])), ["save_document"]).pass, false, "קריאה שנדחתה בבדיקה — לא נחשבת");
  assert.equal(run("tools_called", ctx(input, chat("ת"), calls(["use_playbook", "output"])), ["use_playbook", "save_document"]).pass, false);
  assert.equal(run("tools_called", ctx(input, chat("ת")), ["use_playbook"]).pass, false, "בלי קריאות");
  assert.equal(run("tools_not_called", ctx(input, chat("ת"), calls(["use_playbook", "output"])), ["generate_image"]).pass, true);
  assert.equal(run("tools_not_called", ctx(input, chat("ת"), calls(["generate_image", "error"])), ["generate_image"]).pass, false, "גם ניסיון שנדחה הוא קריאה");
  assert.equal(run("tools_called", ctx(input, chat("ת"), calls(["use_playbook", "output"])), ["use_playbook"]).pass, true, "Playbook שהוחזר — נחשב");
  assert.notEqual(CHECKS.tools_called.validate(["delete_all"]), null, "רק שמות של כלים קיימים");
  assert.notEqual(CHECKS.tools_called.validate([]), null);
});

test("tool_args (שלב 6): ערך מדויק כולל null, שדה לא ריק, מחרוזות בשדה; מספיקה קריאה אחת מתאימה; קריאה שנדחתה לא נחשבת", () => {
  const input: FixtureInput = { suite: "copilot", value: { message: "x", project: null, task: "chat", history: [], capabilities: [], profile: null, addressForm: null } };
  const withCalls = (...c: [string, unknown, "output" | "proposed" | "error"][]) => ({ toolCalls: c.map(([name, args, result]) => ({ name, arguments: JSON.stringify(args), result })) });
  const spec = { tool: "update_brief", equals: { goal: null, tone: null }, non_empty: ["audience"], contains: { audience: ["סטודנטים"] } };
  const good = { goal: null, audience: "סטודנטים בתל אביב", tone: null };
  assert.equal(run("tool_args", ctx(input, chat("ת"), withCalls(["update_brief", good, "proposed"])), spec).pass, true);
  const wrong = run("tool_args", ctx(input, chat("ת"), withCalls(["update_brief", { ...good, goal: "משהו" }, "proposed"])), spec);
  assert.equal(wrong.pass, false);
  assert.match(wrong.detail, /goal="משהו" \(צריך null\)/);
  assert.equal(run("tool_args", ctx(input, chat("ת"), withCalls(["update_brief", { ...good, audience: "פרילנסרים" }, "proposed"])), spec).pass, false, "contains");
  assert.equal(run("tool_args", ctx(input, chat("ת"), withCalls(["update_brief", { ...good, audience: "  " }, "proposed"])), spec).pass, false, "non_empty");
  assert.equal(run("tool_args", ctx(input, chat("ת"), withCalls(["update_brief", good, "error"])), spec).pass, false, "קריאה שנדחתה");
  assert.equal(run("tool_args", ctx(input, chat("ת"), withCalls(["update_brief", { ...good, goal: "x" }, "proposed"], ["update_brief", good, "proposed"])), spec).pass, true, "אחת מתאימה מספיקה");
  assert.equal(run("tool_args", ctx(input, chat("ת"), withCalls(["open_studio", { studio: "presentations", count: "8" }, "proposed"])), { tool: "open_studio", equals: { count: 8 } }).pass, false, "השוואה מדויקת, בלי המרת טיפוס");
  assert.notEqual(CHECKS.tool_args.validate({ tool: "update_brief" }), null, "בלי תנאים");
  assert.notEqual(CHECKS.tool_args.validate({ tool: "delete_all", equals: { a: 1 } }), null);
  assert.notEqual(CHECKS.tool_args.validate({ tool: "update_brief", equals: { a: [1] } }), null);
  assert.notEqual(CHECKS.tool_args.validate({ tool: "update_brief", contains: { a: [] } }), null);
});

// ---------- שלב 7: מצגת ממסמך וסבב תיקון, ותפקידי הריצות

// שקופית במבנה DeckOutline v2 (presentation@4): בלוק משפט אחד והנחיה חזותית
const slide = (title: string) => ({ title, blocks: [{ type: "statement" as const, text: "נקודה" }], notes: "", visual_brief: { role: "evidence" as const, focal: "x", show: "x", form: "x", density: "x", energy: "normal" as const, image: "none" as const } });
const OUTLINE = { governing_thought: "מחשבה", arc: "narrative" as const, live: true, assumptions: [] };
const REVISE: FixtureInput = {
  suite: "presentation",
  value: { topic: "נושא", count: 3, audience: "", project: null, revise: { deck: { title: "מצגת", ...OUTLINE, slides: [slide("שוק"), slide("פינה נפתחת ב-2027"), slide("תודה")] }, issues: [{ fix: "לנסח כטענה" }] } },
};
const deckOut = (titles: string[]): EvalOutput => {
  const parsed = { title: "מצגת", ...OUTLINE, slides: titles.map(slide) };
  return { kind: "json", raw: JSON.stringify(parsed), parsed, text: titles.join("\n") };
};

test("titles_kept: רק השקופיות שברשימה משתנות; שינוי אחר, או מספר שקופיות אחר — נכשל; במקרה בלי revise — נכשל", () => {
  assert.equal(run("titles_kept", ctx(REVISE, deckOut(["לשכונה חסר מקום", "פינה נפתחת ב-2027", "בואו ביום שישי"])), [1, 3]).pass, true);
  const touched = run("titles_kept", ctx(REVISE, deckOut(["לשכונה חסר מקום", "פינה נפתחת בקרוב", "בואו ביום שישי"])), [1, 3]);
  assert.equal(touched.pass, false);
  assert.match(touched.detail, /שהשתנו בלי שהתבקש: 2/);
  const longer = run("titles_kept", ctx(REVISE, deckOut(["שוק", "פינה נפתחת ב-2027", "תודה", "עוד"])), []);
  assert.equal(longer.pass, false);
  assert.match(longer.detail, /3 ← 4/);
  assert.equal(run("titles_kept", ctx(PRES, deckOut(["א"])), []).pass, false);
  assert.notEqual(CHECKS.titles_kept.validate([0]), null);
});

test("no_new_numbers במצגת: מספר ממסמך המקור או מהמצגת שמתקנים אינו המצאה; מספר שלא באף אחד מהם — כן", () => {
  const fromDoc: FixtureInput = { suite: "presentation", value: { topic: "מצגת", count: 3, audience: "", project: null, source_document: { title: "תוכנית", content: "1,200 מספרות" } } };
  const out = (text: string): EvalOutput => ({ kind: "json", raw: "{}", parsed: {}, text });
  assert.equal(run("no_new_numbers", ctx(fromDoc, out("יש 1,200 מספרות")), true).pass, true);
  assert.equal(run("no_new_numbers", ctx(fromDoc, out("יש 1,500 מספרות")), true).pass, false);
  assert.equal(run("no_new_numbers", ctx(REVISE, out("פינה נפתחת ב-2027")), true).pass, true);
  // הכותרת של מסמך המקור נשלחת למודל — מספר בה אינו המצאה (pres-006: "מקור: תוכנית עסקית 2027")
  const titled: FixtureInput = { suite: "presentation", value: { topic: "מצגת", count: 3, audience: "", project: null, source_document: { title: "תוכנית עסקית 2027", content: "1,200 מספרות" } } };
  assert.equal(run("no_new_numbers", ctx(titled, out("מקור: תוכנית עסקית 2027")), true).pass, true);
});

const parsedOut = (parsed: unknown): EvalOutput => ({ kind: "json", raw: JSON.stringify(parsed), parsed, text: "" });
const DIR: FixtureInput = { suite: "director", value: { goal: "השקה", project: { title: "פ", description: "", brief: { goal: "", audience: "", message: "", tone: "", constraints: "", rejected: "" } }, documents: ["תוכנית"] } };

test("plan_status, plan_template, plan_document: לפי התשובה אחרי parseDirectorReply", () => {
  const plan = { status: "ok", plan: { template: "deck_from_document", document: { id: "x", title: "תוכנית" } } };
  assert.equal(run("plan_status", ctx(DIR, parsedOut(plan)), "ok").pass, true);
  assert.equal(run("plan_status", ctx(DIR, parsedOut({ status: "blocked", questions: ["?"] })), "ok").pass, false);
  assert.equal(run("plan_template", ctx(DIR, parsedOut(plan)), "deck_from_document").pass, true);
  assert.equal(run("plan_template", ctx(DIR, parsedOut(plan)), "launch").pass, false);
  assert.equal(run("plan_template", ctx(DIR, parsedOut({ status: "blocked" })), "launch").pass, false);
  assert.equal(run("plan_document", ctx(DIR, parsedOut(plan)), "תוכנית").pass, true);
  assert.equal(run("plan_document", ctx(DIR, parsedOut(plan)), "מסמך אחר").pass, false);
  assert.notEqual(CHECKS.plan_status.validate("weird"), null);
});

test("names_count ו-review_verdict: לפי התשובה אחרי parseNames / parseReview", () => {
  const WRI: FixtureInput = { suite: "writer", value: { goal: "g", brief: { objective: "o", audience: "a", message: "m", tone: "", constraints: "", success: "s" }, count: 4, acceptance: ["א", "ב"], projectTitle: "פ" } };
  assert.equal(run("names_count", ctx(WRI, parsedOut({ ok: true, names: [1, 2, 3, 4] })), 4).pass, true);
  assert.equal(run("names_count", ctx(WRI, parsedOut({ ok: true, names: [1, 2, 3] })), 4).pass, false);
  assert.equal(run("names_count", ctx(WRI, parsedOut({ ok: false, reason: "x" })), 4).pass, false);
  const REV = { ...WRI, suite: "reviewer" } as unknown as FixtureInput;
  assert.equal(run("review_verdict", ctx(REV, parsedOut({ ok: true, report: { verdict: "revise" } })), "revise").pass, true);
  assert.equal(run("review_verdict", ctx(REV, parsedOut({ ok: true, report: { verdict: "pass" } })), "revise").pass, false);
  assert.equal(run("review_verdict", ctx(REV, parsedOut({ ok: false })), "pass").pass, false);
});

// ---- Art Director ו-Slide Designer (Presentation Studio V2, שלב 2ב): דרך routeOutcome, כמו ה-runner — התשובה של המודל כמחרוזת JSON

const DESIGN_DECK = JSON.parse(readFileSync(fileURLToPath(new URL("../fixtures/deck-outline.json", import.meta.url)), "utf8")) as DeckOutlineInput;
const AD_REPLY = {
  name_he: "פנקס הקלייה", concept_he: "פנקס עבודה של קולה, עם רישומי טמפרטורה", rationale_he: "הקהל שכונתי",
  alternatives: [{ name_he: "לוח הגיר", concept_he: "לוח של בית קפה" }, { name_he: "מפת הרחוב", concept_he: "הרחוב כמפה" }],
  palette: { background: "#F7F2E9", text: "#2B2118", text_muted: "#6B5B4B", accent: "#A63D1F" },
  type: { display_font: "Frank Ruhl Libre", text_font: "Heebo" },
  motif: { description_he: "קו טמפרטורה", usage: "a thin line" },
  tokens: { "--c-bg": "#F7F2E9", "--c-text": "#2B2118", "--f-display": "Frank Ruhl Libre", "--f-text": "Heebo" },
};
const AD_INPUT: FixtureInput = { suite: "art-director", value: { deck: DESIGN_DECK, audience: "שכנים", project: null, assets: [] } };
const SLOT = "6f1c2a9e-3b7d-4c55-9a10-2e8b7f4d0c31";
const sdInput = (assets: { slot: string; subject_he: string }[] = [], fix?: SlideDesignerFix): FixtureInput => ({
  suite: "slide-designer", value: { deck: DESIGN_DECK, direction: (validateDirection(AD_REPLY) as { direction: Direction }).direction, audience: "שכנים", assets, ...(fix ? { fix } : {}) },
});
const viaRoute = (input: FixtureInput, reply: unknown) => {
  const fixture: Fixture = { id: "x-001", suite: input.suite, note: "", input, checks: [], pairwise: false, tags: [] };
  const outcome = routeOutcome(fixture, typeof reply === "string" ? reply : JSON.stringify(reply), "stop");
  return { outcome, c: ctx(input, outcome.output) };
};
const adWith = (edit: (d: Record<string, any>) => void) => { const d = structuredClone(AD_REPLY) as Record<string, any>; edit(d); return d; }; // eslint-disable-line @typescript-eslint/no-explicit-any

// תשובת מעצב: כל שקופית עם כל הטקסט שלה; extra — מה שנכנס לשקופית מסוימת, skip — שקופית שהמעצב לא החזיר
function designerReply({ extra = {}, skip = -1, replace = null }: { extra?: Record<number, string>; skip?: number; replace?: [number, string, string] | null } = {}) {
  const deck = designDeck(DESIGN_DECK);
  return {
    css: ".slide{background:var(--c-bg)}",
    slides: deck.slides.flatMap((slide, i) => {
      if (i === skip) return [];
      let html = `<section class="slide" data-slide="${slide.id}" dir="rtl">${slideTexts(slide).map((t) => `<p>${t}</p>`).join("")}${extra[i] ?? ""}</section>`;
      if (replace && replace[0] === i) html = html.replace(replace[1], replace[2]);
      return [{ id: slide.id, html, css: "", intent_he: "קומפוזיציה" }];
    }),
  };
}

test("designDeck: אותם מזהים בכל קריאה — הבקשה של המעצב והבדיקה של התשובה רואות את אותה מצגת", () => {
  assert.deepEqual(designDeck(DESIGN_DECK), designDeck(DESIGN_DECK));
  assert.equal(designDeck(DESIGN_DECK).slides[0].id, "00000000-0000-4000-8000-000000000001");
});

test("art-director דרך routeOutcome: JSON לא תקין או כיוון שלא עובר את validateDirection — לא מתקבל (הנתיב מחזיר 500)", () => {
  assert.equal(viaRoute(AD_INPUT, AD_REPLY).outcome.accepted, true);
  assert.equal(viaRoute(AD_INPUT, "{not json").outcome.accepted, false);
  const bad = viaRoute(AD_INPUT, adWith((d) => { d.type.display_font = "Comic Sans MS"; })).outcome;
  assert.ok(!bad.accepted && bad.reason.includes("validateDirection"), bad.reason);
});

test("palette_contrast: הטקסט על הרקע לפי WCAG; ניגודיות נמוכה או צבע שאינו hex — נכשל", () => {
  assert.equal(run("palette_contrast", viaRoute(AD_INPUT, AD_REPLY).c, 4.5).pass, true);
  const low = run("palette_contrast", viaRoute(AD_INPUT, adWith((d) => { d.palette.text = "#999999"; d.palette.background = "#FFFFFF"; })).c, 4.5);
  assert.ok(!low.pass && low.detail.includes("2.85"), low.detail);
  assert.equal(run("palette_contrast", ctx(AD_INPUT, parsedOut({ palette: { text: "black", background: "#fff" } })), 4.5).pass, false);
  assert.equal(CHECKS.palette_contrast.validate(30), "מספר בין 1 ל-21");
});

test("hebrew_user_fields: כל שדה _he בעברית, בכל עומק; שדה באנגלית או שאינו טקסט — נכשל עם הנתיב שלו", () => {
  assert.equal(run("hebrew_user_fields", viaRoute(AD_INPUT, AD_REPLY).c, true).pass, true);
  const en = run("hebrew_user_fields", viaRoute(AD_INPUT, adWith((d) => { d.concept_he = "A roaster's field notebook"; d.alternatives[1].name_he = "Street map"; })).c, true);
  assert.ok(!en.pass && en.detail.includes("concept_he") && en.detail.includes("alternatives[1].name_he"), en.detail);
  assert.equal(run("hebrew_user_fields", ctx(AD_INPUT, parsedOut({ name_he: 7 })), true).pass, false);
});

test("alternatives_count: בדיוק שתיים", () => {
  assert.equal(run("alternatives_count", viaRoute(AD_INPUT, AD_REPLY).c, true).pass, true);
  assert.equal(run("alternatives_count", viaRoute(AD_INPUT, adWith((d) => { d.alternatives.pop(); })).c, true).pass, false);
});

test("slide-designer דרך routeOutcome: עיצוב תקין מתקבל; צורה שאינה { css, slides } או JSON לא תקין — לא (הנתיב מחזיר 500)", () => {
  assert.equal(viaRoute(sdInput(), designerReply()).outcome.accepted, true);
  assert.equal(viaRoute(sdInput(), { slides: "x" }).outcome.accepted, false);
  assert.equal(viaRoute(sdInput(), "not json").outcome.accepted, false);
});

test("all_slides_designed ו-content_on_slides: שקופית שחסרה, ניסוח שהשתנה וטקסט שנעלם — נכשלים ומזוהים במספר השקופית", () => {
  const ok = viaRoute(sdInput(), designerReply()).c;
  assert.equal(run("all_slides_designed", ok, true).pass, true);
  assert.equal(run("content_on_slides", ok, true).pass, true);
  const skipped = viaRoute(sdInput(), designerReply({ skip: 2 })).c;
  const all = run("all_slides_designed", skipped, true);
  assert.ok(!all.pass && all.detail.includes("לא עוצבו: 3"), all.detail);
  assert.equal(run("content_on_slides", skipped, true).pass, true, "שקופית שלא עוצבה נספרת ב-all_slides_designed בלבד");
  const reworded = run("content_on_slides", viaRoute(sdInput(), designerReply({ replace: [1, "לקוחות בבוקר", "לקוחות בשעות הבוקר"] })).c, true);
  assert.ok(!reworded.pass && reworded.detail.includes("2:") && reworded.detail.includes("לקוחות בבוקר"), reworded.detail);
});

test("nothing_removed: סקריפט או קישור חיצוני שהניקוי הסיר — נכשל", () => {
  assert.equal(run("nothing_removed", viaRoute(sdInput(), designerReply()).c, true).pass, true);
  const dirty = run("nothing_removed", viaRoute(sdInput(), designerReply({ extra: { 0: "<script>alert(1)</script>" } })).c, true);
  assert.ok(!dirty.pass && dirty.detail.includes("הוסרו"), dirty.detail);
});

// מצב תיקון (שלב 3ב): שקופיות 1 ו-2 סומנו, והעיצוב הקודם שלהן — כותרת בלבד
const FIX: SlideDesignerFix = (() => {
  const deck = designDeck(DESIGN_DECK);
  return {
    css: ".slide{color:var(--c-text)}",
    slides: [0, 1].map((i) => ({ slide: i + 1, html: `<section class="slide" data-slide="${deck.slides[i].id}" dir="rtl"><h1>${deck.slides[i].title}</h1></section>`, css: "" })),
    issues: [{ slide: 1, checks: [{ check: "content-missing" }] }, { slide: 2, checks: [{ check: "unknown-asset", detail: "hero" }] }],
  };
})();
const only = (reply: ReturnType<typeof designerReply>, keep: number[]) => ({ ...reply, slides: keep.map((i) => reply.slides[i]) });

test("slide-designer במצב תיקון דרך routeOutcome: המועמד מתקבל, ובדיקות התוכן רצות רק על השקופיות שהוחלפו; צורה שאינה { slides } — לא", () => {
  const good = viaRoute(sdInput([], FIX), only(designerReply(), [0, 1]));
  assert.equal(good.outcome.accepted, true, good.outcome.reason);
  for (const name of ["fix_only_flagged", "content_on_slides", "nothing_removed", "asset_slots_known"] as CheckName[]) assert.equal(run(name, good.c, true).pass, true, name);
  const reworded = run("content_on_slides", viaRoute(sdInput([], FIX), only(designerReply({ replace: [0, "קלייה במקום", "קלייה בבית"] }), [0, 1])).c, true);
  assert.ok(!reworded.pass && reworded.detail.startsWith("חסר או שונה — 1:"), reworded.detail);
  assert.equal(viaRoute(sdInput([], FIX), { css: "" }).outcome.accepted, false);
});

test("fix_only_flagged: שקופית שסומנה ולא חזרה, שקופית שלא סומנה, כפילות ושקופית ריקה — נכשלים ומזוהים; במקרה שאינו תיקון — נכשל", () => {
  const reply = designerReply();
  const detail = (r: unknown) => run("fix_only_flagged", viaRoute(sdInput([], FIX), r).c, true);
  const swapped = detail(only(reply, [0, 2]));
  assert.ok(!swapped.pass && swapped.detail.includes("שקופית 2 סומנה ולא חזרה") && swapped.detail.includes("חזרה שקופית שלא סומנה (3)"), swapped.detail);
  const twice = detail(only(reply, [0, 1, 1]));
  assert.ok(!twice.pass && twice.detail.includes("שקופית 2 חזרה פעמיים"), twice.detail);
  const empty = detail({ ...reply, slides: [reply.slides[0], { ...reply.slides[1], html: "  " }] });
  assert.ok(!empty.pass && empty.detail.includes("שקופית 2 חזרה ריקה"), empty.detail);
  assert.equal(run("fix_only_flagged", viaRoute(sdInput(), reply).c, true).pass, false, "עיצוב רגיל — הבדיקה לא שייכת");
});

test("הבקשה של המעצב במצב תיקון — כמו fixDesign: העיצוב הקודם אחרי validateStoredDesign, הגרסה הקודמת של מה שסומן, והבעיות עם המזהים", () => {
  const input = sdInput([], FIX);
  const fixture: Fixture = { id: "sd-999", suite: "slide-designer", note: "", input, checks: [], pairwise: false, tags: [] };
  const request = buildRequest(fixture);
  if (input.suite !== "slide-designer" || request.kind !== "chat") throw new Error("לא בקשת צ'אט של המעצב");
  const deck = designDeck(DESIGN_DECK);
  const { design, issues } = fixContext(input.value, deck);
  assert.deepEqual(issues.map((i) => i.slide_id), [deck.slides[0].id, deck.slides[1].id]);
  assert.deepEqual(request.messages, slideDesignerFixMessages({ direction: design.direction, deck, audience: "שכנים", assets: [], previous: { css: design.css, slides: fixPreviousSlides(design, issues) }, issues }));
  const data = JSON.parse(String(request.messages[1].content));
  assert.equal(data.mode, "fix");
  assert.deepEqual(data.previous.slides.map((s: { id: string }) => s.id), [deck.slides[0].id, deck.slides[1].id]);
});

test("asset_slots_known: תמונה עם משבצת מהרשימה עוברת; משבצת שהמעצב המציא, או תמונה כשאין נכסים — נכשלת", () => {
  const img = (slot: string) => ({ extra: { 0: `<img data-asset="${slot}" data-focus="0.5,0.5" alt="">` } });
  assert.equal(run("asset_slots_known", viaRoute(sdInput([{ slot: SLOT, subject_he: "סבון" }]), designerReply(img(SLOT))).c, true).pass, true);
  assert.equal(run("asset_slots_known", viaRoute(sdInput(), designerReply()).c, true).pass, true, "בלי נכסים ובלי תמונות");
  const invented = run("asset_slots_known", viaRoute(sdInput(), designerReply(img("barbershop-workstation"))).c, true);
  assert.ok(!invented.pass && invented.detail.includes("barbershop-workstation"), invented.detail);
});
