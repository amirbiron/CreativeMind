import type { DeckOutlineInput } from "./deck-outline.ts";
import type { StoryInput } from "./storyboard.ts";

/**
 * הבדיקות בזמן ריצה של הסטודיו (המפרט V2, הטבלה "מוחות הסטודיו": "מספר השקופיות שהתבקש", "מספר הסצנות", "הנחיה
 * חזותית עצמאית בכל סצנה"). **החלטה של אמיר (9.12.2026):** בדיקה שנכשלת לא מפילה את הבקשה ולא שולחת אותה שוב — התוצר
 * מוצג, ולצידו הערה. הפונקציות מחזירות את ההערות בעברית, מוכנות להצגה; מערך ריק — הכול תקין.
 *
 * הבדיקות שהן חלק מהמבנה עצמו (מספר הבלוקים והנקודות, אורך השדות) נשארות ב-isDeckOutline / isStory: תוצר שעובר אותן לא נשמר
 * ולא מוצג. ערכת הבדיקות מודדת את אותם דברים ב-count_matches_request וב-visual_standalone (lib/evals/checks.ts), עם עוגנים
 * שנקבעו בכל מקרה — בזמן ריצה אין עוגנים, ולכן כאן נבדק רק שההנחיה לא ריקה.
 */

/** ההערות על מצגת שנוצרה: מספר השקופיות מול מה שהתבקש */
export function deckWarnings(deck: Pick<DeckOutlineInput, "slides">, requested: number): string[] {
  const n = deck.slides.length;
  return n === requested ? [] : [`התבקשו ${requested} שקופיות, והמצגת כוללת ${n}.`];
}

/** ההערות על לוח סיפור שנוצר: מספר הסצנות מול מה שהתבקש, וסצנות בלי הנחיה חזותית */
export function storyWarnings(story: StoryInput, requested: number): string[] {
  const warnings: string[] = [];
  const n = story.scenes.length;
  if (n !== requested) warnings.push(`התבקשו ${requested} סצנות, ולוח הסיפור כולל ${n}.`);
  const empty = story.scenes.flatMap((scene, i) => (scene.visual.trim() ? [] : [i + 1]));
  if (empty.length) {
    warnings.push(empty.length === 1
      ? `בסצנה ${empty[0]} אין הנחיה חזותית, ולכן אי אפשר ליצור לה תמונה עד שתכתבו אותה.`
      : `בסצנות ${empty.join(", ")} אין הנחיה חזותית, ולכן אי אפשר ליצור להן תמונה עד שתכתבו אותה.`);
  }
  return warnings;
}
