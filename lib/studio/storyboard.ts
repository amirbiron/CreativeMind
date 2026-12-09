import { isUuid } from "../uuid.ts";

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

/**
 * לכל סצנה מזהה יציב (D1, כמו בשקופיות — lib/studio/presentation.ts): UUID שהשרת מצמיד, ושנשאר עם הסצנה בעריכה ובהזזה. עליו
 * נשען החיבור של תמונה לסצנה שלה (metadata.scene_id), במקום השוואה של טקסט שנשברת בתיקון של פסיק
 */
export type Scene = { id: string; title: string; description: string; dialogue: string; visual: string };
export type Story = { title: string; characters: string; scenes: Scene[] };
/** לוח סיפור כפי שהוא מגיע מבחוץ — מהמודל, מהמסד (מלפני D1) או מהדפדפן: המזהה אופציונלי; withSceneIds הופכת אותו ל-Story */
export type SceneInput = Omit<Scene, "id"> & { id?: string };
export type StoryInput = { title: string; characters: string; scenes: SceneInput[] };

const SCENE_FIELDS = ["title", "description", "dialogue", "visual"] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** המזהה אופציונלי, אבל כשהוא קיים הוא מחרוזת. מחרוזת שאינה UUID לא נדחית כאן — withSceneIds מחליפה אותה */
export function isScene(x: unknown): x is SceneInput {
  return isRecord(x) && (x.id === undefined || typeof x.id === "string")
    && SCENE_FIELDS.every((k) => typeof x[k] === "string" && (x[k] as string).length <= 4000);
}

/** בודקת שהנתונים (מה-AI, מהמסד או מהדפדפן) הם לוח סיפור תקין; אחרי בדיקה מוצלחת TypeScript יודע שזה StoryInput — המזהים עוד לא בטוחים */
export function isStory(v: unknown): v is StoryInput {
  if (!isRecord(v)) return false;
  const { title, characters, scenes } = v;
  return typeof title === "string" && title.trim().length > 0 && title.length <= 200
    && typeof characters === "string" && characters.length <= 8000
    && Array.isArray(scenes) && scenes.length > 0 && scenes.length <= 24 && scenes.every(isScene);
}

/**
 * מצמידה מזהה יציב לכל סצנה — אותם כללים של withSlideIds (lib/studio/presentation.ts): מזהה קיים ותקין נשמר; חסר, לא תקין או
 * כפול (מההופעה השנייה) — מזהה חדש; הסדר והתוכן לא משתנים, וכל סצנה נבנית מחדש מהשדות המוכרים בלבד. newId — בשביל הבדיקות
 */
export function withSceneIds(story: StoryInput, newId: () => string = () => crypto.randomUUID()): Story {
  const seen = new Set<string>();
  const scenes = story.scenes.map((s): Scene => {
    const keep = isUuid(s.id) && !seen.has(s.id.toLowerCase());
    const id = keep ? (s.id as string) : newId();
    seen.add(id.toLowerCase());
    return { id, title: s.title, description: s.description, dialogue: s.dialogue, visual: s.visual };
  });
  return { title: story.title, characters: story.characters, scenes };
}
