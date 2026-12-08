/*
 * בדיקות למנוע הגלילה המקבילה (lib/documents/scroll-sync.ts) — בלי דפדפן, עם חלונות מדומים.
 *
 * חלון מדומה הוא EventTarget עם scrollTop, scrollHeight ו-clientHeight. בדפדפן, כתיבה ל-scrollTop שמשנה את המיקום
 * מפעילה אירוע scroll מאוחר יותר; כאן הבדיקה מפעילה אותו ביד (scroll), כדי לבדוק בדיוק את המקרה של ההד.
 * הגלילה האמיתית — גלגלת מעל כל צד, רינדור עם תרשימים — נמדדת בדפדפן: tests/browser/editor-view.browser.mjs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkScroll, matchScrollRatio } from "../../lib/documents/scroll-sync.ts";

// בלי parameter properties: Node מריץ TypeScript בהסרת טיפוסים בלבד, והתחביר הזה לא נתמך בה
class Pane extends EventTarget {
  scrollTop = 0;
  scrollHeight: number;
  clientHeight: number;
  constructor(scrollHeight: number, clientHeight: number) {
    super();
    this.scrollHeight = scrollHeight;
    this.clientHeight = clientHeight;
  }
}
const scroll = (pane: Pane, top?: number) => {
  if (top !== undefined) pane.scrollTop = top;
  pane.dispatchEvent(new Event("scroll"));
};
const touch = (pane: Pane, type = "pointerdown") => pane.dispatchEvent(new Event(type));

test("אחוזים: אותו אחוז מהמרחק שאפשר לגלול בו", () => {
  const from = new Pane(1100, 100); // אפשר לגלול 1000
  const to = new Pane(2600, 600); // אפשר לגלול 2000
  from.scrollTop = 250;
  matchScrollRatio(from, to);
  assert.equal(to.scrollTop, 500);
  from.scrollTop = 1000;
  matchScrollRatio(from, to);
  assert.equal(to.scrollTop, 2000);
});

test("אחוזים: מקור שלא נגלל לא נוגע ביעד, ויעד שלא נגלל מקבל 0", () => {
  const short = new Pane(100, 100);
  const to = new Pane(1000, 100);
  to.scrollTop = 321;
  matchScrollRatio(short, to);
  assert.equal(to.scrollTop, 321);
  const from = new Pane(1000, 100);
  from.scrollTop = 450;
  const noRoom = new Pane(50, 100);
  matchScrollRatio(from, noRoom);
  assert.equal(noRoom.scrollTop, 0);
});

test("ברירת המחדל: העורך מוביל, והגלילה של התצוגה שהוא גרם לה לא חוזרת אליו", () => {
  const editor = new Pane(1100, 100);
  const preview = new Pane(2100, 100);
  linkScroll(editor, preview);
  scroll(editor, 500);
  assert.equal(preview.scrollTop, 1000);
  // ההד: הדפדפן מדווח שהתצוגה זזה. העורך לא אמור לזוז — גם לא כשהמספרים לא בדיוק הפיכים
  editor.scrollTop = 499;
  scroll(preview, 1003);
  assert.equal(editor.scrollTop, 499);
});

for (const intent of ["pointerdown", "touchstart", "wheel", "keydown", "focusin"]) {
  test(`${intent} בתצוגה מעביר אליה את ההובלה, והעורך לא מחזיר הד`, () => {
    const editor = new Pane(1100, 100);
    const preview = new Pane(2100, 100);
    linkScroll(editor, preview);
    touch(preview, intent);
    scroll(preview, 1500);
    assert.equal(editor.scrollTop, 750);
    preview.scrollTop = 1499;
    scroll(editor, 760);
    assert.equal(preview.scrollTop, 1499);
  });
}

test("בזמן רינדור התצוגה לא מזיזה את העורך, ובסוף הרינדור היא מיושרת לפי העורך", () => {
  const editor = new Pane(1100, 100);
  const preview = new Pane(2100, 100);
  const link = linkScroll(editor, preview);
  touch(preview);
  scroll(preview, 1000);
  assert.equal(editor.scrollTop, 500);
  link.renderStarted();
  // הרינדור מחליף את התוכן: התרשימים נמוכים עד שהם מצוירים, והתצוגה "זזה" בלי שאיש גלל
  preview.scrollHeight = 900;
  scroll(preview, 800);
  assert.equal(editor.scrollTop, 500);
  // התרשימים צוירו
  preview.scrollHeight = 2100;
  link.renderDone();
  assert.equal(preview.scrollTop, 1000);
});

test("מגע בתצוגה באמצע רינדור מבטל את ההשהיה — גם רינדור שלא דיווח על סיום לא משאיר את הסנכרון כבוי", () => {
  const editor = new Pane(1100, 100);
  const preview = new Pane(2100, 100);
  const link = linkScroll(editor, preview);
  link.renderStarted();
  touch(preview, "wheel");
  scroll(preview, 400);
  assert.equal(editor.scrollTop, 200);
});

test("מגע בתצוגה באמצע רינדור — בסופו היא לא זזה, העורך מיושר לפיה, והרינדור הבא חוזר ליישור הרגיל", () => {
  const editor = new Pane(1100, 100);
  const preview = new Pane(2100, 100);
  const link = linkScroll(editor, preview);
  link.renderStarted();
  touch(preview, "touchstart");
  scroll(preview, 400);
  assert.equal(editor.scrollTop, 200);
  // התרשימים צוירו והתצוגה גדלה: המשתמש עדיין גולל בה, ואסור למשוך אותה למיקום שמחושב מהעורך
  preview.scrollHeight = 2600;
  link.renderDone();
  assert.equal(preview.scrollTop, 400);
  // העורך עקב אחרי תצוגה קצרה יותר (20%); עכשיו הוא מיושר ל-16%, האחוז של התצוגה אחרי שגדלה
  assert.equal(editor.scrollTop, 160);
  // רינדור חדש בלי מגע בתצוגה: התצוגה מיושרת לפי העורך
  editor.scrollTop = 200;
  link.renderStarted();
  link.renderDone();
  assert.equal(preview.scrollTop, 500);
});

test("רינדור שנגעו בו באמצע ונכשל (בלי renderDone) לא מבטל את היישור של הרינדור הבא", () => {
  const editor = new Pane(1100, 100);
  const preview = new Pane(2100, 100);
  const link = linkScroll(editor, preview);
  link.renderStarted();
  touch(preview, "wheel");
  scroll(preview, 400);
  // הרינדור נכשל ולא דיווח על סיום. העורך זז בינתיים בהקלדה, והמקור שוב השתנה
  touch(editor, "keydown");
  scroll(editor, 300);
  assert.equal(preview.scrollTop, 600);
  link.renderStarted();
  // הרינדור החדש שינה את גובה התצוגה: רק יישור בסופו מביא אותה ל-30% מהגובה החדש (750), ולא משאיר אותה ב-600
  preview.scrollHeight = 2600;
  link.renderDone();
  assert.equal(preview.scrollTop, 750);
});

test("מגע בתצוגה לפני הרינדור (סימון משימה) לא מבטל את היישור בסופו", () => {
  const editor = new Pane(1100, 100);
  const preview = new Pane(2100, 100);
  const link = linkScroll(editor, preview);
  touch(preview);
  scroll(preview, 1000);
  assert.equal(editor.scrollTop, 500);
  // הלחיצה על תיבת הסימון קרתה לפני שהמקור השתנה, ורק אז מתחיל הרינדור
  link.renderStarted();
  preview.scrollHeight = 900;
  scroll(preview, 800);
  preview.scrollHeight = 2100;
  link.renderDone();
  assert.equal(preview.scrollTop, 1000);
  assert.equal(editor.scrollTop, 500);
});

test("העורך ממשיך להזיז את התצוגה גם בזמן רינדור (הקלדה רציפה)", () => {
  const editor = new Pane(1100, 100);
  const preview = new Pane(2100, 100);
  const link = linkScroll(editor, preview);
  link.renderStarted();
  touch(editor, "keydown");
  scroll(editor, 300);
  assert.equal(preview.scrollTop, 600);
});

test("alignPreview מיישר את התצוגה לפי העורך, ו-dispose מנתק את כל המאזינים", () => {
  const editor = new Pane(1100, 100);
  const preview = new Pane(2100, 100);
  const link = linkScroll(editor, preview);
  editor.scrollTop = 100;
  link.alignPreview();
  assert.equal(preview.scrollTop, 200);
  link.dispose();
  scroll(editor, 900);
  assert.equal(preview.scrollTop, 200);
  touch(preview);
  scroll(preview, 1800);
  assert.equal(editor.scrollTop, 900);
});
