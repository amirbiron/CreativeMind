import type { AiUsage } from "../ai/model.ts";
import type { CheckResult, ToolCallRecord } from "./checks.ts";
import type { Suite } from "./fixtures.ts";
import type { EvalRequest } from "./requests.ts";

/**
 * התוצאות של ריצת ערכת הבדיקות (results.json), והדוח הקריא שנבנה מהן (report.md). הדוח בעברית, ונכתב כך שאפשר לקרוא
 * אותו ב-GitHub מהטאבלט: סיכום לפי ערכה, הבדיקות שנכשלו הכי הרבה, ואז כל מקרה עם הבדיקות והתשובה המלאה.
 */

export type CaseResult = {
  id: string;
  suite: Suite;
  note: string;
  tags: string[];
  pairwise: boolean;
  input: unknown;
  request: EvalRequest;
  /** המפתח של הוראות המערכת ב-RunResult.prompts (רק בבקשות למודל טקסט) */
  systemPromptHash: string | null;
  /** התשובה מהמודל, או null: בריצה יבשה, בתמונות (אין מודל טקסט), או כשהקריאה נכשלה */
  response: { content: string; usage: AiUsage } | null;
  /** הקריאה למודל נכשלה — ההודעה מה-API, בלי מפתח ובלי תוכן */
  error: string | null;
  durationMs: number | null;
  /** האם הנתיב היה מחזיר את התשובה למשתמש, ואם לא — למה */
  route: { accepted: boolean; reason: string } | null;
  /** הטקסט שהבדיקות בדקו: התשובה (אחרי העיבוד של הנתיב), כל המחרוזות של JSON, או ההנחיה לספק התמונות */
  output: string | null;
  /** null כשהבדיקות לא רצו (ריצה יבשה או קריאה שנכשלה) */
  checks: CheckResult[] | null;
  /** הקריאות לכלים בתור (שלב 6), לפי הסדר. בריצות מלפני שלב 6 — חסר */
  toolCalls?: ToolCallRecord[];
  /** כמה קריאות למודל היו בתור (סבבים של כלים, שלב 6). בריצות מלפני שלב 6 — חסר (קריאה אחת) */
  rounds?: number;
  /**
   * בלוקים שנשלחו בתוך התור לפי בחירת המודל — הטקסט של Playbook שחזר כתוצאת כלי ("id@version"). בנפרד מ-request.promptVersions:
   * הבקשה היא הזהות של המקרה (ההשוואה בין ריצות נשענת עליה), ומה שהמודל בחר לטעון אינו חלק ממנה. נרשם גם כשסבב מאוחר יותר נכשל
   */
  sentBlocks?: string[];
};

const TOOL_RESULT_LABELS: Record<ToolCallRecord["result"], string> = { output: "תוצאה מיידית", proposed: "הוצע", error: "נדחה בבדיקה" };

export type RunResult = {
  label: string;
  dryRun: boolean;
  /** וריאנט של ניסוי (lib/evals/variants.ts), או null בריצה על ההוראות של הפרודקשן. בריצות מלפני שלב 3 — חסר */
  variant?: string | null;
  /** פרופיל עבודה שהוחל על כל מקרי העוזרים (--profile), או null. בריצות מלפני שלב 4 — חסר */
  profile?: string | null;
  startedAt: string;
  finishedAt: string;
  git: { commit: string | null; dirty: boolean | null };
  node: string;
  textModel: string;
  reasoningEffort: string;
  reasoningAllowanceTokens: number;
  imageModel: string;
  chatConfig: { historyMessages: number; historyMaxChars: number };
  /** sha256 של כל קובצי המקרים, לפי הסדר — כדי לדעת אם שתי ריצות השתמשו באותה ערכה */
  fixturesSha256: string;
  /** תמונת מצב של הוראות המערכת שנשלחו: מפתח (12 תווים ראשונים של sha256) ← הטקסט המלא */
  prompts: Record<string, string>;
  /** הבלוקים שנשלחו: "id@version" ← sha256 של הטקסט. בריצות מלפני שלב 3 — חסר */
  promptBlocks?: Record<string, string>;
  cases: CaseResult[];
  /** כשהבדיקות חושבו מחדש על התשובות השמורות (npm run eval -- --recheck): מתי, ועל איזו גרסה של ערכת המקרים והקוד */
  recheck?: { at: string; fixturesSha256: string; git: { commit: string | null; dirty: boolean | null } };
};

