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

משתנים אופציונליים (אם לא מגדירים, חלה ברירת המחדל):
- `OPENAI_TEXT_MODEL` – מודל הטקסט. ברירת מחדל: `gpt-6.2-sol`. הקוד שולח פרמטרים של מודל חשיבה (`reasoning_effort`, בלי `temperature`), אז כדאי לבחור מודל חשיבה.
- `AI_CHAT_HISTORY_MESSAGES` – כמה מההודעות האחרונות בשיחה העוזר רואה, בעמוד הבית ובפרויקט. ברירת מחדל: 50. ‏0 מכבה את הזיכרון. ערך לא תקין מתעלם ממנו ונרשמת אזהרה בלוג.
- `AI_CHAT_HISTORY_MAX_CHARS` – תקרת התווים הכוללת של ההיסטוריה שנשלחת למודל. ברירת מחדל: 400,000 (מתאים ל-`gpt-6.2-sol`; במודל עם חלון קטן יותר צריך להוריד).
- `OPENAI_IMAGE_MODEL` – מודל התמונות. ברירת מחדל: `gpt-image-2.6-sunburst`. למודל אחר צריך פרופיל ספק ב-`lib/studio/image.ts`, אחרת מוח התמונות לא רץ.
- `ADMIN_USER_IDS` – מזהי המשתמשים של האדמינים, מופרדים בפסיקים (המזהה נמצא ב-Supabase, ‏Authentication ← Users). לאדמין אין מכסות: לא התקציב היומי של ה-AI, ולא מכסות התמונות, המצגות ולוחות הסיפור. ריק — אין אדמינים.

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
