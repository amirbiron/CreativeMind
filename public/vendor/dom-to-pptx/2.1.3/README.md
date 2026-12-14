# dom-to-pptx 2.1.3 — קובץ הדפדפן בלבד

הספרייה שממירה את השקופיות ל-PowerPoint (Presentation Studio V2, שלב 4). כאן רק `dist/dom-to-pptx.bundle.js` מהחבילה, והרישיון שלה (`LICENSE.txt`, ‏MIT). הקובץ נטען בתוך מסמך הייצוא, ב-iframe האטום (`lib/studio/design/assemble.ts`, ‏`export-page.ts`).

למה קובץ ולא תלות ב-npm (החלטה של אמיר, 14.12.2026): לחבילה יש תלות ב-puppeteer, בשביל כלי שורת הפקודה שלה, וההתקנה של puppeteer מורידה את כל כרום (`postinstall`) בכל בנייה ב-Render. הדפדפן צריך רק את הקובץ הזה, והוא עצמאי: pptxgenjs, ‏html2canvas, ‏jszip, ‏opentype.js ו-fonteditor-core כבר בתוכו.

המקור: `npm pack dom-to-pptx@2.1.3`. טביעת האצבע של החבילה זהה לזו שב-registry (‏`dist.shasum` ‏`5a61eaaade1ff53be40ccdfa8f5a20a906c9fe10`). ה-sha256 של הקובץ — `2e43b6e8d09e3820e8860d066f1ef3b5328cc5e4e76fd50af4aaf34c2620119c` — נבדק ב-`tests/studio/export.test.ts`, כך ששינוי בקובץ בלי עדכון מכוון נופל בבדיקות.

עדכון לגרסה חדשה: תיקייה חדשה בשם הגרסה, אותה בדיקה של טביעת האצבע מול ה-registry, עדכון ה-sha256 בבדיקה ובקבוע `DOM_TO_PPTX_PATH`, והרצה של בדיקות הייצוא בדפדפן (`tests/browser/export-page.browser.mjs`).
