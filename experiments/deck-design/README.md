# ניסוי עיצוב מצגות — Spike

ניסוי מבודד: לא מיובא מהאפליקציה, לא נכנס ל-build, ל-tsconfig או ל-lint שלה (מוחרג בשורש), ואין בו מיגרציות או גישה ל-Supabase. מה שנלקח מהפרודקשן הועתק ולא יובא: שכבות Base ו-Voice, פרמטרי המודל והמחירון.

**התוצאות:** `out/spike/REPORT.md` (עמוד אחד), והגלריה `out/spike/index.html`.

## מה יש כאן

| נתיב | מה |
|---|---|
| `content/deck.source.json` | ארבע השקופיות, כתובות ביד. כל נתון, מקור ושם מסומנים כמדומים |
| `content/deck.json` | אותו תוכן אחרי בדיקת Zod והצמדת מזהים (`sl_*`, ‏`b_*`, ‏`i_*`). קבוע לכל הזרועות |
| `cards/` | הכרטיסים מ-Ck, מילה במילה, ו-`CHANGES.md` עם כל שינוי והסיבה שלו. `generated/` — הכרטיס המוכן לכל זרוע |
| `fonts/verification.json` | אימות 16 הגופנים: רישיון OFL, ‏27 אותיות עבריות, ספרות ולטינית בכל משקל |
| `src/` | תוכן וחתימות, sanitizer, מיזוג, Scene Graph, תרשימים, מסמך ו-CSP, התאמה ומדידה, שני מסלולי רינדור, ייצוא, קריאות למודל |
| `scripts/spike.mjs` | הריצה: כיוון ← תמונה ← עיצוב ← רינדור ← ביקורת ← תיקון ← v1 ← ייצוא. ממשיך מאיפה שנעצר, בלי לקרוא שוב למודל |
| `scripts/{stress,security,measure-paths,costs,gallery}.mjs` | מבחני לחץ, מקרי תקיפה, השוואת מסלולים, עלויות, גלריה |
| `tests/` | חתימות (בריף 2.8 ודגשים 3–4), ‏sanitizer והצמדת CSS (דגש 2), חפיפה לפי דיו בדפדפן |

## הרצה

```bash
cd experiments/deck-design && npm install
```

```bash
python3 scripts/verify_fonts.py && python3 scripts/fonts_to_ttf.py
```

```bash
node --test tests/*.test.mjs
```

```bash
node scripts/spike.mjs
```

המפתח: `OPENAI_API_KEY` מהסביבה או מקובץ `.env` בתיקייה הזו (לא נכנס ל-git). ‏`fonts_to_ttf.py` מתקין גם עותק מקומי של הגופנים ב-`~/.local/share/fonts/deck-design`, רק לרינדור של קובצי ה-pptx ב-LibreOffice.
