/*
 * דמויות משותפות לבדיקות של הריצות (tests/runs): שרת HTTP מקומי שמחקה את OpenAI ועונה לפי התפקיד שבהוראות המערכת, ומסד מדומה
 * בזיכרון — טבלאות כמערכים, סינון לפי eq / neq, ו-RPC שמחזירים מה שהבדיקה קבעה. הסמנטיקה של הפונקציות במסד עצמן נבדקת מול Postgres
 * ב-tests/db/runs.sql.mjs ו-tests/db/proposals.sql.mjs. הקובץ אינו בדיקה (אין לו סיומת .test.ts), ולכן node --test לא מריץ אותו לבד.
 */
import { after } from "node:test";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const USER = "11111111-1111-4111-8111-111111111111";
export const RUN = "22222222-2222-4222-8222-222222222222";
export const PROJECT = "33333333-3333-4333-8333-333333333333";
export const STEP = "44444444-4444-4444-8444-444444444444";
export const DOC = "55555555-5555-4555-8555-555555555555";
export const DECK = "66666666-6666-4666-8666-666666666666";
export const BUDGET_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export type Row = Record<string, unknown>;

// ---------- המודל המדומה

export type ModelRequest = { path: string; role: string; body: Row; data: Row | null };
const USAGE = { prompt_tokens: 1000, completion_tokens: 500, prompt_tokens_details: { cached_tokens: 0 }, completion_tokens_details: { reasoning_tokens: 100 } };

/** העלות של תשובה אחת מהמודל המדומה: gpt-6.2-sol, ‏1,000 קלט × 2 + 500 פלט × 10 למיליון = 7,000 מיליוניות */
export const REPLY_COST = 7000;

// המצגת במבנה DeckOutline v2 (presentation@4, ‏lib/studio/deck-outline.ts): בכל שקופית בלוק משפט אחד והנחיה חזותית
export const VISUAL_BRIEF = { role: "evidence", focal: "הטענה", show: "משפט אחד", form: "משפט לבד", density: "דליל", energy: "normal", image: "none" };
export const slides = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `טענה ${i + 1}`, blocks: [{ type: "statement", text: "נקודה" }], notes: "הערה", visual_brief: VISUAL_BRIEF }));
/** השדות של המצגת כולה — מה שנשמר בעמודה outline */
export const OUTLINE = { governing_thought: "בית הקפה הוא הלב של השכונה", arc: "narrative", live: true, assumptions: ["הרצאה חיה"] };
/** תשובה של ה-Architect: מצגת שלמה עם n שקופיות */
export const deck = (n: number, title = "בית הקפה השכונתי") => ({ title, ...OUTLINE, slides: slides(n) });

export const DEFAULT_REPLIES: Readonly<Record<string, string>> = {
  writer: JSON.stringify({ names: ["אורן", "פינה", "הבית", "שחר"].map((name) => ({ name, method: "תיאורי", why: "פשוט", risk: "נפוץ" })), assumptions: ["הקהל מקומי"] }),
  presentation: JSON.stringify(deck(3)),
  reviewer: JSON.stringify({ verdict: "pass", criteria: [{ criterion: "כותרות טענה", pass: true, evidence: "כל הכותרות טענות" }], issues: [] }),
  image: JSON.stringify({ prompt: "A cup of coffee on a wooden table" }),
  director: JSON.stringify({ status: "no_template", reason: "לא הוגדרה תשובה לבדיקה" }),
};

function roleOf(system: string): string {
  if (system.includes("# Role: Flow Writer")) return "writer";
  if (system.includes("# Role: Presentation Architect")) return "presentation";
  if (system.includes("# Role: Quality Reviewer")) return "reviewer";
  if (system.includes("# Role: Image Prompt Engineer")) return "image";
  if (system.includes("# Role: Creative Director")) return "director";
  if (system.includes("# Role: Art Director")) return "art-director";
  if (system.includes("# Role: Slide Designer")) return "slide-designer";
  return "unknown";
}

/** המצב של המודל המדומה: הבקשות שהגיעו, והתשובה לכל תפקיד (reset מחזיר לברירות המחדל) */
export const model = {
  url: "",
  requests: [] as ModelRequest[],
  replies: { ...DEFAULT_REPLIES } as Record<string, string>,
  /** תשובות לפי הסדר לתפקיד (למשל ניסיון ראשון לא תקין ושני תקין): כל קריאה לוקחת את הבאה; כשנגמרות — replies */
  sequence: {} as Record<string, string[]>,
  reset() {
    this.requests = [];
    this.replies = { ...DEFAULT_REPLIES };
    this.sequence = {};
  },
};

const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const body = JSON.parse(raw || "{}") as Row;
    res.writeHead(200, { "content-type": "application/json" });
    if (req.url?.endsWith("/images/generations")) {
      model.requests.push({ path: "images", role: "generator", body, data: null });
      return res.end(JSON.stringify({ data: [{ b64_json: Buffer.from("png").toString("base64") }], usage: { input_tokens: 50, output_tokens: 1000, input_tokens_details: { text_tokens: 50, image_tokens: 0 } } }));
    }
    const messages = body.messages as { role: string; content: string }[];
    const role = roleOf(messages[0]?.content ?? "");
    let data: Row | null = null;
    try { data = JSON.parse(messages[1]?.content ?? "") as Row; } catch { data = null; }
    model.requests.push({ path: "chat", role, body, data });
    const content = model.sequence[role]?.shift() ?? model.replies[role] ?? "{}";
    res.end(JSON.stringify({ id: "x", object: "chat.completion", created: 0, model: "gpt-6.2-sol", choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage: USAGE }));
  });
});
after(() => { server.close(); });
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
model.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;