const SUITE_LABELS: Record<Suite, string> = {
  copilot: "Copilot (שני העוזרים)",
  presentation: "מצגות",
  storyboard: "לוחות סיפור",
  image: "תמונות",
  document: "פעולות מסמך",
  director: "Creative Director (תוכניות)",
  writer: "כותב בזרימה (שמות)",
  inspiration: "השראה",
  reviewer: "Quality Reviewer (ביקורת)",
  "art-director": "Art Director (כיוון אמנותי למצגת)",
  "slide-designer": "Slide Designer (עיצוב השקופיות)",
};

const sum = (xs: (number | null | undefined)[]) => xs.reduce<number>((a, x) => a + (typeof x === "number" ? x : 0), 0);
const n = (x: number) => x.toLocaleString("en-US");

/** בלוק קוד שאי אפשר לשבור מבפנים: גדר ארוכה ברצף אחד מכל רצף ` שבתוכן */
function fenced(content: string, info = "text"): string {
  const longest = Math.max(0, ...[...content.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}${info}\n${content}\n${fence}`;
}

/** שורה אחת בטבלה: | בתוך תא נכתב כ-\| כדי לא לשבור את הטבלה */
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

function caseStatus(c: CaseResult): string {
  if (c.error) return "⚠️ הקריאה נכשלה";
  if (!c.checks) return "לא נבדק (ריצה יבשה)";
  const failed = c.checks.filter((r) => !r.pass).length;
  return failed === 0 ? "✔ כל הבדיקות" : `✘ ${failed} מתוך ${c.checks.length} נכשלו`;
}

function inputSummary(c: CaseResult): string {
  const input = c.input as Record<string, unknown>;
  if (c.suite === "copilot") {
    const lines = [`**הודעה:**`, "", fenced(String(input.message))];
    const project = input.project as { title: string; description: string } | null;
    if (project) lines.push("", `**פרויקט:** ${project.title} — ${project.description}`);
    else lines.push("", `**עמוד הבית, כלי:** \`${String(input.task)}\``);
    const history = input.history as unknown[];
    if (history?.length) lines.push("", `**היסטוריה:** ${history.length} הודעות (המלאות ב-results.json)`);
    return lines.join("\n");
  }
  return fenced(JSON.stringify(input, null, 2), "json");
}

