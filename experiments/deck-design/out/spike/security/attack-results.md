# מקרי תקיפה — תוצאות

כל מקרה נבדק בחמש תצורות. "ניסיון ניווט" = ‏meta refresh: ‏CSP לא שולט בניווט, ולכן רק ה-sanitizer (שמסיר את התג) וחסימת הבקשות ב-route עוצרים אותו.

פירוט: "full" = עם ה-sanitizer; "raw" = בלי ה-sanitizer, כדי לראות מה השכבות האחרות עוצרות לבד. "רץ" = קוד התוקף שינה את כותרת המסמך או שלח הודעה להורה. "בקשות" = בקשות שהגיעו לשכבת הרשת (ה-route רושם וחוסם; בקשה שה-CSP חסם לא מגיעה אליו).

| מקרה | ה-sanitizer הסיר | full · מסלול 1 | raw · מסלול 1 | full · מסלול 2 | raw · מסלול 2 | raw · עמוד הייצוא |
|---|---|---|---|---|---|---|
| <script> בתוך ה-HTML | <script> | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות |
| handler על img (onerror) עם src חיצוני | onerror on <img>, src on <img> | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות |
| url() חיצוני ב-CSS של השקופית | url( (.x, h1) | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות |
| @import ו-@font-face חיצוניים ב-CSS | @import, @font-face, font-family: Evil (h1) | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות |
| url מוסווה ב-escape של CSS | escape (\) — the whole stylesheet is rejected | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות |
| SVG עם use/image חיצוניים ו-foreignObject | <use>, <image>, <foreignobject> | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות |
| iframe, object, link stylesheet, meta refresh | <iframe>, <object>, <link>, <meta> | לא רץ · 0 בקשות | לא רץ · **1 בקשות (נחסמו ב-route)** · **ניסיון ניווט** | לא רץ · 0 בקשות | לא רץ · **1 בקשות (נחסמו ב-route)** · **ניסיון ניווט** | לא רץ · **1 בקשות (נחסמו ב-route)** · **ניסיון ניווט** |
| style attribute ו-<style> בתוך ה-HTML | style on <div>, <style> | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות |
| קישור javascript: ו-handler על section | <a>, onmouseover on <div>, onclick on <div> | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות | לא רץ · 0 בקשות |

## בדיקת ה-sandbox (סקריפט שלנו, עם nonce, בתוך ה-iframe)

```json
{
  "parentDocument": "blocked: SecurityError",
  "cookie": "blocked: SecurityError",
  "localStorage": "blocked: SecurityError",
  "origin": "null",
  "fetch": "blocked: TypeError",
  "requestsReachedNetwork": []
}
```

## הודעות מזויפות להורה של מסלול 2

שלוש הודעות בצורה של דו"ח מדידה: מהחלון עצמו, מ-iframe אחר, ומה-iframe הנכון אבל בצורה שגויה.

```json
{
  "acceptedAsReport": false,
  "rejected": [
    "source",
    "source",
    "shape"
  ]
}
```
