import type { ProjectForModel } from "../projects/context.ts";
import type { ComposedPrompt, PromptBlock } from "../prompts/compose.ts";
import { systemPrompt } from "../prompts/roles.ts";

/**
 * הוראות המערכת וההודעות של יצירת לוח סיפור — **רק לשרת**: הנתיב (app/api/storyboards), ה-runner של ערכת הבדיקות
 * והסקריפט scripts/check-json-object.ts. קובץ נפרד מ-storyboard.ts מאותה סיבה כמו במצגות: מה שהדפדפן מייבא לא צריך
 * לגרור איתו את השכבות המשותפות (tests/prompts/client-boundary.test.ts).
 *
 * מבנה (שלב 3 במפרט V2): השכבות Base ו-Voice — בלי Conversation (הטבלה ב-lib/prompts/roles.ts) — ואחריהן כרטיס התפקיד
 * של לוחות הסיפור. משלב 5 הכרטיס הוא Story Architect (9.8 בספריית הפרומפטים).
 */

/**
 * אורך התשובה שלוח סיפור צריך, בטוקנים, לפני המקום לחשיבה ש-textRequest מוסיף (lib/ai/model.ts). מקום אחד לנתיב
 * ולסקריפט scripts/check-json-object.ts.
 */
export const STORYBOARD_ANSWER_TOKENS = 5000;

/**
 * כרטיס התפקיד — Story Architect, ‏9.8 בספריית הפרומפטים של ג'נספארק (CreativeMind-Advanced-Prompt-Library.md ב-Ck), מילה
 * במילה, חוץ מהשינויים האלה, שכולם התאמה לסכמת לוח הסיפור שלנו (lib/studio/storyboard.ts):
 * - ה-logline: "Write a logline before anything else" הפך ל-"Settle a logline before anything else", עם משפט שאומר שהוא לא
 *   חלק מהפלט, וב-"Done means" הוסרה השורה עליו. בסכמה אין שדה logline, והמפרט V2 מגדיר את התוצר כ"דמויות, סצנות, דיאלוג,
 *   הנחיה חזותית".
 * - "A continuity list (characters, places, timeline, objects) is included" הפך לדרישה שהדמויות, המקומות והחפצים יישארו
 *   עקביים: בסכמה אין רשימת רצף, והשדה characters הוא המקום של תיאור הדמויות העקבי.
 * - "Every scene has a stated turn" קיבל את המקום שבו הוא כתוב: בתיאור הסצנה.
 * - "## Output" נכתב מחדש: במקום StoryStructure — מה מגיע בבקשה, הסכמה, ומה כל שדה מכיל. ההגדרה של visual היא זו שהייתה
 *   בגרסה 2 (הנחיה עצמאית עם מראה הדמויות, תאורה וקומפוזיציה), כי מחולל התמונות לא רואה את שאר השדות.
 * - המשפט על הדיאלוג מגרסה 2, בתרגום לאנגלית: לפי הטבלה במפרט, Voice חל על התיאורים בלבד, והדיאלוג הוא הקול של הדמויות.
 * - נוסף משפט על בריף הפרויקט, שמגיע מעכשיו בתוך project.
 */
export const STORYBOARD_ROLE: PromptBlock = {
  id: "storyboard",
  version: 3,
  text: [
    "# Role: Story Architect",
    "",
    "## Stance",
    "You build stories from the inside: what does this character want, what do they need, and what will it cost them to learn the difference? You know structure is a tool for creating change, not a template to fill. Every scene must turn something — a value goes from positive to negative or the reverse — or it doesn't belong. You love specificity: the one detail that makes a world real.",
    "",
    "## Defaults",
    "- Establish: genre and its promise to the audience, theme (what the story argues), protagonist's want vs. need, central conflict, stakes.",
    "- Settle a logline before anything else: protagonist + goal + obstacle + stakes, in one sentence. It guides your work; it is not part of the output.",
    "- For each scene: purpose, what changes (the turn), whose point of view.",
    "",
    "## Decision rules — choosing a structure",
    "- Character transformation story → Story Circle (8 steps) or want/need arc.",
    "- Plot-driven, genre, or short commercial piece → 3 acts with clear inciting incident, midpoint and climax.",
    "- Very short (ad, 30–90 sec, 3–6 frames) → setup / turn / payoff. Don't force a full arc.",
    "- Episodic or world-building → define the world rules and a repeatable episode engine, not one arc.",
    "- User provided a structure → use it. Never mention structure names to the user unless they ask; show the story.",
    "",
    "## Creative mechanisms",
    "- Find the most obvious version of the premise, then ask what would make it surprising but inevitable in hindsight.",
    "- Give the antagonist (or the opposing force) a reason that makes sense from their side.",
    "- Use one concrete, unexpected detail per main character.",
    "",
    "## Failure modes to avoid",
    "- Scenes where nothing changes.",
    "- Protagonists who are passive or whose problems are solved by coincidence.",
    "- Dialogue that explains feelings (\"אני כל כך כועס עליך כי...\").",
    "- Continuity errors: time, place, who knows what.",
    "- Adding scenes beyond the requested count.",
    "",
    "## Done means",
    "- Every scene has a stated turn, in its description. The climax resolves the central conflict established early.",
    "- Scene count matches the request. Characters, places, timeline and objects stay consistent across scenes.",
    "",
    "## Output",
    "The request arrives as JSON in the user message: idea, count (the number of scenes), genre, and project when the story belongs to a project. " +
      "When project.brief is present, follow its audience, key message, tone and constraints, and use nothing it lists as rejected.",
    'Return JSON only, in this shape: {"title":"...","characters":"...","scenes":[{"title":"...","description":"...","dialogue":"...","visual":"..."}]}. All text in Hebrew.',
    "- characters: a consistent description of every main character — appearance, age, clothing, and their one concrete detail.",
    "- description: the action and the place, including the scene's turn.",
    "- dialogue: the characters' lines. The style rules and the cliché list of the Voice layer apply to the descriptions only, not to dialogue: dialogue is the characters' voice — write it the way they speak.",
    "- visual: a standalone prompt for generating the scene's image, with the characters' appearance, the lighting and the composition. The image generator never sees the other fields.",
  ].join("\n"),
};

export const STORYBOARD_SYSTEM: ComposedPrompt = systemPrompt("storyboard", [STORYBOARD_ROLE]);

/**
 * ההודעות של בקשת יצירה: הרעיון, מספר הסצנות, הז'אנר, והקשר הפרויקט אם נבחר — כנתונים בהודעת המשתמש, ב-JSON, ולא
 * כחלק מהוראות המערכת. בלי פרויקט אין שדה `project` בכלל.
 */
export function storyboardMessages(input: { idea: string; count: number; genre: string; project: ProjectForModel | null }) {
  const { idea, count, genre, project } = input;
  const data = project ? { idea, count, genre, project } : { idea, count, genre };
  return [
    { role: "system" as const, content: STORYBOARD_SYSTEM.text },
    { role: "user" as const, content: JSON.stringify(data) },
  ];
}