/** הסביבה לכל בדיקה: המודל המדומה, בלי אדמינים ובלי מודל אחר מהסביבה */
export function resetEnv() {
  model.reset();
  for (const k of ["ADMIN_USER_IDS", "OPENAI_TEXT_MODEL", "OPENAI_IMAGE_MODEL"]) delete process.env[k];
  Object.assign(process.env, { OPENAI_API_KEY: "test-key", OPENAI_BASE_URL: model.url });
}

// ---------- המסד המדומה

export type FakeDbOpts = {
  claim?: unknown; dispatched?: boolean; finished?: boolean; budget?: "user" | "global";
  tables?: Partial<Record<string, Row[]>>; failTable?: string;
  /** תשובות ל-RPC נוספים (למשל create_workflow_run); הארגומנטים נרשמים ב-rpcCalls */
  rpc?: Record<string, (args: Row) => unknown>;
};

/** ערכי ברירת המחדל של עמודות שהמסד ממלא (supabase/schema.sql), כמו ש-PostgREST מחזיר אחרי insert */
const DEFAULTS: Record<string, Row> = {
  action_proposals: { status: "pending", result: null, error_code: null, decided_at: null, finished_at: null },
};

export function fakeDb(opts: FakeDbOpts = {}) {
  const events: string[] = [];
  const finishes: Row[] = [];
  const rpcCalls: { name: string; args: Row }[] = [];
  const inserts: { table: string; row: Row }[] = [];
  const tables: Record<string, Row[]> = {
    workflow_runs: [], workflow_steps: [], projects: [{ id: PROJECT, user_id: USER, title: "בית קפה", description: "", status: "active", brief_version: 0 }],
    documents: [], presentations: [], assets: [], action_proposals: [],
    ...opts.tables,
  } as Record<string, Row[]>;
  let n = 0;
  const db = {
    rpc(name: string, args: Row = {}) {
      events.push(`rpc:${name}`);
      rpcCalls.push({ name, args });
      const ok = (data: unknown) => Promise.resolve({ data, error: null });
      if (opts.rpc?.[name]) return ok(opts.rpc[name](args));
      switch (name) {
        case "claim_workflow_step": return ok(opts.claim);
        case "mark_workflow_step_dispatched": return ok(opts.dispatched ?? true);
        case "finish_workflow_step": finishes.push(args); return ok(opts.finished ?? true);
        case "reserve_ai_budget": return ok(opts.budget ? { ok: false, reason: opts.budget } : { ok: true, id: BUDGET_ID });
        default: return ok(true);
      }
    },
    from(table: string) {
      events.push(`table:${table}`);
      const filters: [string, string, unknown][] = [];
      const inFilters: [string, unknown[]][] = [];
      let insertRow: Row | null = null;
      const run = (): { data: unknown; error: unknown } => {
        if (opts.failTable === table) return { data: null, error: { message: "boom for test", code: "XX000" } };
        if (insertRow) {
          const row = { id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, "0")}`, ...DEFAULTS[table], ...insertRow };
          tables[table] = [...(tables[table] ?? []), row];
          inserts.push({ table, row });
          return { data: row, error: null };
        }
        const rows = (tables[table] ?? []).filter((r) => filters.every(([op, col, val]) => (op === "eq" ? r[col] === val : r[col] !== val))
          && inFilters.every(([col, vals]) => vals.includes(r[col])));
        return { data: rows, error: null };
      };
      const chain = {
        select() { return chain; },
        eq(col: string, val: unknown) { filters.push(["eq", col, val]); return chain; },
        neq(col: string, val: unknown) { filters.push(["neq", col, val]); return chain; },
        in(col: string, vals: unknown[]) { inFilters.push([col, vals]); return chain; },
        order() { return chain; },
        limit() { return chain; },
        insert(row: Row) { insertRow = row; return chain; },
        maybeSingle() { const r = run(); return Promise.resolve(r.error ? r : { data: (r.data as Row[])[0] ?? null, error: null }); },
        single() { const r = run(); return Promise.resolve(r.error ? r : { data: Array.isArray(r.data) ? r.data[0] : r.data, error: null }); },
        then(resolve: (v: unknown) => void) { resolve(run()); },
      };
      return chain;
    },
    storage: { from: () => ({ upload: () => { events.push("storage:upload"); return Promise.resolve({ error: null }); }, remove: () => Promise.resolve({ error: null }) }) },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { db: db as any, events, finishes, rpcCalls, inserts, tables };
}

/** הרצה עם לכידת הלוג — כדי לבדוק מה נרשם (שגיאות ואזהרות), ובלי להציף את הפלט */
export async function quietly<T>(fn: () => Promise<T>): Promise<{ value: T; errors: string[] }> {
  const errors: string[] = [];
  const orig = { error: console.error, warn: console.warn, info: console.info };
  console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ")); };
  console.warn = (...a: unknown[]) => { errors.push(a.map(String).join(" ")); };
  console.info = () => {};
  try {
    return { value: await fn(), errors };
  } finally {
    Object.assign(console, orig);
  }
}
