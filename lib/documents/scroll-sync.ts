/**
 * גלילה מקבילה בין תיבת המקור לתצוגה במצב מפוצל — לפי אחוזים, כמו `syncScroll` ב-index.html של Markdown-Docs:
 * כל צד זז לאותו אחוז מהמרחק שאפשר לגלול בו. ההתחלה והסוף תמיד נפגשים, וטקסט רגיל נשאר קרוב; בלוק שגבוה בתצוגה
 * הרבה יותר מאשר במקור (תרשים Mermaid, טבלה, קוד ארוך) מזיז את היחס באמצע המסמך. זו הפשרה שנבחרה, במקום מנוע לפי
 * שורות מקור כמו ב-Ck (live-preview-scroll-sync.js ב-CodeBot), שבנוי לעורך שיודע את הגובה של כל שורה (CodeMirror).
 *
 * **סטייה מ-Markdown-Docs:** שם רק העורך מזיז את התצוגה. כאן שני הכיוונים, ולכן צריך לדעת מי מוביל — הצד שהמשתמש
 * נגע בו אחרון (מגע, עכבר, גלגלת, מקלדת, פוקוס). אירוע גלילה של הצד שלא מוביל — כולל הגלילה שהסנכרון עצמו כתב
 * אליו — לא מזיז את הצד השני, וכך הגלילה לא חוזרת כהד.
 *
 * **בזמן רינדור התצוגה לא מובילה.** הרינדור מחליף את כל התוכן, ותרשימים מתחלפים בתיבת "טוען" נמוכה עד שהם
 * מצוירים, כך שהגובה והמיקום של התצוגה זזים בלי שאף אחד גלל. גלילה כזו אינה כוונה של המשתמש, ואסור לה להזיז את
 * העורך. בסוף הרינדור התצוגה מיושרת לפי העורך, שהמיקום שלו לא השתנה. מגע של המשתמש בתצוגה באמצע רינדור גובר:
 * הוא מבטל את ההשהיה (כך שגם רינדור שנכשל ולא דיווח על סיום לא משאיר את הסנכרון כבוי), ובסוף אותו רינדור התצוגה
 * לא זזה — היא בשליטת המשתמש, ויישור היה מושך אותה מתחת לאצבע שלו באמצע גלילה. במקום זה העורך מיושר לפיה: בזמן
 * הרינדור הוא עקב אחרי תצוגה מקוצרת (תרשימים בטעינה), ובלי היישור הזה הצדדים נשארים רחוקים (נמדד: 60% מול 38%).
 */

/** מה שהסנכרון צריך מאלמנט נגלל — כך גם הבדיקות יכולות לעבוד עם אלמנט מדומה */
export type ScrollBox = {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
};

export type ScrollPane = ScrollBox & Pick<EventTarget, "addEventListener" | "removeEventListener">;

/**
 * מזיז את `to` לאותו אחוז גלילה כמו `from`. כש-`from` לא נגלל בכלל (קצר מהחלון שלו), לא נוגעים ב-`to`, כמו
 * ב-Markdown-Docs: אין ממה לגזור מיקום.
 */
export function matchScrollRatio(from: ScrollBox, to: ScrollBox): void {
  const room = from.scrollHeight - from.clientHeight;
  if (room <= 0) return;
  to.scrollTop = (from.scrollTop / room) * Math.max(0, to.scrollHeight - to.clientHeight);
}

// אירועים שמסמנים שהמשתמש עובד עכשיו בצד הזה. focusin — כשתיבת הטקסט מקבלת פוקוס (גם מכפתור בסרגל)
const INTENT_EVENTS = ["pointerdown", "touchstart", "wheel", "keydown", "focusin"] as const;

export type ScrollLink = {
  /** התצוגה מתחילה רינדור: עד renderDone היא לא מזיזה את העורך */
  renderStarted(): void;
  /** הרינדור הסתיים (כולל תרשימים): התצוגה מיושרת לפי העורך — ואם המשתמש נגע בה באמצע הרינדור, העורך לפיה */
  renderDone(): void;
  /** יישור התצוגה לפי העורך — למשל מיד כשנכנסים למצב מפוצל */
  alignPreview(): void;
  dispose(): void;
};

export function linkScroll(editor: ScrollPane, preview: ScrollPane): ScrollLink {
  let leader: ScrollPane = editor;
  let rendering = false;
  // המשתמש נגע בתצוגה מאז שהרינדור הנוכחי התחיל: בסופו העורך מיושר לפיה, ולא היא לפיו. מגע שקדם לרינדור (הלחיצה
  // על תיבת משימה, שמשנה את המקור ורק אז מתחיל רינדור) נמחק ב-renderStarted
  let previewTouched = false;
  const cleanups: (() => void)[] = [];
  const listen = (target: ScrollPane, type: string, handler: () => void) => {
    target.addEventListener(type, handler, { passive: true });
    cleanups.push(() => target.removeEventListener(type, handler));
  };

  for (const pane of [editor, preview]) {
    const other = pane === editor ? preview : editor;
    const lead = () => {
      leader = pane;
      if (pane === preview) {
        rendering = false;
        previewTouched = true;
      }
    };
    for (const type of INTENT_EVENTS) listen(pane, type, lead);
    listen(pane, "scroll", () => {
      if (leader !== pane) return;
      if (pane === preview && rendering) return;
      matchScrollRatio(pane, other);
    });
  }

  return {
    renderStarted: () => {
      rendering = true;
      previewTouched = false;
    },
    renderDone: () => {
      rendering = false;
      if (previewTouched) matchScrollRatio(preview, editor);
      else matchScrollRatio(editor, preview);
    },
    alignPreview: () => matchScrollRatio(editor, preview),
    dispose: () => cleanups.splice(0).forEach((off) => off()),
  };
}
