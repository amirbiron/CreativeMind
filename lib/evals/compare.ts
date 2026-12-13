import { randomInt } from "node:crypto";
import { renderMarkdown } from "../markdown/renderer.ts";
import type { Suite } from "./fixtures.ts";
import type { CaseResult, RunResult } from "./report.ts";

/**
 * השוואה זוגית עיוורת (המפרט V2, "מדידה": "אתה בוחר איזו תשובה טובה יותר, בלי לדעת מאיזו גרסה היא"; ספריית הפרומפטים
 * 11.5). מתוך שתי ריצות של ערכת הבדיקות נבנים זוגות של תשובות לאותו מקרה, בסדר אקראי, והמפתח — איזו תשובה מאיזו ריצה —
 * נשמר בנפרד ולא נכנס לדף. השאלה בדף היא זו של 11.5: "איזו תשובה היית מעדיף לקבל?".
 *
 * זוג נבנה רק כשיש מה להשוות: המקרה מסומן pairwise, הוא קיים בשתי הריצות, בשתיהן התשובה הגיעה למשתמש (אחרת הבדיקות
 * הדטרמיניסטיות כבר הכריעו), **והבקשה שונה** בין הריצות. כשהבקשה זהה (למשל פעולות העורך, שלא מקבלות שכבה משותפת) ההבדל
 * בין התשובות הוא רעש של המודל בלבד, וזוג כזה רק היה מטשטש את התוצאה. כל מקרה שלא נכנס נרשם עם הסיבה.
 */

export type CompareRound = {
  /** מזהה קצר לסבב, באותיות לטיניות קטנות, ספרות ומקפים — נכנס למזהה של כל זוג ולכתובת בדף */
  id: string;
  label: string;
  /** תיקיית הריצה הישנה / הבסיסית (A) והחדשה / הנבדקת (B) */
  a: string;
  b: string;
  suites: Suite[];
};

export type CompareConfig = { title: string; rounds: CompareRound[] };

export type Side = "a" | "b";

/** מה שהשופט רואה על הבקשה: שדות כטקסט (לא Markdown), והשיחה שקדמה לה */
export type DisplayInput = { fields: { label: string; value: string }[]; history: { role: "user" | "assistant"; content: string }[] };

export type Pair = {
  pairId: string;
  round: string;
  caseId: string;
  suite: Suite;
  input: DisplayInput;
  /**
   * HTML מוכן, מאותו רינדור Markdown של האתר (פרופיל chat). הדף מעביר אותו דרך DOMPurify בהשמה. first היא תשובה א'
   * (הראשונה בדף, מימין), second היא תשובה ב'. השמות first/second ולא left/right, כי בדף מימין לשמאל "שמאל" הוא השנייה
   */
  first: string;
  second: string;
};

