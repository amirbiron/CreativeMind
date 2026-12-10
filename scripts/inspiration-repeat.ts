/**
 * בדיקת החזרתיות של ההשראה (ההצעה של ג'נספארק, "מה הייתי עושה מחר בבוקר", סעיף 4): 20 לחיצות רצופות על אותו פרופיל, כשכל
 * לחיצה מקבלת כ"כבר הוצע" את 5 ההצעות האחרונות ואילוץ אקראי חדש — בדיוק כמו runInspirationTurn (lib/inspiration/service.ts),
 * עם אותן פונקציות (inspirationMessages, ‏pickDirection, ‏parseInspiration). הרף של ג'נספארק: אם יותר מ-2 לחיצות חוזרות על אותו
 * עולם תוכן — המנגנון לא עובד.
 *
 * מה נספר בקוד: עולם תוכן (התגית domain) שחוזר בדיוק, אחרי נרמול (רווחים ואותיות). דמיון בניסוח ("בישול" מול "אוכל רחוב") הקוד
 * לא מזהה — ולכן הדוח מציג את כל 60 העולמות, לפי הסדר, כדי לקרוא אותם.
 *
 * הרצה (עולה כסף — 20 קריאות למודל; בסשן בענן — עם שני הדגלים שב-evals/README.md):
 *     OPENAI_API_KEY=... node scripts/inspiration-repeat.ts [--label inspiration-repeat] [--clicks 20] [--memory 5]
 *
 * --memory — כמה הצעות אחרונות נשלחות כ"כבר הוצע". ברירת המחדל היא מה שהשירות שולח (ALREADY_SUGGESTED_COUNT); ערך אחר הוא ניסוי,
 * שמסומן בשם התיקייה ובדוח, כדי להשוות לפני שמשנים את השירות.
 */
import OpenAI from "openai";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { aiUsage, logAiUsage, textRequest } from "../lib/ai/model.ts";
import { textCostMicros } from "../lib/ai/cost.ts";
import { JSON_OBJECT_FORMAT } from "../lib/studio/response-format.ts";
import { pickDirection } from "../lib/inspiration/directions.ts";
import { parseInspiration, type Idea } from "../lib/inspiration/ideas.ts";
import { INSPIRATION_ANSWER_TOKENS } from "../lib/inspiration/prompt.ts";
import { ALREADY_SUGGESTED_COUNT, inspirationMessages } from "../lib/inspiration/service.ts";

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const label = arg("--label", "inspiration-repeat");
const clicks = Number(arg("--clicks", "20"));
if (!Number.isInteger(clicks) || clicks < 2 || clicks > 50) {
  console.error("--clicks: מספר שלם בין 2 ל-50");
  process.exit(2);
}
const memory = Number(arg("--memory", String(ALREADY_SUGGESTED_COUNT)));
if (!Number.isInteger(memory) || memory < 0 || memory > 30) {
  console.error("--memory: מספר שלם בין 0 ל-30");
  process.exit(2);
}
if (!process.env.OPENAI_API_KEY) {
  console.error("חסר OPENAI_API_KEY");
  process.exit(2);
}

// אותו פרופיל כמו במקרה insp-001 בערכת הבדיקות
const PROFILE = "מעצבת מוצר בסטארט-אפ, אוהבת טיפוגרפיה, מוזיקה אלקטרונית ובישול. כותבת לפעמים בלוג על אוכל רחוב. תמיד רציתי לעשות קומיקס קצר.";
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const all: { click: number; direction: { medium: string; constraint: string }; ideas: Idea[]; question: string; costMicros: number | null }[] = [];
const history: Idea[] = [];

