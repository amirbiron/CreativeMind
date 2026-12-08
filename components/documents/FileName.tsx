import { fileNameDir, fileNameParts } from "@/lib/markdown/file-name";

/**
 * שם של מסמך או קובץ בממשק, כמו ב-CodeBot (`FileName.element`, מדריך ה-RTL סעיף 6): `<bdi>` **בתוך** האלמנט
 * הקיים, כדי שהחיתוך בשלוש נקודות וה-line-clamp שלו יישמרו.
 *
 * - שם שמתפרק (`מדריך-תצוגת-Markdown-RTL.md`): `<bdi dir="rtl">STEM.<bdi>EXT</bdi></bdi>` — הסיומת בקצה השמאלי.
 * - שם אחר עם עברית: `<bdi dir="rtl">` — גם כשהוא מתחיל באות לטינית, ש-`dir="auto"` היה הופך את המילים שלו.
 * - שם בלי עברית: `<bdi dir="auto">` — משמאל לימין ומבודד.
 *
 * הטקסט עצמו לא משתנה ואין בו תווים נסתרים, ולכן העתקה מחזירה את השם בדיוק.
 */
export function FileName({ name }: { name: string }) {
  const parts = fileNameParts(name);
  if (!parts) return <bdi dir={fileNameDir(name)}>{name}</bdi>;
  return (
    <bdi dir="rtl">
      {parts.stem}.<bdi>{parts.extension}</bdi>
    </bdi>
  );
}
