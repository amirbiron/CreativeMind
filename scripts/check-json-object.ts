/*
 * בדיקה של response_format: json_object מול המודל האמיתי — האם gpt-6.2-sol (או OPENAI_TEXT_MODEL) מקבל את הפרמטר,
 * ומחזיר JSON שעובר את אותן בדיקות שהנתיבים מריצים.
 *
 * למה: המצגות ולוחות הסיפור שולחים json_object, ואף אחד לא בדק שהמודל מקבל אותו. דף המודל מציין
 * "structured_outputs", אבל לא את המצב הזה במפורש (docs/ai-and-chat.md, "בעיות פתוחות"). המפרט החדש נשען על פלט
 * מובנה בכל מוחות הסטודיו, ולכן צריך ראיה ולא הנחה.
 *
 * הבקשה זהה לזו של הנתיבים, ולא העתק שלה: אותו textRequest (lib/ai/model.ts), אותו אורך תשובה, אותו response_format,
 * אותן הודעות (presentationMessages / storyboardMessages) ואותן פונקציות בדיקה (isDeckOutline / isStory) — כולן מיובאות
 * מ-lib/studio. כל בקשה רצה פעמיים. עולה כסף: ארבע קריאות, כל אחת עד כ-30,000 טוקני פלט כולל חשיבה.
 *
 * הרצה (צריך OPENAI_API_KEY; ‏OPENAI_TEXT_MODEL אופציונלי, כמו ב-Render):
 *     OPENAI_API_KEY=... npm run check:json-object
 *
 * הפלט: לכל ריצה — האם ה-API קיבל את הבקשה, האם הפלט עבר JSON.parse, האם הוא עבר את פונקציית הבדיקה של הנתיב,
 * מספר השקופיות או הסצנות לעומת מה שהתבקש, finish_reason, ושורת [ai-usage] עם השימוש בטוקנים (logAiUsage, אותה שורה
 * שהנתיבים רושמים בלוג). בסוף שורת סיכום, וקוד יציאה 0 רק אם כל ארבע הריצות עברו הכול.
 * אם ה-API דוחה את json_object, הסקריפט מדפיס את השגיאה ממנו (סטטוס, קוד והודעה) — בלי המפתח ובלי תוכן ההודעות.
 */
import OpenAI, { APIError } from "openai";
import { logAiUsage, textModel, textRequest } from "../lib/ai/model.ts";
import { JSON_OBJECT_FORMAT } from "../lib/studio/response-format.ts";
import { isDeckOutline, outlineProblems } from "../lib/studio/deck-outline.ts";
import { PRESENTATION_ANSWER_TOKENS, presentationMessages } from "../lib/studio/presentation-prompt.ts";
import { isStory } from "../lib/studio/storyboard.ts";
import { STORYBOARD_ANSWER_TOKENS, storyboardMessages } from "../lib/studio/storyboard-prompt.ts";

const RUNS_PER_REQUEST = 2;
// מספר השקופיות והסצנות שהעמודים מציעים כברירת מחדל (app/presentations/page.tsx, ‏app/storyboards/page.tsx)
const COUNT = 6;

