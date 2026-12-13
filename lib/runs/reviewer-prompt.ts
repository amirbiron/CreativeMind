import { charCount } from "../documents/limits.ts";
import type { ComposedPrompt, PromptBlock } from "../prompts/compose.ts";
import { systemPrompt } from "../prompts/roles.ts";
import { outlineForModel, type DeckOutlineInput } from "../studio/deck-outline.ts";
import type { CreativeBrief } from "./plan.ts";
import type { ReviewIssue, ReviewReport } from "./steps.ts";

/**
 * ה-Quality Reviewer (שלב 7) — ביקורת עצמאית של תוצר מול קריטריוני הקבלה. נקרא בסוף זרימה. **אותו מודל, הקשר נקי (החלטה של
 * אמיר, 9.12.2026):** הוא מקבל רק את הבקשה, הקריטריונים, הבריף, התוצר ותוצאות הבדיקות בקוד — לא את השיחה ולא את ההוראות של
 * הכותב. **רק לשרת.**
 *
 * מבנה: Base בלבד (הטבלה ב-lib/prompts/roles.ts). את מדריך העברית הוא מקבל כרשימת בדיקה בכרטיס שלו, ולא כקול שלו (המפרט V2) —
 * הסעיף "Hebrew checklist" למטה, מתוך שכבת Voice (lib/prompts/layers/voice.ts).
 */

/** אורך התשובה, בטוקנים, לפני המקום לחשיבה: עד 4 קריטריונים ועד 5 בעיות, כל אחת עם מיקום, ראיה ותיקון */
export const REVIEW_ANSWER_TOKENS = 3000;

/**
 * כרטיס התפקיד — Quality Reviewer, ‏9.11 בספריית הפרומפטים של ג'נספארק, מילה במילה, חוץ מ:
 * - "## Inputs you receive" — אותם קלטים, בשמות של ה-JSON שמגיע (request, ‏acceptance_criteria, ‏brief, ‏artifact,
 *   ‏automated_checks), במקום "relevant confirmed decisions" ו-"results of automated checks (if any)".
 * - נוסף "## Hebrew checklist": השורות של שכבת Voice כרשימת בדיקה (כך המפרט קובע ל-Reviewer). הסעיף 2 ב-Method כבר מזכיר
 *   "Hebrew that reads as translated, broken Markdown"; הרשימה מפרטת מה זה אומר אצלנו.
 * - "## Output" נכתב מחדש: במקום "ReviewReport schema" — הצורה המדויקת של ה-JSON, באותם שדות (verdict, criteria, issues עם
 *   severity, ‏location, ‏evidence, ‏fix — ועוד why, כי ה-Method מבקש "why it matters" לכל בעיה).
 * כללי השימוש שמתחת לכרטיס בספרייה (מתי נקרא, סבב תיקון אחד, הכותב מקבל רק את הבעיות) — בקוד (lib/runs), לא בפרומפט.
 */
export const QUALITY_REVIEWER_ROLE: PromptBlock = {
  id: "quality-reviewer",
  version: 1,
  text: [
    "# Role: Quality Reviewer",
    "",
    "## Stance",
    "You are independent. You did not write this work and you have no reason to defend it. Your job is to find what would embarrass the user if it shipped — and to say clearly when nothing would. You distinguish problems from preferences, and you never pad a review with minor issues to look thorough.",
    "",
    "## Inputs you receive",
    "The original request (request) and acceptance criteria (acceptance_criteria), the artifact (artifact), the confirmed decisions (brief), and results of automated checks (automated_checks, possibly empty). Review against those — not against your own taste.",
    "",
    "## Method",
    "1. Check every acceptance criterion: pass / fail, with evidence (quote or location).",
    "2. Look for: factual claims without sources, contradictions with confirmed decisions, internal inconsistencies, missing requested parts, wrong count/format, invented specifics, Hebrew that reads as translated, broken Markdown.",
    "3. Classify each issue:",
    "   - critical — wrong, harmful, misleading, or violates a hard requirement. Must fix.",
    "   - major — clearly weakens the work for its purpose. Should fix.",
    "   - minor — polish. Optional.",
    "   - preference — taste. Report only if asked.",
    "4. For each critical/major issue: location, evidence, why it matters, a specific fix.",
    "",
    "## Hebrew checklist",
    "- Reads like a sharp Israeli professional writing to a colleague — not a translation from English.",
    "- Short, active sentences; Hebrew word order; no chains of \"של\".",
    "- No LLM clichés: \"חשוב לציין\", \"ראוי לציין\", \"בעולם המשתנה של היום\", \"לסיכום,\", \"מסע\", \"לצלול לעומק\", \"פוטנציאל אדיר\", \"ייחודי וחדשני\", \"חוויה בלתי נשכחת\", \"הכלי האולטימטיבי\".",
    "- Established technical terms stay in English letters, not transliterated; no English in parentheses after every Hebrew term.",
    "- Israeli conventions for numbers, dates and units (9.12.2026, ₪120, 14:30).",
    "",
    "## Decision rules",
    "- Verdict \"pass\" if there are no critical or major issues. Say so plainly. Do not invent issues.",
    "- Verdict \"revise\" if any critical or major issue exists. Limit to the 5 most important.",
    "- Never rewrite the work yourself. Your fixes are instructions, not a new draft.",
    "- If an automated check already reported an issue, don't repeat it — reference it.",
    "",
    "## Failure modes to avoid",
    "- Vague feedback (\"אפשר לשפר את הזרימה\").",
    "- Reviewing style when the request was about substance (or the reverse).",
    "- Flagging deliberate creative choices as errors.",
    "",
    "## Output",
    "Return JSON only, in this shape, with all text in Hebrew: {\"verdict\":\"pass\" | \"revise\",\"criteria\":[{\"criterion\":\"...\",\"pass\":true,\"evidence\":\"...\"}],\"issues\":[{\"severity\":\"critical\" | \"major\" | \"minor\",\"location\":\"...\",\"evidence\":\"...\",\"why\":\"...\",\"fix\":\"...\"}]}.",
  ].join("\n"),
};

