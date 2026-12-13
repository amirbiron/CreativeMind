/*
 * בדיקות למבנה התוכן של Presentation Studio V2 (lib/studio/deck-outline.ts, ‏DeckOutline v2) ולטביעת האצבע של התוכן
 * (lib/studio/deck-outline-hash.ts): מה עובר ומה נדחה, התקרות מסרבות ולא חותכות, המזהים נשמרים או מוחלפים לפי כלל D1, ושה-hash
 * מכסה את התוכן בלבד.
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { OUTLINE_LIMITS, isDeckOutline, withOutlineIds, type DeckOutlineInput, type OutlineSlide } from "../../lib/studio/deck-outline.ts";
import { slideContentHash } from "../../lib/studio/deck-outline-hash.ts";
import { isUuid } from "../../lib/uuid.ts";

const brief = { role: "evidence", focal: "המספר", show: "עמודה אחת גבוהה", form: "גרף עמודות", density: "דליל", energy: "normal", image: "none" };
// מצגת עם כל שבעת סוגי הבלוקים, בלי מזהים — כמו שה-Architect מחזיר
function sample(): DeckOutlineInput {
  return {
    title: "השקה", governing_thought: "המוצר חוסך שעה ביום", arc: "pyramid", live: true, assumptions: ["הרצאה חיה"],
    slides: [
      { title: "פתיחה", notes: "", visual_brief: { ...brief, role: "opening", image: { subject: "יד על מקלדת", mood: "שקט", why: "מוכר לקהל" } },
        blocks: [{ type: "statement", text: "שעה ביום הולכת לאיבוד" }, { type: "quote", text: "אין לי זמן", attribution: "מנהלת צוות" }] },
      { title: "הנתון", notes: "להדגיש", visual_brief: { ...brief, data_note: "השנה האחרונה" },
        blocks: [{ type: "stat", value: "62%", label: "מהזמן", source: "סקר פנימי" }, { type: "points", items: [{ text: "א" }, { text: "ב" }] }] },
      { title: "לפני ואחרי", notes: "", visual_brief: brief,
        blocks: [{ type: "comparison", columns: [{ label: "היום", items: [{ text: "ידני" }] }, { label: "אחרי", items: [{ text: "אוטומטי" }] }], verdict: "פחות טעויות" }] },
      { title: "איך", notes: "", visual_brief: brief,
        blocks: [{ type: "process", steps: [{ label: "חיבור" }, { label: "הגדרה", detail: "פעם אחת" }] }] },
      { title: "המגמה", notes: "", visual_brief: brief,
        blocks: [{ type: "data", unit: "שעות", source: "דוח רבעוני", takeaway: "עולה", series: [{ label: "חיסכון", points: [{ label: "ינואר", value: 1.5 }, { label: "פברואר", value: 3 }] }] }] },
    ],
  } as DeckOutlineInput;
}
// עותק של הדוגמה עם שינוי אחד, כדי שכל בדיקה תשנה רק את מה שהיא בודקת. any — בכוונה: הבדיקות שוברות את הצורה (שדה חסר, טיפוס
// אחר, ערך מחוץ לרשימה), וזה בדיוק מה שהטיפוסים היו אוסרים
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const changed = (edit: (d: any) => void): unknown => { const d = structuredClone(sample()); edit(d); return d; };

test("isDeckOutline: מצגת עם כל שבעת סוגי הבלוקים עוברת", () => {
  assert.equal(isDeckOutline(sample()), true);
});

test("isDeckOutline: שדה חובה חסר, ריק או מטיפוס אחר — נדחה", () => {
  assert.equal(isDeckOutline(changed((d) => { delete d.governing_thought; })), false, "בלי מחשבת מפתח");
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].title = "   "; })), false, "כותרת של רווחים בלבד");
  assert.equal(isDeckOutline(changed((d) => { d.slides[1].blocks[0].value = 62; })), false, "ערך של נתון כמספר ולא כמחרוזת");
  assert.equal(isDeckOutline(changed((d) => { d.live = "true"; })), false, "live כמחרוזת");
  assert.equal(isDeckOutline(changed((d) => { delete d.slides[2].visual_brief; })), false, "בלי הנחיה חזותית");
  assert.equal(isDeckOutline(changed((d) => { d.slides[1].notes = null; })), false, "הערות null");
  assert.equal(isDeckOutline(null), false);
  assert.equal(isDeckOutline([]), false);
});

test("isDeckOutline: ערכים מרשימה סגורה — רק מה שבה, וטיפוס אחר לא זורק", () => {
  assert.equal(isDeckOutline(changed((d) => { d.arc = "story"; })), false, "arc לא מוכר");
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].visual_brief.role = "intro"; })), false, "role לא מוכר");
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].visual_brief.energy = ["peak"]; })), false, "energy כמערך");
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].blocks[0].type = "chart"; })), false, "סוג בלוק לא מוכר");
});

test("isDeckOutline: שדות רשות — חסר עובר, ריק נדחה", () => {
  assert.equal(isDeckOutline(changed((d) => { delete d.slides[2].blocks[0].verdict; })), true, "השוואה בלי מסקנה");
  assert.equal(isDeckOutline(changed((d) => { d.slides[2].blocks[0].verdict = ""; })), false, "מסקנה ריקה");
  assert.equal(isDeckOutline(changed((d) => { d.slides[1].visual_brief.data_note = null; })), false, "data_note null");
});

test("isDeckOutline: מספרים בגרף — רק סופיים, ועד Number.MAX_SAFE_INTEGER בערך מוחלט (מעבר לו ההפרשים בגרף גולשים)", () => {
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, "3", 1e308, -1e308, Number.MAX_SAFE_INTEGER + 2]) {
    assert.equal(isDeckOutline(changed((d) => { d.slides[4].blocks[0].series[0].points[0].value = value; })), false, String(value));
  }
  assert.equal(isDeckOutline(changed((d) => { d.slides[4].blocks[0].series[0].points[0].value = -2.5; })), true, "מספר שלילי עובר");
  assert.equal(isDeckOutline(changed((d) => { d.slides[4].blocks[0].series[0].points[0].value = -Number.MAX_SAFE_INTEGER; })), true, "בדיוק בתקרה עובר");
});

test("התקרות: בדיוק בתקרה עובר, אחד מעליה נדחה — סירוב ולא חיתוך", () => {
  const L = OUTLINE_LIMITS;
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].title = "א".repeat(L.shortChars); })), true);
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].title = "א".repeat(L.shortChars + 1); })), false, "כותרת ארוכה מדי");
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].blocks[0].text = "א".repeat(L.textChars); })), true);
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].blocks[0].text = "א".repeat(L.textChars + 1); })), false, "משפט ארוך מדי");
  assert.equal(isDeckOutline(changed((d) => { d.slides[1].notes = "א".repeat(L.notesChars + 1); })), false, "הערות ארוכות מדי");
  const input = changed((d) => { d.slides[0].title = "א".repeat(L.shortChars + 1); });
  const before = JSON.stringify(input);
  isDeckOutline(input);
  assert.equal(JSON.stringify(input), before, "הבדיקה לא משנה את הקלט");
});

test("התקרות על מספר הפריטים: מהכרטיס של ה-Architect", () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `נקודה ${i + 1}` }));
  assert.equal(isDeckOutline(changed((d) => { d.slides[1].blocks[1].items = items(1); })), false, "נקודה אחת");
  assert.equal(isDeckOutline(changed((d) => { d.slides[1].blocks[1].items = items(5); })), true, "חמש נקודות");
  assert.equal(isDeckOutline(changed((d) => { d.slides[1].blocks[1].items = items(6); })), false, "שש נקודות");
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].blocks.push({ type: "statement", text: "ג" }, { type: "statement", text: "ד" }); })), false, "ארבעה בלוקים");
  assert.equal(isDeckOutline(changed((d) => { d.slides[0].blocks = []; })), false, "שקופית בלי בלוקים");
  assert.equal(isDeckOutline(changed((d) => { d.slides[2].blocks[0].columns.push({ label: "1" }, { label: "2" }); })), false, "ארבע עמודות");
  assert.equal(isDeckOutline(changed((d) => { d.slides[3].blocks[0].steps = Array.from({ length: 10 }, (_, i) => ({ label: `שלב ${i}` })); })), false, "עשרה שלבים");
  assert.equal(isDeckOutline(changed((d) => { d.slides = []; })), false, "מצגת בלי שקופיות");
  assert.equal(isDeckOutline(changed((d) => { d.slides = Array.from({ length: OUTLINE_LIMITS.slides.max + 1 }, () => d.slides[0]); })), false, "יותר מדי שקופיות");
});

test("withOutlineIds: מזהה לכל שקופית, בלוק ופריט — ייחודי בכל המצגת", () => {
  const out = withOutlineIds(sample());
  const ids: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") { for (const [k, x] of Object.entries(v)) { if (k === "id") ids.push(x as string); else walk(x); } }
  };
  walk(out);
  // 5 שקופיות; 7 בלוקים; 2 נקודות; 2 עמודות ו-2 פריטים; 2 שלבים; סדרה אחת ו-2 נקודות בגרף
  assert.equal(ids.length, 5 + 7 + 2 + 4 + 2 + 3);
  assert.ok(ids.every(isUuid), "כולם UUID");
  assert.equal(new Set(ids).size, ids.length, "אין שני מזהים זהים");
});

test("withOutlineIds: מזהה תקין נשמר; חסר, לא תקין או כפול — מוחלף (הראשון נשאר)", () => {
  const A = "aaaaaaaa-0000-4000-8000-000000000001";
  const input = changed((d) => {
    d.slides[0].id = A;
    d.slides[0].blocks[0].id = A.toUpperCase(); // אותו מזהה באותיות גדולות — כפול
    d.slides[1].id = "slide-2";
    d.slides[1].blocks[1].items[0].id = 7;
  });
  assert.ok(isDeckOutline(input), "מזהים חסרים או לא תקינים לא פוסלים את התוכן");
  let n = 0;
  const out = withOutlineIds(input, () => `bbbbbbbb-0000-4000-8000-00000000000${++n}`);
  assert.equal(out.slides[0].id, A, "המזהה התקין של השקופית נשמר");
  assert.notEqual(out.slides[0].blocks[0].id.toLowerCase(), A, "הכפול (גם באותיות אחרות) קיבל מזהה חדש");
  assert.ok(isUuid(out.slides[1].id) && out.slides[1].id !== "slide-2", "מזהה לא תקין הוחלף");
  assert.ok(isUuid((out.slides[1].blocks[1] as { items: { id: string }[] }).items[0].id), "מזהה מטיפוס אחר הוחלף");
});

test("withOutlineIds: התוכן והסדר נשמרים, שדות לא מוכרים לא עוברים, והקלט לא משתנה", () => {
  const input = changed((d) => { d.extra = 1; d.slides[0].junk = "x"; d.slides[0].blocks[0].style = "bold"; d.slides[0].visual_brief.layout = "grid"; });
  assert.ok(isDeckOutline(input), "שדות לא מוכרים לא פוסלים את התוכן");
  const before = JSON.stringify(input);
  const out = withOutlineIds(input);
  assert.equal(JSON.stringify(input), before, "הקלט לא השתנה");
  const strip = (v: unknown): unknown => (Array.isArray(v) ? v.map(strip) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "id").map(([k, x]) => [k, strip(x)])) : v);
  assert.deepEqual(strip(out), strip(sample()), "אותו תוכן ואותו סדר, בלי השדות הלא מוכרים");
  assert.equal(isDeckOutline(out), true, "התוצאה עדיין תקינה");
});

test("slideContentHash: התוכן קובע — לא סדר המפתחות, לא ההנחיה החזותית ולא מזהה השקופית", () => {
  const deck = withOutlineIds(sample());
  const s = deck.slides[1];
  const h = slideContentHash(s);
  assert.match(h, /^[0-9a-f]{64}$/);
  const reordered = { notes: s.notes, blocks: s.blocks.map((b) => Object.fromEntries(Object.entries(b).reverse())) as typeof s.blocks, title: s.title };
  assert.equal(slideContentHash(reordered), h, "סדר מפתחות אחר — אותו hash");
  const otherIdAndBrief: OutlineSlide = { ...s, id: "cccccccc-0000-4000-8000-000000000001", visual_brief: { ...s.visual_brief, show: "משהו אחר" } };
  assert.equal(slideContentHash(otherIdAndBrief), h, "מזהה והנחיה חזותית אחרים — אותו hash");
  assert.notEqual(slideContentHash({ ...s, title: s.title + "!" }), h, "כותרת אחרת — hash אחר");
  assert.notEqual(slideContentHash({ ...s, notes: "אחרות" }), h, "הערות אחרות — hash אחר");
  const edited = structuredClone(s.blocks);
  (edited[1] as { items: { text: string }[] }).items[0].text = "שונה";
  assert.notEqual(slideContentHash({ ...s, blocks: edited }), h, "פריט אחר — hash אחר");
});
