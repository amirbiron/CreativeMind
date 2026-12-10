/**
 * האילוץ האקראי (ההצעה של ג'נספארק, "המנגנון שחסר"): בכל לחיצה נבחרים מדיה אחת ואילוץ אחד, בקוד ולא במודל, ונשלחים
 * בתגית <כיוון_מוצע>. "מודל בלי אילוץ מייצר את הממוצע; מודל עם אילוץ אקראי מייצר דברים שאין לו ברירה אלא להמציא".
 *
 * המדיות הותאמו למה שהמערכת יודעת לייצר (החלטה של אמיר, 10.12.2026): ברשימה של ג'נספארק היו גם "אינטראקטיבי", "אודיו"
 * ו"כלי", וחוק 7 בפרומפט אוסר להבטיח מה שהמערכת לא יודעת לבצע. וידאו קצר נשאר כלוח סיפור — הסטודיו שמתכנן סרטון.
 * האילוצים — כמו שג'נספארק כתב. הצירוף היחיד שסותר את עצמו, טקסט כתוב בלי מילים, לא נבחר.
 */
export const DIRECTION_MEDIA = ["טקסט כתוב (מסמך)", "מצגת", "לוח סיפור לסרטון קצר", "סדרת תמונות", "תמונה אחת"] as const;
export const DIRECTION_CONSTRAINTS = ["חייב להיגמר בדקה", "לקהל של אדם אחד", "בחתיכה אחת", "בלי מילים", "בגרסה מודפסת"] as const;

export type Direction = { medium: (typeof DIRECTION_MEDIA)[number]; constraint: (typeof DIRECTION_CONSTRAINTS)[number] };

const CONTRADICTIONS: readonly Direction[] = [{ medium: "טקסט כתוב (מסמך)", constraint: "בלי מילים" }];

/** כל הצירופים שמותר לבחור — בשביל הבחירה ובשביל הבדיקות */
export const DIRECTION_PAIRS: readonly Direction[] = DIRECTION_MEDIA.flatMap((medium) => DIRECTION_CONSTRAINTS.map((constraint) => ({ medium, constraint })))
  .filter((d) => !CONTRADICTIONS.some((c) => c.medium === d.medium && c.constraint === d.constraint));

/**
 * צירוף אקראי, בהתפלגות אחידה על הצירופים המותרים. random — מספר ב-[0, 1) (ברירת המחדל Math.random; הבדיקות מעבירות
 * פונקציה קבועה). ערך מחוץ לטווח — או לא מספר — נחשב 0, כדי שהאינדקס תמיד יהיה בתוך הרשימה
 */
export function pickDirection(random: () => number = Math.random): Direction {
  const r = random();
  const safe = Number.isFinite(r) && r >= 0 && r < 1 ? r : 0;
  return DIRECTION_PAIRS[Math.floor(safe * DIRECTION_PAIRS.length)];
}
