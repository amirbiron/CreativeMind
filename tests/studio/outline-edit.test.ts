/*
 * בדיקות להוספה בעורך (lib/studio/outline-edit.ts, שלב 5): כל מה שהעורך מוסיף — שקופית, בלוק מכל סוג ופריט בכל רשימה — עובר את הבדיקה של
 * המבנה שהשרת עושה (isDeckOutline), כך שהתצוגה והשמירה ממשיכות לעבוד מיד אחרי ההוספה. והגבולות: רשימה שבנתה הפונקציה עד התקרה עוברת,
 * ואחת מעליה או מתחת למינימום נדחית — אותם גבולות שהכפתורים בעורך שומרים (OutlineBlockFields, ‏page.tsx).
 *     npm test        (או: node --test tests/studio/outline-edit.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OUTLINE_LIMITS, isDeckOutline, withOutlineIds, type Block, type DeckOutline, type DeckOutlineInput } from "../../lib/studio/deck-outline.ts";
import { NEW_SLIDE_BRIEF, newBlock, newColumn, newItem, newPoint, newSeries, newSlide, newStep } from "../../lib/studio/outline-edit.ts";
import { isUuid } from "../../lib/uuid.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const base = withOutlineIds(JSON.parse(readFileSync(root + "tests/fixtures/deck-outline.json", "utf8")) as DeckOutlineInput);
const L = OUTLINE_LIMITS;
const TYPES: Block["type"][] = ["statement", "points", "quote", "stat", "comparison", "process", "data"];
// מצגת עם שקופית חדשה אחת שיש בה הבלוקים האלה
const withBlocks = (...blocks: Block[]): DeckOutline => ({ ...base, slides: [...base.slides, { ...newSlide(), blocks }] });
const times = <T>(n: number, make: () => T) => Array.from({ length: n }, make);

test("newSlide: שקופית חדשה עוברת את הבדיקה של השרת, עם ההנחיה של ברירת המחדל (תפקיד ראיה, אנרגיה רגילה, בלי תמונה)", () => {
  const s = newSlide();
  assert.ok(isDeckOutline({ ...base, slides: [...base.slides, s] }));
  assert.deepEqual(s.visual_brief, NEW_SLIDE_BRIEF);
  assert.deepEqual([s.visual_brief.role, s.visual_brief.energy, s.visual_brief.image], ["evidence", "normal", "none"]);
  assert.notEqual(s.visual_brief, newSlide().visual_brief, "עותק לכל שקופית, לא אותו אובייקט");
});

test("newBlock: בלוק חדש מכל שבעת הסוגים עובר את הבדיקה של השרת", () => {
  for (const type of TYPES) assert.ok(isDeckOutline(withBlocks(newBlock(type))), type);
});

test("המזהים: UUID ייחודי לכל שקופית, בלוק ופריט חדשים — ו-withOutlineIds משאירה אותם כמו שהם", () => {
  const deck = withBlocks(newBlock("comparison"), newBlock("data"), newBlock("process"));
  const fresh = deck.slides.at(-1)!;
  const all: string[] = [fresh.id];
  for (const b of fresh.blocks) {
    all.push(b.id);
    if (b.type === "comparison") for (const c of b.columns) all.push(c.id, ...c.items.map((i) => i.id));
    if (b.type === "data") for (const se of b.series) all.push(se.id, ...se.points.map((p) => p.id));
    if (b.type === "process") all.push(...b.steps.map((s) => s.id));
  }
  assert.ok(all.every(isUuid));
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(withOutlineIds(deck), deck);
});

test("הגבולות של כל רשימה: עד התקרה עם הפריטים החדשים — עובר; אחד מעליה או מתחת למינימום — נדחה", () => {
  // לכל רשימה: בלוק עם n פריטים חדשים, ו-[min, max] מ-OUTLINE_LIMITS
  const lists: [string, (n: number) => Block, { min: number; max: number }][] = [
    ["נקודות", (n) => ({ type: "points", id: crypto.randomUUID(), items: times(n, () => newItem()) }), L.points],
    ["עמודות בהשוואה", (n) => ({ type: "comparison", id: crypto.randomUUID(), columns: times(n, newColumn) }), L.comparisonColumns],
    ["פריטים בעמודה", (n) => ({ type: "comparison", id: crypto.randomUUID(), columns: [newColumn(), { ...newColumn(), items: times(n, () => newItem("פריט חדש")) }] }), L.comparisonItems],
    ["שלבים", (n) => ({ type: "process", id: crypto.randomUUID(), steps: times(n, newStep) }), L.processSteps],
    ["סדרות", (n) => ({ ...(newBlock("data") as Extract<Block, { type: "data" }>), series: times(n, newSeries) }), L.dataSeries],
    ["נקודות בסדרה", (n) => ({ ...(newBlock("data") as Extract<Block, { type: "data" }>), series: [{ ...newSeries(), points: times(n, newPoint) }] }), L.dataPoints],
  ];
  for (const [name, make, { min, max }] of lists) {
    assert.ok(isDeckOutline(withBlocks(make(min))), `${name}: המינימום (${min})`);
    assert.ok(isDeckOutline(withBlocks(make(max))), `${name}: התקרה (${max})`);
    assert.equal(isDeckOutline(withBlocks(make(max + 1))), false, `${name}: אחד מעל התקרה`);
    assert.equal(isDeckOutline(withBlocks(make(min - 1))), false, `${name}: אחד מתחת למינימום`);
  }
  assert.ok(isDeckOutline(withBlocks(...TYPES.slice(0, L.blocks.max).map(newBlock))), "בלוקים: עד התקרה");
  assert.equal(isDeckOutline(withBlocks(...TYPES.slice(0, L.blocks.max + 1).map(newBlock))), false, "בלוקים: אחד מעל התקרה");
  assert.equal(isDeckOutline(withBlocks()), false, "שקופית בלי בלוקים");
  const full = { ...base, slides: [...base.slides, ...times(L.slides.max - base.slides.length, newSlide)] };
  assert.ok(isDeckOutline(full), "שקופיות: עד התקרה");
  assert.equal(isDeckOutline({ ...full, slides: [...full.slides, newSlide()] }), false, "שקופיות: אחת מעל התקרה");
});
