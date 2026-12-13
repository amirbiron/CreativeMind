/*
 * בדיקות לשירות הכיוון והעיצוב (lib/studio/design/design-service.ts), מול המודל והמסד המדומים של הריצות (tests/runs/fakes.ts): התקציב
 * נספר לכל קריאה בסוג משלה, הבריף והנכסים הזמינים מגיעים למודל, תשובה לא תקינה זורקת אחרי שהתקציב נסגר, והעיצוב עובר ניקוי.
 *     npm test        (או: node --test tests/studio/design-service.test.ts)
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withOutlineIds, type DeckOutlineInput } from "../../lib/studio/deck-outline.ts";
import { designImages, fixDesign, generateDesign, generateDirection, projectAssets } from "../../lib/studio/design/design-service.ts";
import { buildDesign } from "../../lib/studio/design/design.ts";
import type { DeckDesign } from "../../lib/studio/design/types.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { validateDirection, type Direction } from "../../lib/studio/design/direction.ts";
import { PROJECT, REPLY_COST, USER, fakeDb, model, quietly, resetEnv } from "../runs/fakes.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const deck = withOutlineIds(JSON.parse(readFileSync(root + "tests/fixtures/deck-outline.json", "utf8")) as DeckOutlineInput);
const DIRECTION = {
  name_he: "פנקס הקלייה", concept_he: "פנקס עבודה של קולה",
  palette: { background: "#F7F2E9", text: "#2B2118", text_muted: "#6B5B4B", accent: "#A63D1F" },
  type: { display_font: "Frank Ruhl Libre", text_font: "Heebo" },
  tokens: { "--c-bg": "#F7F2E9", "--c-text": "#2B2118", "--f-display": "Frank Ruhl Libre", "--f-text": "Heebo" },
};
const direction = (validateDirection(DIRECTION) as { direction: Direction }).direction;
const project = { id: PROJECT, title: "בית קפה", description: "השקה שכונתית" };
const IMAGE = "77777777-7777-4777-8777-777777777777";
const assets = [
  { id: IMAGE, user_id: USER, project_id: PROJECT, asset_type: "image", metadata: { prompt: "כוס קפה על שולחן עץ" }, created_at: "2026-12-12T00:00:00Z" },
  { id: "88888888-8888-4888-8888-888888888888", user_id: USER, project_id: PROJECT, asset_type: "image", metadata: {}, created_at: "2026-12-11T00:00:00Z" },
];

beforeEach(resetEnv);

test("projectAssets: תמונות הפרויקט עם תיאור; תמונה בלי תיאור לא נשלחת; בלי פרויקט — אין", async () => {
  const fake = fakeDb({ tables: { assets } });
  assert.deepEqual(await projectAssets(fake.db, USER, PROJECT), [{ slot: IMAGE, subject_he: "כוס קפה על שולחן עץ" }]);
  assert.deepEqual(await projectAssets(fake.db, USER, null), []);
});

test("generateDirection: התקציב בסוג art_direction, הבריף, התמונות והגופנים מגיעים למודל, והכיוון חוזר אחרי בדיקה", async () => {
  model.replies["art-director"] = JSON.stringify({ ...DIRECTION, tokens: { ...DIRECTION.tokens, "--c-x": "red;}" } });
  const fake = fakeDb({ tables: { assets } });
  const { value: r } = await quietly(() => generateDirection(fake.db, USER, { deck, audience: "שכנים", project }, "test"));
  assert.ok(r.ok && r.direction.name_he === "פנקס הקלייה" && !("--c-x" in r.direction.tokens), JSON.stringify(r));
  assert.ok(r.ok && r.warnings.length === 1 && r.cost === REPLY_COST);
  const req = model.requests.find((q) => q.role === "art-director");
  assert.equal((req?.data?.project_brief as Record<string, unknown>).audience, "שכנים");
  assert.equal(((req?.data?.project_brief as Record<string, unknown>).project as Record<string, unknown>).title, "בית קפה");
  assert.deepEqual(req?.data?.assets, [{ slot: IMAGE, subject_he: "כוס קפה על שולחן עץ" }]);
  assert.equal((req?.data?.allowed_fonts as unknown[]).length, 16);
  assert.equal((req?.data?.slides as unknown[]).length, deck.slides.length);
  const budget = fake.rpcCalls.filter((c) => c.name === "reserve_ai_budget");
  assert.deepEqual(budget.map((c) => c.args.p_kind), ["art_direction"]);
  assert.ok(!fake.rpcCalls.some((c) => c.name === "reserve_presentation_generation"), "מכסת המצגות לא נספרת שוב");
});

test("generateDirection: כיוון לא תקין — זריקה עם הבעיות, אחרי שהתקציב נסגר", async () => {
  model.replies["art-director"] = JSON.stringify({ ...DIRECTION, type: { display_font: "Comic Sans MS", text_font: "Heebo" } });
  const fake = fakeDb({});
  // quietly משתיק את הלוג ומעביר את החריגה הלאה
  await assert.rejects(quietly(() => generateDirection(fake.db, USER, { deck, audience: "", project: null }, "test")), /invalid direction: type\.display_font/);
  assert.ok(fake.rpcCalls.some((c) => c.name === "settle_ai_budget"), "התקציב נסגר גם כשהתשובה לא תקינה");
});

test("generateDesign: התקציב בסוג slide_design, המצגת עם המזהים והכיוון מגיעים למודל, והעיצוב עובר ניקוי", async () => {
  const [s1] = deck.slides;
  model.replies["slide-designer"] = JSON.stringify({
    css: ".slide{background:var(--c-bg)}",
    slides: deck.slides.map((s) => ({ id: s.id, html: `<section class="slide" data-slide="${s.id}" dir="rtl"><h1>${s.title}</h1><script>alert(1)</script></section>`, css: "" })),
  });
  const fake = fakeDb({ tables: { assets } });
  const { value: r } = await quietly(() => generateDesign(fake.db, USER, { deck, audience: "שכנים", project, direction }, "test"));
  assert.ok(r.ok && Object.keys(r.design.slides).length === deck.slides.length, JSON.stringify(r).slice(0, 300));
  assert.ok(r.ok && !r.design.slides[s1.id].html.includes("script"), "הסקריפט הוסר");
  assert.ok(r.ok && r.warnings.some((w) => /הוסרו/.test(w)));
  const req = model.requests.find((q) => q.role === "slide-designer");
  assert.equal((req?.data?.art_direction as Record<string, unknown>).name_he, "פנקס הקלייה");
  assert.equal(((req?.data?.deck as Record<string, unknown>).slides as { id: string }[])[0].id, s1.id, "המזהים נשלחים למעצב");
  assert.deepEqual(req?.data?.canvas, { width: 1920, height: 1080 });
  assert.deepEqual(fake.rpcCalls.filter((c) => c.name === "reserve_ai_budget").map((c) => c.args.p_kind), ["slide_design"]);
});

test("fixDesign (שלב 3ב): התקציב בסוג slide_design, מצב תיקון עם השקופיות שסומנו בלבד, הגיליון הנעול והבדיקות; רק מה שסומן מוחלף", async () => {
  const [s1, s2, s3] = deck.slides;
  const section = (s: typeof s1, extra = "") => `<section class="slide" data-slide="${s.id}" dir="rtl"><h1>${s.title}</h1>${extra}</section>`;
  const { design } = buildDesign({ css: ".slide{background:var(--c-bg)}", slides: [s1, s2].map((s) => ({ id: s.id, html: section(s), css: "", intent_he: "כוונה" })) }, deck, direction);
  model.replies["slide-designer"] = JSON.stringify({
    css: ".slide{display:none}",
    slides: [{ id: s1.id, html: section(s1, "<script>alert(1)</script>"), css: ".t{color:#111}" }, { id: s3.id, html: section(s3), css: "" }, { id: s2.id, html: "<section>לא סומנה</section>", css: "" }],
  });
  const issues = [{ slide_id: s1.id, checks: [{ check: "overflow" as const, element: "h1#0" }] }, { slide_id: s3.id, checks: [{ check: "not-designed" as const }] }];
  const fake = fakeDb({ tables: { assets } });
  const { value: r } = await quietly(() => fixDesign(fake.db, USER, { deck, audience: "שכנים", project, design, issues }, "test"));
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(r.ok && r.replaced.join() === [s1.id, s3.id].join(), "s1 ו-s3 הוחלפו; s2 חזרה בלי שסומנה — לא");
  assert.ok(r.ok && r.design.css === design.css && r.design.slides[s2.id].html === design.slides[s2.id].html, "הגיליון ו-s2 כמו שהיו");
  assert.ok(r.ok && !r.design.slides[s1.id].html.includes("script"), "המועמד עובר ניקוי");
  const req = model.requests.find((q) => q.role === "slide-designer");
  assert.equal(req?.data?.mode, "fix");
  assert.deepEqual(req?.data?.issues, issues);
  const previous = req?.data?.previous as { css_locked: string; slides: { id: string; html: string; intent_he?: string }[] };
  assert.equal(previous.css_locked, design.css);
  assert.deepEqual(previous.slides.map((x) => x.id), [s1.id], "רק השקופיות שסומנו ויש להן עיצוב; s3 לא עוצבה — בלי גרסה קודמת");
  assert.equal(previous.slides[0].html, design.slides[s1.id].html);
  assert.equal(previous.slides[0].intent_he, "כוונה");
  assert.equal((req?.data?.art_direction as Record<string, unknown>).name_he, "פנקס הקלייה", "הכיוון — מהעיצוב");
  assert.equal(((req?.data?.assets as unknown[]) ?? []).length, 1, "הנכסים הזמינים נשלחים גם בתיקון");
  assert.deepEqual(fake.rpcCalls.filter((c) => c.name === "reserve_ai_budget").map((c) => c.args.p_kind), ["slide_design"]);
});

test("fixDesign: תקציב שנגמר — ok: false בלי קריאה למודל; תשובה שאינה { slides } — זריקה אחרי שהתקציב נסגר", async () => {
  const [s1] = deck.slides;
  const { design } = buildDesign({ css: "", slides: [{ id: s1.id, html: `<section data-slide="${s1.id}"><h1>${s1.title}</h1></section>`, css: "" }] }, deck, direction);
  const issues = [{ slide_id: s1.id, checks: [{ check: "clipped" as const }] }];
  const { value: refused } = await quietly(() => fixDesign(fakeDb({ budget: "global" }).db, USER, { deck, audience: "", project: null, design, issues }, "test"));
  assert.deepEqual(refused, { ok: false, code: "global" });
  assert.equal(model.requests.length, 0);
  model.replies["slide-designer"] = JSON.stringify({ css: "" });
  const fake = fakeDb({});
  await assert.rejects(quietly(() => fixDesign(fake.db, USER, { deck, audience: "", project: null, design, issues }, "test")), /invalid fix/);
  assert.ok(fake.rpcCalls.some((c) => c.name === "settle_ai_budget"), "התקציב נסגר גם כשהתשובה לא תקינה");
});

test("generateDirection ו-generateDesign: תקציב שנגמר — ok: false עם הקוד, בלי קריאה למודל", async () => {
  const fake = fakeDb({ budget: "user" });
  const { value: d } = await quietly(() => generateDirection(fake.db, USER, { deck, audience: "", project: null }, "test"));
  const { value: g } = await quietly(() => generateDesign(fake.db, USER, { deck, audience: "", project: null, direction }, "test"));
  assert.deepEqual(d, { ok: false, code: "user" });
  assert.deepEqual(g, { ok: false, code: "user" });
  assert.equal(model.requests.length, 0);
});

// designImages (שלב 3א): מסד מדומה קטן — שאילתת הנכסים (select … in) ו-createSignedUrls. calls — מה שנשלח, לבדיקה
function imagesDb(rows: { id: string; storage_path: string }[], signed: (paths: string[]) => { path: string; signedUrl: string | null }[]) {
  const calls: { filters: [string, unknown][]; paths: string[] } = { filters: [], paths: [] };
  const query = {
    select: () => query,
    eq: (col: string, v: unknown) => { calls.filters.push([col, v]); return query; },
    in: async (col: string, v: unknown) => { calls.filters.push([col, v]); return { data: rows, error: null }; },
  };
  const db = {
    from: () => query,
    storage: { from: () => ({ createSignedUrls: async (paths: string[]) => { calls.paths = paths; return { data: signed(paths), error: null }; } }) },
  } as unknown as SupabaseClient;
  return { db, calls };
}
const A1 = "6f1c2a9e-3b7d-4c55-9a10-2e8b7f4d0c31", A2 = "7a2d3b0f-4c8e-4d66-8b21-3f9c8a5e1d42";
const imgDesign = (slots: string[]) => ({ v: 1, css: "", slides: { s1: { html: `<section>${slots.map((x) => `<img data-asset="${x}">`).join("")}</section>`, css: "", content_hash: "0".repeat(64) } } }) as unknown as DeckDesign;

test("designImages: רק משבצות של ה-HTML, מנורמלות (slotKey), בסינון לפי משתמש ופרויקט; המפתחות בתשובה — באותיות קטנות", async () => {
  const { db, calls } = imagesDb([{ id: A1, storage_path: "u/p/a1.png" }], (paths) => paths.map((path) => ({ path, signedUrl: `https://s.example/${path}` })));
  const map = await designImages(db, "user-1", "proj-1", imgDesign([A1.toUpperCase(), "not-a-uuid"]));
  assert.deepEqual([...map], [[A1, "https://s.example/u/p/a1.png"]]);
  assert.deepEqual(calls.filters, [["user_id", "user-1"], ["project_id", "proj-1"], ["asset_type", "image"], ["id", [A1]]]);
  assert.deepEqual(await designImages(db, "user-1", null, imgDesign([A1])), new Map(), "בלי פרויקט — אין");
});

test("designImages: נתיב שנשלח לחתימה ולא חזר לו קישור — זריקה (500), ולא תמונה שנעלמת בשקט; בלי הנתיבים בהודעה (K7)", async () => {
  const rows = [{ id: A1, storage_path: "u/p/a1.png" }, { id: A2, storage_path: "u/p/a2.png" }];
  const { db } = imagesDb(rows, (paths) => paths.map((path, i) => ({ path, signedUrl: i === 0 ? `https://s.example/${path}` : null })));
  await assert.rejects(designImages(db, "user-1", "proj-1", imgDesign([A1, A2])), (e: Error) => /no signed URL for 1 of 2 images/.test(e.message) && !e.message.includes("u/p/"));
});
