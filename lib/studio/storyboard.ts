import type { ProjectForModel } from "../projects/context.ts";

/**
 * המבנה של לוח סיפור והחוקים שלו — מקום אחד לשרת (app/api/storyboards) ולכל מה שבודק את הפלט של המודל. קוד טהור
 * בלי תלויות. הבדיקה והוראות המערכת עברו לכאן מהנתיב בלי שינוי.
 */
export type Scene = { title: string; description: string; dialogue: string; visual: string };
export type Story = { title: string; characters: string; scenes: Scene[] };

const SCENE_FIELDS = ["title", "description", "dialogue", "visual"] as const;

/**
 * אורך התשובה שלוח סיפור צריך, בטוקנים, לפני המקום לחשיבה ש-textRequest מוסיף (lib/ai/model.ts). מקום אחד לנתיב
 * ולסקריפט scripts/check-json-object.ts.
 */
export const STORYBOARD_ANSWER_TOKENS = 5000;

/** הוראות המערכת ליצירת לוח סיפור */
export const STORYBOARD_SYSTEM_PROMPT =
  'כתוב בעברית לוח סיפור עקבי. החזר JSON בלבד: {"title":"שם","characters":"תיאור דמויות עקבי","scenes":[{"title":"שם סצנה","description":"פעולה ומיקום","dialogue":"דיאלוג","visual":"הנחיה עצמאית ליצירת תמונה הכוללת מראה דמויות, תאורה וקומפוזיציה"}]}. שמור על רצף ועל מספר הסצנות המבוקש.';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function isScene(x: unknown): x is Scene {
  return isRecord(x) && SCENE_FIELDS.every((k) => typeof x[k] === "string" && (x[k] as string).length <= 4000);
}

/** בודקת שהנתונים (מה-AI או מהדפדפן) הם לוח סיפור תקין; אחרי בדיקה מוצלחת TypeScript יודע שזה Story */
export function isStory(v: unknown): v is Story {
  if (!isRecord(v)) return false;
  const { title, characters, scenes } = v;
  return typeof title === "string" && title.trim().length > 0 && title.length <= 200
    && typeof characters === "string" && characters.length <= 8000
    && Array.isArray(scenes) && scenes.length > 0 && scenes.length <= 24 && scenes.every(isScene);
}

/**
 * ההודעות של בקשת יצירה: הרעיון, מספר הסצנות, הז'אנר, והקשר הפרויקט אם נבחר — כנתונים בהודעת המשתמש, ב-JSON,
 * ולא כחלק מהוראות המערכת. בלי פרויקט אין שדה `project` בכלל, כך שהבקשה זהה למה שנשלח לפני שהקשר הפרויקט נוסף.
 * הנתיב (app/api/storyboards) והסקריפט scripts/check-json-object.ts בונים את ההודעות כאן.
 */
export function storyboardMessages(input: { idea: string; count: number; genre: string; project: ProjectForModel | null }) {
  const { idea, count, genre, project } = input;
  const data = project ? { idea, count, genre, project } : { idea, count, genre };
  return [
    { role: "system" as const, content: STORYBOARD_SYSTEM_PROMPT },
    { role: "user" as const, content: JSON.stringify(data) },
  ];
}