/** first: מאיזו ריצה תשובה א' */
export type KeyEntry = { round: string; caseId: string; suite: Suite; first: Side };
export type Skipped = { round: string; caseId: string; reason: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");

function projectFields(project: unknown): { label: string; value: string }[] {
  return isRecord(project) ? [{ label: "פרויקט", value: `${str(project.title)} — ${str(project.description)}` }] : [];
}

export function displayInput(c: CaseResult): DisplayInput {
  const input = isRecord(c.input) ? c.input : {};
  if (c.suite === "copilot") {
    const fields = [{ label: "הודעה", value: str(input.message) }];
    if (isRecord(input.project)) fields.push(...projectFields(input.project));
    else fields.push({ label: "מקום", value: `עמוד הבית, כלי: ${str(input.task) || "chat"}` });
    const history = Array.isArray(input.history)
      ? input.history.filter(isRecord).map((t) => ({ role: t.role === "assistant" ? "assistant" as const : "user" as const, content: str(t.content) }))
      : [];
    return { fields, history };
  }
  if (c.suite === "presentation") {
    return { fields: [
      { label: "נושא", value: str(input.topic) },
      { label: "שקופיות", value: String(input.count ?? "") },
      ...(str(input.audience) ? [{ label: "קהל", value: str(input.audience) }] : []),
      ...projectFields(input.project),
    ], history: [] };
  }
  if (c.suite === "storyboard") {
    return { fields: [
      { label: "רעיון", value: str(input.idea) },
      { label: "סצנות", value: String(input.count ?? "") },
      ...(str(input.genre) ? [{ label: "ז'אנר", value: str(input.genre) }] : []),
      ...projectFields(input.project),
    ], history: [] };
  }
  return { fields: Object.entries(input).map(([k, v]) => ({ label: k, value: typeof v === "string" ? v : JSON.stringify(v) })), history: [] };
}

/**
 * התשובה כ-Markdown לתצוגה. בעוזר — כמו שהיא. מצגת ולוח סיפור הם JSON, ולכן הם מוצגים כמבנה קריא (כותרת, שקופיות או
 * סצנות, והערות), כפי שמשתמש היה רואה אותם בעורך — לא כ-JSON גולמי. המחרוזות מהמודל נכנסות כטקסט ב-Markdown, והרינדור
 * (html: false) לא מעביר HTML גולמי.
 */
export function displayMarkdown(c: CaseResult): string {
  const content = c.response?.content ?? "";
  if (c.suite !== "presentation" && c.suite !== "storyboard") return c.output ?? content;
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    // לא אמור לקרות: זוג נבנה רק מתשובות שהנתיב קיבל (route.accepted), כלומר JSON שעבר את הבדיקה
    return content;
  }
  const d = isRecord(data) ? data : {};
  const out: string[] = [`## ${str(d.title)}`];
  if (c.suite === "presentation") {
    const slides = Array.isArray(d.slides) ? d.slides.filter(isRecord) : [];
    slides.forEach((s, i) => {
      out.push(`### ${i + 1}. ${str(s.title)}`);
      const blocks = Array.isArray(s.blocks) ? s.blocks.filter(isRecord) : [];
      for (const b of blocks) out.push(blockMarkdown(b));
      if (str(s.notes)) out.push(`> **הערות מרצה:** ${str(s.notes).replace(/\n+/g, " ")}`);
    });
  } else {
    if (str(d.characters)) out.push(`**דמויות:** ${str(d.characters)}`);
    const scenes = Array.isArray(d.scenes) ? d.scenes.filter(isRecord) : [];
    scenes.forEach((s, i) => {
      out.push(`### סצנה ${i + 1}: ${str(s.title)}`, str(s.description));
      if (str(s.dialogue)) out.push(`**דיאלוג:** ${str(s.dialogue)}`);
      if (str(s.visual)) out.push(`> **הנחיה חזותית:** ${str(s.visual).replace(/\n+/g, " ")}`);
    });
  }
  return out.filter(Boolean).join("\n\n");
}

const sameRequest = (x: CaseResult, y: CaseResult) => JSON.stringify(x.request) === JSON.stringify(y.request);

/**
 * הזוגות של סבב אחד. rng(2) מחזיר 0 או 1 ומחליט איזו ריצה היא תשובה א' — בבדיקות מעבירים פונקציה קבועה, ובשימוש
 * crypto.randomInt, כדי שהסדר לא יהיה צפוי.
 */
export function buildRound(round: CompareRound, runA: RunResult, runB: RunResult, rng: (n: number) => number = randomInt) {
  const pairs: Pair[] = [];
  const key: Record<string, KeyEntry> = {};
  const skipped: Skipped[] = [];
  const byIdA = new Map(runA.cases.map((c) => [c.id, c]));
  for (const b of runB.cases) {
    if (!round.suites.includes(b.suite)) continue;
    const skip = (reason: string) => skipped.push({ round: round.id, caseId: b.id, reason });
    const a = byIdA.get(b.id);
    if (!b.pairwise) { skip("לא מסומן pairwise"); continue; }
    if (!a) { skip("חסר בריצה A"); continue; }
    if (!a.response || !b.response || !a.route?.accepted || !b.route?.accepted) { skip("באחת הריצות התשובה לא הגיעה למשתמש — הבדיקות הדטרמיניסטיות מכריעות"); continue; }
    if (sameRequest(a, b)) { skip("הבקשה זהה בשתי הריצות — ההבדל הוא רעש של המודל בלבד"); continue; }
    const pairId = `${round.id}--${b.id}`;
    const first: Side = rng(2) === 0 ? "a" : "b";
    const render = (c: CaseResult, n: string) => renderMarkdown(displayMarkdown(c), { profile: "chat", docId: `${pairId}-${n}` });
    const [x, y] = first === "a" ? [a, b] : [b, a];
    pairs.push({ pairId, round: round.id, caseId: b.id, suite: b.suite, input: displayInput(b), first: render(x, "1"), second: render(y, "2") });
    key[pairId] = { round: round.id, caseId: b.id, suite: b.suite, first };
  }
  return { pairs, key, skipped };
}