type RunResult = {
  label: string;
  accepted: boolean;
  parsed: boolean;
  valid: boolean;
  countOk: boolean;
  finishReason: string | null;
  detail: string;
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** פרטים על הפלט, גם כשהוא לא עבר את הבדיקה — כדי לדעת למה */
function describeDeck(v: unknown): { count: number | null; detail: string } {
  if (!isRecord(v) || !Array.isArray(v.slides)) return { count: null, detail: "אין מערך slides" };
  // סוגי הבלוקים שבמצגת (DeckOutline v2), והבעיות במבנה — הנתיבים שלהן, כמו שהן חוזרות למודל בניסיון השני (outlineProblems)
  const types = new Set(v.slides.flatMap((s) => (isRecord(s) && Array.isArray(s.blocks) ? s.blocks.map((b) => (isRecord(b) ? String(b.type) : "?")) : [])));
  const problems = outlineProblems(v);
  return {
    count: v.slides.length,
    detail: `שקופיות=${v.slides.length}, סוגי בלוקים=${[...types].join("/") || "—"}, בעיות במבנה=${problems.length}${problems.length ? ` (${problems.slice(0, 3).join("; ")})` : ""}`,
  };
}

function describeStory(v: unknown): { count: number | null; detail: string } {
  if (!isRecord(v) || !Array.isArray(v.scenes)) return { count: null, detail: "אין מערך scenes" };
  const emptyVisual = v.scenes.filter((s) => !isRecord(s) || typeof s.visual !== "string" || !s.visual.trim()).length;
  return { count: v.scenes.length, detail: `סצנות=${v.scenes.length}, סצנות בלי הנחיה חזותית=${emptyVisual}` };
}

type Studio = {
  label: string;
  answerTokens: number;
  messages: ReturnType<typeof presentationMessages> | ReturnType<typeof storyboardMessages>;
  check: (v: unknown) => boolean;
  describe: (v: unknown) => { count: number | null; detail: string };
};

/** ריצה אחת: נקודת הקריאה היחידה למודל בסקריפט, באותה צורה של הנתיבים */
async function run(ai: OpenAI, studio: Studio, label: string): Promise<RunResult> {
  const result: RunResult = { label, accepted: false, parsed: false, valid: false, countOk: false, finishReason: null, detail: "" };
  let completion: OpenAI.Chat.Completions.ChatCompletion;
  try {
    completion = await ai.chat.completions.create({
      ...textRequest(studio.answerTokens),
      response_format: JSON_OBJECT_FORMAT,
      messages: studio.messages,
    });
  } catch (err) {
    // הדחייה עצמה היא התשובה שהבדיקה מחפשת, ולכן מודפסת במלואה (בלי מפתח ובלי תוכן): סטטוס, קוד, פרמטר והודעה
    result.detail = err instanceof APIError
      ? `ה-API דחה את הבקשה: ${err.status ?? "-"} ${err.code ?? ""} ${err.param ? `param=${err.param} ` : ""}${err.message}`
      : `הבקשה נכשלה לפני תשובה: ${err instanceof Error ? err.message : String(err)}`;
    return result;
  }
  result.accepted = true;
  logAiUsage(`script check-json-object (${label})`, completion);
  const choice = completion.choices[0];
  result.finishReason = choice?.finish_reason ?? null;
  const content = choice?.message?.content ?? "";
  let data: unknown;
  try {
    data = JSON.parse(content);
    result.parsed = true;
  } catch {
    // JSON לא תקין הוא אחת התוצאות שהסקריפט מדווח עליהן, ולא תקלה בסקריפט — מדפיסים את האורך, לא את התוכן
    result.detail = `הפלט לא עבר JSON.parse (${Array.from(content).length} תווים${result.finishReason === "length" ? ", נקטע: finish_reason=length" : ""})`;
    return result;
  }
  result.valid = studio.check(data);
  const { count, detail } = studio.describe(data);
  result.countOk = count === COUNT;
  result.detail = `${detail} (התבקשו ${COUNT})`;
  return result;
}

if (!process.env.OPENAI_API_KEY) {
  console.error("חסר OPENAI_API_KEY — הבדיקה לא רצה. הרצה: OPENAI_API_KEY=... npm run check:json-object");
  process.exit(2);
}

const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
console.log(`מודל: ${textModel()}, ‏response_format: ${JSON.stringify(JSON_OBJECT_FORMAT)}, ‏${RUNS_PER_REQUEST} ריצות לכל בקשה\n`);

const STUDIOS: Studio[] = [
  {
    label: "מצגת",
    answerTokens: PRESENTATION_ANSWER_TOKENS,
    messages: presentationMessages({ topic: "השקה של בית קפה שכונתי בחיפה", count: COUNT, audience: "תושבי השכונה, גילאי 25–40", project: null }),
    check: isDeckOutline,
    describe: describeDeck,
  },
  {
    label: "לוח סיפור",
    answerTokens: STORYBOARD_ANSWER_TOKENS,
    messages: storyboardMessages({ idea: "דייג זקן מוצא בקבוק עם מכתב מילדותו", count: COUNT, genre: "דרמה", project: null }),
    check: isStory,
    describe: describeStory,
  },
];

const results: RunResult[] = [];
for (let i = 1; i <= RUNS_PER_REQUEST; i++) {
  for (const studio of STUDIOS) results.push(await run(ai, studio, `${studio.label} ${i}`));
}

const mark = (ok: boolean) => (ok ? "כן" : "לא");
console.log("");
for (const r of results) {
  console.log(`${r.label}: ה-API קיבל=${mark(r.accepted)} | JSON.parse=${mark(r.parsed)} | בדיקת הנתיב=${mark(r.valid)} | מספר נכון=${mark(r.countOk)} | finish_reason=${r.finishReason ?? "-"} | ${r.detail}`);
}
const allOk = results.every((r) => r.accepted && r.parsed && r.valid && r.countOk);
console.log(`\nסיכום: ${results.filter((r) => r.accepted && r.parsed && r.valid && r.countOk).length}/${results.length} ריצות עברו הכול.`);
process.exit(allOk ? 0 : 1);
