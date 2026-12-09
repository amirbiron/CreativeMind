/**
 * המבנה של לוח סיפור והחוקים שלו — מקום אחד לשרת (app/api/storyboards) ולכל מה שבודק את הפלט של המודל. קוד טהור
 * בלי תלויות. הוראות המערכת וההודעות נמצאות ב-storyboard-prompt.ts, שרק השרת מייבא — כמו במצגות (ההסבר ב-presentation.ts):
 * קובץ של מבנה ובדיקות יכול להיטען בדפדפן, והפרומפט כולל את השכבות המשותפות.
 */
/**
 * הז'אנרים שהסטודיו מציע, וברירת המחדל — מקור אחד לבורר בעמוד (app/storyboards/page.tsx) ולכלי open_studio של ה-Copilot,
 * שממלא את הטופס (lib/ai/tools/catalog.ts)
 */
export const STORY_GENRES = ["דרמה", "קומדיה", "מדע בדיוני", "פנטזיה", "הרפתקה", "פרסומת", "סרט תיעודי"] as const;
export const DEFAULT_STORY_GENRE = "דרמה";

export type Scene = { title: string; description: string; dialogue: string; visual: string };
export type Story = { title: string; characters: string; scenes: Scene[] };

const SCENE_FIELDS = ["title", "description", "dialogue", "visual"] as const;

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
