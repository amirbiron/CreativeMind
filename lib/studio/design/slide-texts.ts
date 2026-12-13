import type { OutlineSlide } from "../deck-outline.ts";

/**
 * הטקסט שהקהל אמור לראות על שקופית: הכותרת, וכל שדה ופריט של הבלוקים — מה שהכרטיס של המעצב אומר לכתוב ב-HTML "exactly as it appears in
 * the content". בבלוק נתונים — המסקנה והמקור בלבד: את התוויות של הנקודות הקוד מצייר בגרף, בהרכבה (שלב 3). מועבר מהניסוי
 * (src/pipeline.mjs, ‏expectedStrings), בלי התוויות של הגרף — שם הגרף כבר היה מצויר כשהבדיקה רצה.
 *
 * קובץ טהור, בלי DOM: השרת בודק מולו את ה-HTML (missingTexts ב-design.ts), והעורך בודק מולו את הטקסט שהדפדפן מציג בפועל (fix-issues.ts)
 */
export function slideTexts(slide: OutlineSlide): string[] {
  const out = [slide.title];
  for (const b of slide.blocks) {
    switch (b.type) {
      case "statement": out.push(b.text); break;
      case "points": out.push(...b.items.map((i) => i.text)); break;
      case "quote": out.push(b.text, b.attribution); break;
      case "stat": out.push(b.value, b.label, ...(b.context ? [b.context] : []), b.source); break;
      case "comparison": for (const c of b.columns) out.push(c.label, ...c.items.map((i) => i.text)); if (b.verdict) out.push(b.verdict); break;
      case "process": for (const s of b.steps) out.push(s.label, ...(s.detail ? [s.detail] : [])); break;
      case "data": out.push(b.takeaway, b.source); break;
    }
  }
  return out.filter((t) => t.trim());
}

/** איחוד רווחים, לפני השוואה של טקסט: שבירת שורה ורווח כפול לא הופכים טקסט ל"חסר" */
export const normSpace = (s: string) => s.replace(/\s+/g, " ").trim();

/** מה מהטקסט של השקופית לא מופיע בטקסט שניתן (ה-HTML בלי מה שמוסתר, או מה שהדפדפן מציג) — אחרי איחוד רווחים */
export function textsNotIn(slide: OutlineSlide, text: string): string[] {
  const shown = normSpace(text);
  return slideTexts(slide).filter((t) => !shown.includes(normSpace(t)));
}