export type Choice = "first" | "second" | "tie";
export type Vote = { choice: Choice; reason?: string };

export type RoundTally = {
  round: string;
  pairs: number;
  voted: number;
  /** ניצחונות של B (הריצה החדשה / הנבדקת), של A, ותיקו */
  b: number;
  a: number;
  ties: number;
  /** (ניצחונות B + חצי תיקו) / הזוגות שהוצבעו — המדד של 11.5. null כשאין הצבעות */
  winRateB: number | null;
  bySuite: Record<string, { voted: number; b: number; a: number; ties: number }>;
  reasons: { caseId: string; winner: Side | "tie"; reason: string }[];
};

/** מצרף את ההצבעות למפתח. הצבעה על זוג שלא במפתח, או בחירה לא מוכרת — נדחית בשגיאה, ולא נספרת בשקט */
export function tally(key: Record<string, KeyEntry>, votes: Record<string, Vote>): RoundTally[] {
  for (const [pairId, vote] of Object.entries(votes)) {
    if (!Object.hasOwn(key, pairId)) throw new Error(`הצבעה על זוג שלא במפתח: ${pairId}`);
    if (vote.choice !== "first" && vote.choice !== "second" && vote.choice !== "tie") throw new Error(`בחירה לא מוכרת ב-${pairId}: ${String(vote.choice)}`);
  }
  const rounds = new Map<string, RoundTally>();
  for (const [pairId, entry] of Object.entries(key)) {
    let t = rounds.get(entry.round);
    if (!t) rounds.set(entry.round, t = { round: entry.round, pairs: 0, voted: 0, b: 0, a: 0, ties: 0, winRateB: null, bySuite: {}, reasons: [] });
    t.pairs++;
    const vote = votes[pairId];
    if (!vote) continue;
    const winner: Side | "tie" = vote.choice === "tie" ? "tie" : vote.choice === "first" ? entry.first : entry.first === "a" ? "b" : "a";
    const s = t.bySuite[entry.suite] ??= { voted: 0, b: 0, a: 0, ties: 0 };
    t.voted++;
    s.voted++;
    if (winner === "tie") { t.ties++; s.ties++; } else { t[winner]++; s[winner]++; }
    if (vote.reason?.trim()) t.reasons.push({ caseId: entry.caseId, winner, reason: vote.reason.trim() });
  }
  for (const t of rounds.values()) t.winRateB = t.voted ? (t.b + t.ties / 2) / t.voted : null;
  return [...rounds.values()];
}

/**
 * בלוק של שקופית (DeckOutline v2, ‏lib/studio/deck-outline.ts) כ-Markdown לדף ההשוואה: מה שהשופט צריך לקרוא — הטקסט של כל בלוק לפי
 * הסוג שלו — בלי העיצוב (שלב 2ב). הנתונים חיצוניים (תשובת המודל), ולכן כל שדה נקרא דרך str ומבנים נבדקים לפני שעוברים עליהם
 */
function blockMarkdown(b: Record<string, unknown>): string {
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isRecord) : []);
  switch (b.type) {
    case "statement": return str(b.text);
    case "points": return list(b.items).map((it) => `- ${str(it.text)}`).join("\n");
    case "quote": return `> ${str(b.text)}${str(b.attribution) ? ` — ${str(b.attribution)}` : ""}`;
    case "stat": return `**${str(b.value)}** ${str(b.label)}${str(b.context) ? ` (${str(b.context)})` : ""}${str(b.source) ? ` · מקור: ${str(b.source)}` : ""}`;
    case "comparison":
      return [...list(b.columns).map((c) => `**${str(c.label)}:** ${list(c.items).map((it) => str(it.text)).join("; ")}`), ...(str(b.verdict) ? [`מסקנה: ${str(b.verdict)}`] : [])].join("\n");
    case "process": return list(b.steps).map((st, i) => `${i + 1}. ${str(st.label)}${str(st.detail) ? ` — ${str(st.detail)}` : ""}`).join("\n");
    case "data":
      return [
        ...list(b.series).map((se) => `**${str(se.label)}** (${str(b.unit)}): ${list(se.points).map((p) => `${str(p.label)} ${typeof p.value === "number" ? p.value : ""}`).join(", ")}`),
        ...(str(b.takeaway) ? [`מסקנה: ${str(b.takeaway)}`] : []), ...(str(b.source) ? [`מקור: ${str(b.source)}`] : []),
      ].join("\n");
    default: return "";
  }
}