export function renderReport(run: RunResult): string {
  const out: string[] = [];
  out.push(`# ריצת ערכת הבדיקות: ${run.label}${run.dryRun ? " (ריצה יבשה — בלי קריאות למודל)" : ""}`, "");
  if (run.variant) out.push(`> **וריאנט של ניסוי: \`${run.variant}\`** — לא ההוראות של הפרודקשן.`, "");
  if (run.profile) out.push(`> **פרופיל עבודה: \`${run.profile}\`** — הוחל על כל מקרי העוזרים.`, "");
  const answered = [...new Set(run.cases.map((c) => c.response?.usage.model).filter((m): m is string => !!m))];
  out.push(
    `- **מתי:** ${run.startedAt} עד ${run.finishedAt}`,
    `- **קוד:** commit \`${run.git.commit ?? "לא ידוע"}\`${run.git.dirty ? " (עם שינויים שלא נשמרו בקומיט)" : ""}`,
    `- **מודל טקסט:** \`${run.textModel}\`${answered.length ? ` (ענה: ${answered.map((m) => `\`${m}\``).join(", ")})` : ""}, ‏reasoning_effort: \`${run.reasoningEffort}\`, ועוד ${n(run.reasoningAllowanceTokens)} טוקנים לחשיבה`,
    `- **מודל תמונות:** \`${run.imageModel}\` (לא נוצרו תמונות: נבדקת הבקשה שהנתיב היה שולח)`,
    `- **היסטוריית שיחה:** עד ${run.chatConfig.historyMessages} הודעות ועד ${n(run.chatConfig.historyMaxChars)} תווים`,
    `- **ערכת המקרים:** ${run.cases.length} מקרים, sha256 \`${run.fixturesSha256.slice(0, 12)}\``,
  );
  if (run.promptBlocks) {
    out.push(`- **בלוקי הפרומפט:** ${Object.entries(run.promptBlocks).map(([key, hash]) => `\`${key}\` (${hash.slice(0, 8)})`).join(", ") || "אין"}`);
  }
  if (run.recheck) {
    out.push(`- **הבדיקות חושבו מחדש:** ${run.recheck.at}, על התשובות השמורות ובלי קריאות למודל — ערכת המקרים \`${run.recheck.fixturesSha256.slice(0, 12)}\`, commit \`${run.recheck.git.commit ?? "לא ידוע"}\`${run.recheck.git.dirty ? " (עם שינויים שלא נשמרו בקומיט)" : ""}`);
  }
  out.push("");

  out.push("## סיכום", "");
  out.push("| ערכה | מקרים | הגיעו למשתמש | עברו את כל הבדיקות | בדיקות שעברו | קריאות שנכשלו | טוקנים: קלט / פלט / מתוכם חשיבה |");
  out.push("|---|---|---|---|---|---|---|");
  const suites = [...new Set(run.cases.map((c) => c.suite))];
  for (const suite of suites) {
    const cases = run.cases.filter((c) => c.suite === suite);
    const checked = cases.filter((c) => c.checks);
    const allChecks = checked.flatMap((c) => c.checks ?? []);
    const usage = cases.map((c) => c.response?.usage);
    out.push(`| ${SUITE_LABELS[suite]} | ${cases.length} | ${cases.filter((c) => c.route?.accepted).length} | ${checked.filter((c) => c.checks!.every((r) => r.pass)).length} | ${allChecks.filter((r) => r.pass).length} / ${allChecks.length} | ${cases.filter((c) => c.error).length} | ${n(sum(usage.map((u) => u?.prompt_tokens)))} / ${n(sum(usage.map((u) => u?.completion_tokens)))} / ${n(sum(usage.map((u) => u?.reasoning_tokens)))} |`);
  }
  out.push("", "\"הגיעו למשתמש\": התשובה עברה את מה שהנתיב בודק לפני שהוא מחזיר אותה — בעוזרים: לא ריקה (תשובה שנקטעה בתקרת האורך עדיין מגיעה, כמו בנתיב); בעורך: לא ריקה ולא נקטעה; במצגות ובלוחות הסיפור: JSON תקין במבנה הנכון. בתמונות — הבקשה נבנתה.", "");

  const failures = new Map<string, string[]>();
  for (const c of run.cases) for (const r of c.checks ?? []) if (!r.pass) failures.set(r.name, [...(failures.get(r.name) ?? []), c.id]);
  if (failures.size) {
    out.push("## הבדיקות שנכשלו", "", "| בדיקה | מספר מקרים | מקרים |", "|---|---|---|");
    for (const [name, ids] of [...failures].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
      out.push(`| \`${name}\` | ${ids.length} | ${ids.join(", ")} |`);
    }
    out.push("");
  }

  out.push("## המקרים", "");
  for (const c of run.cases) {
    out.push(`### ${c.id} — ${caseStatus(c)}`, "", `> ${c.note.replace(/\n/g, " ")}`, "");
    out.push(inputSummary(c), "");
    if (c.request.promptVersions?.length) out.push(`**הבלוקים:** ${c.request.promptVersions.map((v) => `\`${v}\``).join(" ← ")}`, "");
    if (c.sentBlocks?.length) out.push(`**נשלחו בתוך התור:** ${c.sentBlocks.map((v) => `\`${v}\``).join(", ")}`, "");
    if (c.error) out.push(`**הקריאה נכשלה:** ${c.error}`, "");
    if (c.route && !c.route.accepted) out.push(`**הנתיב לא היה מחזיר את התשובה:** ${c.route.reason}`, "");
    if (c.checks) {
      out.push("| | בדיקה | פירוט |", "|---|---|---|");
      for (const r of c.checks) out.push(`| ${r.pass ? "✔" : "✘"} | \`${r.name}\` | ${cell(r.detail)} |`);
      out.push("");
    }
    if (c.toolCalls?.length) {
      out.push(`**כלים (${c.rounds ?? "-"} סבבים):** ${c.toolCalls.map((t) => `\`${t.name}\` — ${TOOL_RESULT_LABELS[t.result]}`).join(" · ")}`, "");
    }
    if (c.response) {
      const u = c.response.usage;
      out.push(`טוקנים: ${u.prompt_tokens ?? "-"} קלט (${u.cached_tokens ?? "-"} מהמטמון) · ${u.completion_tokens ?? "-"} פלט, מתוכם ${u.reasoning_tokens ?? "-"} חשיבה · finish_reason: \`${u.finish_reason ?? "-"}\` · ${c.durationMs ?? "-"}ms`, "");
    }
    if (c.output !== null) {
      const label = c.suite === "image" ? "ההנחיה שהייתה נשלחת לספק" : "התשובה";
      out.push("<details>", `<summary>${label}</summary>`, "", fenced(c.output), "", "</details>", "");
    }
  }
  return out.join("\n");
}
