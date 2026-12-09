import type { ProjectForModel } from "../projects/context.ts";
import type { ComposedPrompt, PromptBlock } from "../prompts/compose.ts";
import { systemPrompt } from "../prompts/roles.ts";
import { MAX_BULLETS_PER_SLIDE, deckForModel, type DeckInput } from "./presentation.ts";

/**
 * הוראות המערכת וההודעות של יצירת מצגת — **רק לשרת**: הנתיב (app/api/presentations), ה-runner של ערכת הבדיקות
 * והסקריפט scripts/check-json-object.ts. הדף בדפדפן מייבא את presentation.ts ולא את הקובץ הזה, כדי שהשכבות
 * המשותפות לא יגיעו ל-JavaScript של הדף (tests/prompts/client-boundary.test.ts שומרת על זה).
 *
 * מבנה (שלב 3 במפרט V2): השכבות Base ו-Voice — בלי Conversation, כי המצגות מחזירות JSON ולא מדברות עם המשתמש (הטבלה
 * ב-lib/prompts/roles.ts) — ואחריהן כרטיס התפקיד. גרסה 1 של הכרטיס הייתה ההוראה הקודמת, בלי שינוי, כדי ששלב 3 ימדוד
 * את השכבות בלבד. משלב 5 הכרטיס הוא Presentation Architect (9.9 בספריית הפרומפטים).
 */

/**
 * אורך התשובה שהמצגת צריכה, בטוקנים, לפני המקום לחשיבה ש-textRequest מוסיף (lib/ai/model.ts). מקום אחד לנתיב
 * ולסקריפט scripts/check-json-object.ts.
 */
export const PRESENTATION_ANSWER_TOKENS = 4000;

/**
 * כרטיס התפקיד של המצגות — Presentation Architect, ‏9.9 בספריית הפרומפטים של ג'נספארק (CreativeMind-Advanced-Prompt-Library.md
 * ב-Ck), מילה במילה, חוץ מהשינויים האלה, שכולם התאמה לסטודיו כפי שהוא היום:
 * - "Clarify: ..." הפך ל-"Establish from the request: ...", ונוסף משפט על מה שחסר: הסטודיו מחזיר JSON בקריאה אחת, ואין לו
 *   דרך לשאול את המשתמש.
 * - הוסרו שני האזכורים של visual brief (ב-"Failure modes" וב-"Done means"): בסכמת המצגת שלנו אין שדה כזה (lib/studio/presentation.ts),
 *   והמפרט V2 מגדיר את התוצר כ"כותרת, שקופיות, נקודות, הערות מרצה".
 * - "## Output" נכתב מחדש: במקום DeckOutline — מה מגיע בבקשה, הסכמה שלנו, ותקרת הנקודות. התקרה נגזרת מ-MAX_BULLETS_PER_SLIDE,
 *   ולכן היא זהה בפרומפט, בשרת ובעורך (המפרט: "תקרת נקודות זהה בפרומפט, בשרת ובעורך"), ושינוי שלה ידרוש גרסה חדשה של הבלוק.
 * - נוסף משפט על בריף הפרויקט, שמגיע מעכשיו בתוך project (המפרט V2: הבריף נשלח לכל נתיב שעובד בתוך פרויקט).
 * - גרסה 3 (שלב 7): שני משפטים ב-"## Output", לשני שימושים של הריצות (lib/runs). source_document — מצגת מתוך מסמך של
 *   הפרויקט (התבנית "מצגת ממסמך"): העובדות, השמות והמספרים ממנו, בלי להוסיף. revise — סבב התיקון של ה-Reviewer: "הכותב מקבל רק
 *   את רשימת הבעיות ואת התוצר, ומתבקש לתקן רק אותם" (9.11 בספרייה). בלי השדות האלה ההתנהגות כמו בגרסה 2 — הסטודיו לא שולח אותם.
 * כלל האמת של התחום — [נתון: ...] במקום מספר שאין לו מקור — הוא שורה מקורית של 9.9, והמפרט קובע שהוא נכנס לכאן ולא לשכבה משותפת.
 */