for (let click = 1; click <= clicks; click++) {
  // כמו בשירות: 5 ההצעות האחרונות, מהחדשה לישנה
  const alreadySuggested = (memory ? history.slice(-memory) : []).reverse().map((i) => ({ title: i.title, tags: i.tags }));
  const direction = pickDirection();
  const messages = inspirationMessages("home", {
    addressForm: "female", profile: PROFILE, project: null, alreadySuggested, moment: "", direction, liked: null, notInterested: [],
  }, "✨ תן לי השראה");
  const completion = await ai.chat.completions.create({ ...textRequest(INSPIRATION_ANSWER_TOKENS), response_format: JSON_OBJECT_FORMAT, messages });
  logAiUsage(`script inspiration-repeat (click ${click})`, completion);
  const choice = completion.choices[0];
  const reply = parseInspiration(choice?.message?.content ?? null, choice?.finish_reason ?? null, "home");
  const costMicros = textCostMicros(aiUsage(completion));
  if (!reply.ok) {
    console.error(`לחיצה ${click}: התשובה לא עברה בדיקה (${reply.reason})`);
    all.push({ click, direction, ideas: [], question: "", costMicros });
    continue;
  }
  history.push(...reply.ideas);
  all.push({ click, direction, ideas: reply.ideas, question: reply.question, costMicros });
  console.log(`לחיצה ${click}: ${reply.ideas.map((i) => i.tags.domain).join(" | ")}`);
}

// עולם תוכן שחוזר: לכל לחיצה — האם אחד העולמות שלה כבר הופיע בלחיצה קודמת (בדיוק, אחרי נרמול)
const seen = new Map<string, number>();
const repeatingClicks: { click: number; domains: string[] }[] = [];
for (const c of all) {
  const repeats = c.ideas.map((i) => i.tags.domain).filter((d) => seen.has(norm(d)));
  if (repeats.length) repeatingClicks.push({ click: c.click, domains: repeats });
  for (const i of c.ideas) if (!seen.has(norm(i.tags.domain))) seen.set(norm(i.tags.domain), c.click);
}
const failed = all.filter((c) => !c.ideas.length).length;
const costs = all.map((c) => c.costMicros).filter((v): v is number => v !== null);

const dir = join("evals", "runs", `${new Date().toISOString().slice(0, 10)}-${label}${memory === ALREADY_SUGGESTED_COUNT ? "" : `-memory${memory}`}`);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "results.json"), JSON.stringify({ label, clicks, memory, profile: PROFILE, repeatingClicks, failed, all }, null, 2) + "\n");
const lines = [
  `# בדיקת החזרתיות של ההשראה — ${clicks} לחיצות, "כבר הוצע" של ${memory} הצעות${memory === ALREADY_SUGGESTED_COUNT ? " (כמו השירות)" : " (ניסוי — השירות שולח " + ALREADY_SUGGESTED_COUNT + ")"}`,
  "",
  `הפרופיל (כמו insp-001): ${PROFILE}`,
  "",
  `**לחיצות שחזרו על עולם תוכן שכבר הופיע (בדיוק, אחרי נרמול): ${repeatingClicks.length}** (הרף של ג'נספארק: לא יותר מ-2). תשובות שלא עברו בדיקה: ${failed}.`,
  "",
  `העלות: ממוצע ${costs.length ? Math.round(costs.reduce((a, b) => a + b, 0) / costs.length) : "—"} מיליוניות דולר ללחיצה, הכי יקרה ${costs.length ? Math.max(...costs) : "—"}.`,
  "",
  "הקוד מזהה רק חזרה מדויקת. כל העולמות, לפי הסדר — כדי לקרוא גם דמיון בניסוח:",
  "",
  "| לחיצה | אילוץ | עולמות תוכן | שמות |",
  "|---|---|---|---|",
  ...all.map((c) => `| ${c.click} | ${c.direction.medium} · ${c.direction.constraint} | ${c.ideas.map((i) => i.tags.domain).join(" · ") || "—"} | ${c.ideas.map((i) => i.title).join(" · ") || "—"} |`),
  "",
  ...(repeatingClicks.length ? ["חזרות מדויקות:", "", ...repeatingClicks.map((r) => `- לחיצה ${r.click}: ${r.domains.join(", ")}`)] : []),
];
writeFileSync(join(dir, "report.md"), lines.join("\n") + "\n");
console.log(`\nלחיצות עם חזרה מדויקת: ${repeatingClicks.length}; תשובות שנכשלו: ${failed}. נשמר ב-${dir}`);
