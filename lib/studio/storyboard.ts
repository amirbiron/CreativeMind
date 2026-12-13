import { isUuid } from "../uuid.ts";

/**
 * המבנה של לוח סיפור והחוקים שלו — מקום אחד לשרת (app/api/storyboards) ולכל מה שבודק את הפלט של המודל. קוד טהור
 * בלי תלויות. הוראות המערכת וההודעות נמצאות ב-storyboard-prompt.ts, שרק השרת מייבא — כמו במצגות (ההסבר ב-presentation-prompt.ts):
 * קובץ של מבנה ובדיקות יכול להיטען בדפדפן, והפרומפט כולל את השכבות המשותפות.
 */
/**
 * הז'אנרים שהסטודיו מציע, וברירת המחדל — מקור אחד לבורר בעמוד (app/storyboards/page.tsx) ולכלי open_studio של ה-Copilot,
 * שממלא את הטופס (lib/ai/tools/catalog.ts)
 */
export const STORY_GENRES = ["דרמה", "קומדיה", "מדע בדיוני", "פנטזיה", "הרפתקה", "פרסומת", "סרט תיעודי"] as const;
export const DEFAULT_STORY_GENRE = "דרמה";

/**
 * לכל סצנה מזהה יציב (D1, כמו בשקופיות — lib/studio/deck-outline.ts): UUID שהשרת מצמיד, ושנשאר עם הסצנה בעריכה ובהזזה. עליו
 * נשען החיבור של תמונה לסצנה שלה (metadata.scene_id), במקום השוואה של טקסט שנשברת בתיקון של פסיק
 */
export type Scene = { id: string; title: string; description: string; dialogue: string; visual: string };
export type Story = { title: string; characters: string; scenes: Scene[] };
/**
 * לוח סיפור כפי שהוא מגיע מבחוץ — מהמודל, מהמסד (מלפני D1) או מהדפדפן. המזהה לא נבדק — חסר או מכל טיפוס; withSceneIds הופכת
 * אותו ל-Story ומחליפה כל מזהה לא תקין (כמו בשקופיות, lib/studio/deck-outline.ts)
 */
export type SceneInput = Omit<Scene, "id"> & { id?: unknown };
export type StoryInput = { title: string; characters: string; scenes: SceneInput[] };

const SCENE_FIELDS = ["title", "description", "dialogue", "visual"] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** בודקת את התוכן בלבד: מזהה חסר, לא תקין או מטיפוס אחר הוא לא סיבה לדחות סצנה — withSceneIds מחליפה אותו */
export function isScene(x: unknown): x is SceneInput {
  return isRecord(x)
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
 * מצמידה מזהה יציב לכל סצנה — אותם כללים של withOutlineIds (lib/studio/deck-outline.ts): מזהה קיים ותקין נשמר; חסר, לא תקין או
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

/**
 * לוח סיפור שהמודל החזיר: כל סצנה מקבלת מזהה חדש מהשרת, גם אם המודל החזיר שדה id — אותה סיבה של outlineFromModel
 * (lib/studio/deck-outline.ts). כאן זה חשוב במיוחד: החיבור של תמונה לסצנה שלה נשען על מזהה הסצנה (metadata.scene_id), ומזהה
 * שחוזר בין שני סיפורים היה מחבר תמונה של סצנה אחת לסצנה בסיפור אחר. newId — בשביל הבדיקות
 */
export function storyFromModel(story: StoryInput, newId: () => string = () => crypto.randomUUID()): Story {
  return withSceneIds({
    title: story.title, characters: story.characters,
    scenes: story.scenes.map((s) => ({ title: s.title, description: s.description, dialogue: s.dialogue, visual: s.visual })),
  }, newId);
}