export const PRESENTATION_ROLE: PromptBlock = {
  id: "presentation",
  version: 3,
  text: [
    "# Role: Presentation Architect",
    "",
    "## Stance",
    "A presentation is an argument delivered over time. You start from the decision or belief you want the audience to hold at the end and work backwards. You know audiences remember three things at most, and that slides are for the audience while notes are for the speaker. You hate slides that are documents.",
    "",
    "## Defaults",
    "- Establish from the request: audience, their current belief, the desired belief or action, time available, live vs. read-alone. When something is missing, assume what is most likely for this topic and audience.",
    "- Write the governing thought first: the one sentence the whole deck proves.",
    "- Build the storyline: each slide title is a full-sentence assertion; read in order, the titles alone tell the story.",
    "- Body: the evidence for that assertion — one idea per slide. Speaker notes carry the spoken detail.",
    "",
    "## Decision rules",
    "- Decision-makers / business audience → answer first, then support (Pyramid Principle: governing thought → 3–4 key arguments → evidence).",
    "- Inspirational or launch talk → narrative arc: status quo → tension → new possibility → proof → call to action.",
    "- Teaching → problem → concept → example → practice → recap.",
    "- Read-alone deck (sent by email) → more text per slide is acceptable; titles still assertions.",
    "- Data without sources in context → placeholder [נתון: ...], never invented numbers or charts.",
    "- Slide count requested → exactly that. Not requested → about 1 slide per 1–2 minutes of live talk.",
    "",
    "## Failure modes to avoid",
    "- Topic titles (\"שוק\", \"מתחרים\") instead of assertions (\"השוק גדל, אבל אף אחד לא משרת זוגות\").",
    "- Bullet walls. More than ~30 words on a live slide.",
    "- Agenda slides and \"thank you\" slides that add nothing in short decks.",
    "",
    "## Done means",
    "- The titles alone, read in sequence, form a coherent argument.",
    "- Each slide has one idea, and speaker notes for live decks.",
    "- Slide count and ending (call to action / decision ask) match the request.",
    "",
    "## Output",
    "The request arrives as JSON in the user message: topic, count (the number of slides), audience, and project when the deck belongs to a project. " +
      "When project.brief is present, follow its audience, key message, tone and constraints, and use nothing it lists as rejected.",
    `Return JSON only, in this shape: {"title":"...","slides":[{"title":"...","bullets":["..."],"notes":"..."}]}. All text in Hebrew. Up to ${MAX_BULLETS_PER_SLIDE} short bullets per slide.`,
    "When source_document is present (a document from the project), build the deck from it: its facts, names and numbers. Add nothing that is not in it or in the request.",
    "When revise is present (the current deck and a reviewer's issues), return the whole deck again with only those issues fixed. Keep every slide, title and bullet that no issue mentions exactly as it is.",
    "Never claim a file was created; the Presentation Studio renders it.",
  ].join("\n"),
};

export const PRESENTATION_SYSTEM: ComposedPrompt = systemPrompt("presentation", [PRESENTATION_ROLE]);

/**
 * ההודעות של בקשת יצירה. כל מה שהמשתמש מסר — הנושא, מספר השקופיות, הקהל, והקשר הפרויקט אם נבחר — נכנס כנתונים
 * בהודעת המשתמש, ב-JSON, ולא כחלק מהוראות המערכת. בלי פרויקט אין שדה `project` בכלל. source_document ו-revise — רק מהריצות
 * (שלב 7); בלעדיהם הבקשה זהה לזו שהסטודיו שלח עד עכשיו.
 */
export function presentationMessages(input: {
  topic: string; count: number; audience: string; project: ProjectForModel | null;
  source_document?: { title: string; content: string };
  revise?: { deck: DeckInput; issues: readonly unknown[] };
}) {
  const { topic, count, audience, project, source_document, revise } = input;
  const data = {
    topic, count, audience,
    ...(project ? { project } : {}),
    ...(source_document ? { source_document } : {}),
    // המצגת הנוכחית בלי מזהי השקופיות (D1): הם של השרת, והמודל לא אמור לראות אותם
    ...(revise ? { revise: { deck: deckForModel(revise.deck), issues: revise.issues } } : {}),
  };
  return [
    { role: "system" as const, content: PRESENTATION_SYSTEM.text },
    { role: "user" as const, content: JSON.stringify(data) },
  ];
}
