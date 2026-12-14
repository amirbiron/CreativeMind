import { OUTLINE_LIMITS, type Block, type OutlineSlide, type VisualBrief } from "./deck-outline.ts";

/**
 * הוספה בעורך (Presentation Studio V2, שלב 5): שקופית, בלוק ופריט חדשים. קובץ טהור — הדפדפן משתמש בו, ובדיקות היחידה בודקות שכל
 * מה שנבנה כאן עובר את הבדיקה של המבנה (isDeckOutline), כמו תוכן מהמודל.
 *
 * הטקסט ההתחלתי: מילים קצרות שמסמנות מה לכתוב ("כותרת חדשה", "נקודה חדשה") ולא שדה ריק — מצגת עם שדה ריק לא עוברת את הבדיקה, והתצוגה
 * (הפעולה render) הייתה נשברת עד שממלאים. כך השקופית החדשה מופיעה מיד בתצוגה, מסומנת "לא עוצבה", והכפתור "עיצוב מחדש" זמין.
 *
 * ההנחיה החזותית של שקופית שהמשתמש הוסיף (החלטה של אמיר, 14.12.2026): ברירת מחדל קבועה, בלי קריאה ל-Architect — תפקיד "ראיה",
 * אנרגיה רגילה, בלי תמונה, והמוקד הוא הכותרת. ההנחיה היא הוראה למעצב ולא תוכן שמוצג, והיא לא נכנסת לטביעת האצבע של התוכן.
 *
 * המזהים — UUID חדש לכל שקופית, בלוק ופריט (withOutlineIds שומרת UUID תקין ולא כפול). ‏crypto.randomUUID זמין בדפדפן (בהקשר מאובטח:
 * https או localhost) וב-Node.
 */

const id = () => crypto.randomUUID();
const L = OUTLINE_LIMITS;

export const NEW_SLIDE_BRIEF: VisualBrief = {
  role: "evidence",
  focal: "הכותרת של השקופית",
  show: "התוכן של השקופית, כמו שהוא כתוב",
  form: "לפי סוג הבלוק",
  density: "כמו בשאר המצגת",
  energy: "normal",
  image: "none",
};

/** פריט חדש ברשימה (נקודה, פריט בעמודה של השוואה) */
export const newItem = (text = "נקודה חדשה") => ({ id: id(), text });
export const newStep = () => ({ id: id(), label: "שלב חדש" });
export const newColumn = () => ({ id: id(), label: "עמודה חדשה", items: [newItem("פריט חדש")] });
export const newPoint = () => ({ id: id(), label: "נקודה חדשה", value: 0 });
export const newSeries = () => ({ id: id(), label: "סדרה חדשה", points: [newPoint()] });

/** בלוק חדש מכל סוג, עם המינימום של כל רשימה (OUTLINE_LIMITS) */
export function newBlock(type: Block["type"]): Block {
  switch (type) {
    case "statement": return { type, id: id(), text: "משפט חדש" };
    case "points": return { type, id: id(), items: Array.from({ length: L.points.min }, () => newItem()) };
    case "quote": return { type, id: id(), text: "ציטוט חדש", attribution: "מי אמר" };
    case "stat": return { type, id: id(), value: "0", label: "מה המספר מודד", source: "מקור" };
    case "comparison": return { type, id: id(), columns: Array.from({ length: L.comparisonColumns.min }, () => newColumn()) };
    case "process": return { type, id: id(), steps: Array.from({ length: L.processSteps.min }, () => newStep()) };
    case "data": return { type, id: id(), unit: "יחידה", series: [newSeries()], source: "מקור", takeaway: "המסקנה" };
  }
}

/** שקופית חדשה: כותרת, משפט אחד, בלי הערות מרצה, וההנחיה של ברירת המחדל */
export function newSlide(): OutlineSlide {
  return { id: id(), title: "כותרת חדשה", blocks: [newBlock("statement")], notes: "", visual_brief: { ...NEW_SLIDE_BRIEF } };
}