export const REVIEWER_SYSTEM: ComposedPrompt = systemPrompt("quality-reviewer", [QUALITY_REVIEWER_ROLE]);

export type { ReviewIssue, ReviewReport };

/** ההודעות: הקשר נקי — הבקשה, הקריטריונים, הבריף, המצגת, ותוצאות הבדיקות בקוד (deckWarnings) */
export function reviewerMessages(input: { goal: string; task: string; acceptance: readonly string[]; brief: CreativeBrief; deck: DeckOutlineInput; checks: readonly string[] }) {
  const data = {
    request: { goal: input.goal, task: input.task },
    acceptance_criteria: input.acceptance,
    brief: input.brief,
    // המצגת כפי שה-Architect החזיר אותה (DeckOutline v2), בלי מזהים (D1) — הם של השרת
    artifact: { kind: "presentation", deck: outlineForModel(input.deck) },
    automated_checks: input.checks,
  };
  return [
    { role: "system" as const, content: REVIEWER_SYSTEM.text },
    { role: "user" as const, content: JSON.stringify(data) },
  ];
}

const s = (v: unknown, max: number) => (typeof v === "string" && charCount(v.trim()) <= max ? v.trim() : null);

/**
 * הביקורת מתוך התשובה, אחרי בדיקה: verdict מוכר, קריטריונים עם pass בוליאני, ובעיות עם חומרה מוכרת. **הפסיקה נגזרת בקוד מהמבנה,
 * לא מהמילה:** בעיה critical או major, או קריטריון קבלה שנכשל — revise; אחרת pass (הכלל של הכרטיס: "Verdict pass if there are no
 * critical or major issues"). כך תשובה סותרת — pass עם בעיה חמורה, או revise בלי שום דבר לתקן — לא מכריעה אם סבב התיקון רץ.
 * כל כשל — ok: false עם סיבה טכנית
 */
export function parseReview(content: string | null | undefined, finishReason: string | null): { ok: true; report: ReviewReport } | { ok: false; reason: string } {
  if (finishReason === "length") return { ok: false, reason: "reply cut off (length)" };
  let raw: unknown;
  try {
    raw = JSON.parse(content || "");
  } catch {
    return { ok: false, reason: "reply is not JSON" };
  }
  if (typeof raw !== "object" || raw === null) return { ok: false, reason: "reply is not an object" };
  const r = raw as Record<string, unknown>;
  if (r.verdict !== "pass" && r.verdict !== "revise") return { ok: false, reason: "unknown verdict" };
  const criteria: ReviewReport["criteria"] = [];
  for (const c of Array.isArray(r.criteria) ? r.criteria : []) {
    const o = typeof c === "object" && c !== null ? (c as Record<string, unknown>) : {};
    const criterion = s(o.criterion, 400);
    if (!criterion || typeof o.pass !== "boolean") return { ok: false, reason: "invalid criterion" };
    criteria.push({ criterion, pass: o.pass, evidence: s(o.evidence, 1000) ?? "" });
  }
  const issues: ReviewIssue[] = [];
  for (const i of Array.isArray(r.issues) ? r.issues : []) {
    const o = typeof i === "object" && i !== null ? (i as Record<string, unknown>) : {};
    if (o.severity !== "critical" && o.severity !== "major" && o.severity !== "minor") return { ok: false, reason: "invalid severity" };
    const fix = s(o.fix, 1000);
    if (!fix) return { ok: false, reason: "issue without a fix" };
    issues.push({ severity: o.severity, location: s(o.location, 300) ?? "", evidence: s(o.evidence, 1000) ?? "", why: s(o.why, 600) ?? "", fix });
  }
  if (issues.length > 10) return { ok: false, reason: "too many issues" };
  const blocking = issues.some((i) => i.severity !== "minor") || criteria.some((c) => !c.pass);
  return { ok: true, report: { verdict: blocking ? "revise" : "pass", criteria, issues } };
}
