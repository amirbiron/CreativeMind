# הוראות פריסה – CreativeMind AI

הפרויקט מיועד להעלאה ל-GitHub ולפריסה אוטומטית ב-Render. אין צורך בהרצת פקודות מקומית אם בוט הפריסה שלך מטפל בהתקנה ובפריסה.

## 1. הגדרות Render
- Environment: Node
- Build Command: `npm install && npm run build`
- Start Command: `npm run start`
- Node version: 20 ומעלה

## 2. משתני סביבה ב-Render
יש להגדיר באזור Environment:
- `OPENAI_API_KEY` – מפתח API של OpenAI (סודי, ללא NEXT_PUBLIC).
- `NEXT_PUBLIC_SUPABASE_URL` – כתובת פרויקט Supabase.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` – המפתח הציבורי/Publishable של Supabase.

אין להכניס מפתחות סודיים לקובצי הקוד או ל-GitHub.

## 3. הכנת Supabase
1. פותחים את פרויקט Supabase.
2. נכנסים ל-SQL Editor.
3. פותחים את הקובץ `supabase/schema.sql`.
4. מריצים את כל הסקריפט.
5. ב-Authentication > URL Configuration מגדירים את כתובת האתר של Render כ-Site URL.
6. מוסיפים Redirect URL: `https://YOUR-RENDER-DOMAIN/auth/callback`.

## 4. הגדרות אימות
- מומלץ להשאיר אימות כתובת דוא"ל פעיל.
- להגדיר SMTP מותאם לפני השקה לציבור, כדי שמיילי אימות יגיעו בצורה אמינה.
- להגדיר מדיניות סיסמאות מתאימה.

## 5. הערות חשובות
- ה-API משתמש ב-Supabase Auth ומבצע בדיקת משתמש בשרת.
- טבלאות המשתמשים מוגנות באמצעות Row Level Security (RLS).
- אין להשתמש ב-Service Role Key בדפדפן. בשלב הנוכחי אין צורך להגדיר אותו ב-Render.
- לפני השקה ציבורית יש להוסיף הגבלת קצב (rate limiting), ניטור, גיבויים ובדיקות אבטחה.
