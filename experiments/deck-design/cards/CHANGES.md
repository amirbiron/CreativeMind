# שינויים בכרטיסים, ולמה

הכרטיסים הועתקו מילה במילה מ-`deck-role-cards-v2.md` (Ck, גרסה 1, ‏sha256 ‏a1328b92…). ההורדה הישירה של הקובץ נחסמה בסשן, ולכן הטקסט הועתק מהקריאה דרך הכלי של Ck, ושורה מורכבת אחת נבדקה מולו (זהה). שכבות Base ו-Voice הועתקו מ-`lib/prompts/layers` (גרסה 1) בקוד, בלי לגעת בהן.

כל שינוי נעשה כהחלפת מחרוזת מפורשת ב-`src/prompts.mjs`, וכל החלפה חייבת להופיע בטקסט המקורי בדיוק פעם אחת. הכרטיסים המוכנים לכל זרוע: `cards/generated/slide-designer.{A,B,C}.txt`.

## לכל הזרועות (דגש 2 של אמיר)

| איפה | מה | למה |
|---|---|---|
| Slide Designer → Output | נוסף שדה `css` לכל שקופית, לצד ה-`css` המשותף | כדי שתיקון של שקופית אחת לא ישנה שקופיות אחרות דרך CSS משותף. הקוד מצמיד כל selector בגיליון של שקופית ל-`section[data-slide="…"]` |
| Slide Designer → Fix mode | "The shared stylesheet is locked in fix mode…" במקום "(and the stylesheet if you changed it)" | אותה סיבה. אם בכל זאת חוזר גיליון משותף שונה, הקוד מתעלם ממנו ורושם את זה ב-`fix-log.json`. נבדק: בכל הזרועות, שקופית שלא תוקנה יצאה זהה בפיקסלים ב-v0 וב-v1 (`isolation.json`) |

## זרוע A (HTML חופשי) — רק חלק פורמט הפלט

- הסעיף "Anchored HTML dialect" הוחלף ב-"HTML dialect": הטקסט האמיתי נכתב בקוד, מילה במילה מהתוכן. בלי `data-el`, בלי bindings ובלי `data-fit`.
- **הבדל שאי אפשר להימנע ממנו:** תמונות (`data-asset`) ותרשימים (`data-chart`) נשארו כמו ב-C. הסיבה: כל הזרועות חייבות לקבל אותם נכסים, ה-sanitizer לא מתיר `<text>` ב-SVG, והכרטיס אוסר לצייר נתונים ביד.
- "Failure modes": ‏"Literal text in HTML, unbound text, URLs" הוחלף ב-"Changing the content's wording; leaving content out; URLs", כי ב-A טקסט בקוד הוא הפורמט עצמו.
- "Fix mode": הוסר "Keep the data-el ids…" (אין מזהים ב-A).

## זרוע B (Scene Graph) — רק חלק פורמט הפלט

- הסעיף "Anchored HTML dialect" הוחלף ב-"Scene graph format": אלמנטים עם `x`, ‏`y`, ‏`w`, ‏`h` ב-px, ‏`z`, ‏`rotation`, סגנון טקסט, צבע כשם טוקן, ו-`ref` לתוכן ולנכסים. אין repeat: כל פריט ממוקם במפורש.
- "Output": ‏`{ slides: [{ id, background, elements, intent_he }] }`, בלי CSS.
- "Hebrew typography": "Titles: use text-wrap: balance" הוחלף ב-"code balances title lines…", כי ב-B הקוד מוסיף `text-wrap: balance` לכותרות.
- "Failure modes" ו-"Fix mode": הניסוח הותאם ל-refs ולמזהי אלמנטים.

## הנחות שלי (לא החלטות שלך)

- **איזו שכבה לאיזה תפקיד:** ה-Art Director וה-Slide Designer מקבלים Base + Voice, כי הם כותבים טקסט עברי שאנשים קוראים (`_he`), כמו `visual-language` ו-`presentation` בטבלה של הפרודקשן. ה-Critic מקבל רק Base, כמו `quality-reviewer`.
- **התמונה:** להנחיה של מחולל התמונות נוסף משפט אחד משלי: "No text, letters or logos anywhere in the image". זה בנוסף ל-`prompt_prefix_en` ולרשימת ה-avoid של הכיוון.
- **אופי הגופנים במילה אחת** (`src/fonts.mjs`): הניסוח שלי, לא נתון מהחבילות.

## שלב 2 (אחרי ה-Spike, באישור של אמיר)

| כרטיס | מה | למה |
|---|---|---|
| Presentation Architect | הועתק מילה במילה מסעיף 1 של `deck-role-cards-v2.md` ל-`cards/architect.txt`, בלי שינוי. מקבל Base + Voice, כמו `presentation` בפרודקשן | נבדקה מול Ck שורה מורכבת אחת (זהה) |
| Slide Designer, זרוע A | שורה חדשה בניב: כל טקסט גלוי נכתב ב-HTML, כולל מספרים. ‏CSS `content` רק ריק. ה-sanitizer אוכף (`generated text`) | ב-Spike מספרי השלבים נבנו ב-`counter()`, ו-dom-to-pptx כתבה את הנוסחה עצמה בקובץ |
| Visual Critic | משפט חדש ב-Rules: התוכן קבוע — אסור לבקש הסרה, קיצור, ניסוח מחדש, שינוי סדר או העברה להערות | ב-Spike ה-Critic ביקש להעביר תוכן להערות, והתיקון מחק שלושה פריטים |

**קלט שאינו שינוי בכרטיס:** לבקשה של ה-Architect למצגת המשקיעים נוסף `sample_data_note` — המקור מסמן את הנתונים כ"לדוגמה", וה-Architect מתבקש להשאיר את הסימון גלוי (דגש 5 של אמיר). קהל ומטרה לכל מצגת — מילה במילה מהטבלה בבריף (4.1). למצגת בית הקפה: מסמך המותג כ-brand constraints ל-Art Director, ושלוש התמונות מהמסמך כנכסים (התיאורים שלהן — שלי).

**הכרטיסים ב-`cards/generated/` משקפים עכשיו את שלב 2.** מה שה-Spike קיבל בפועל שמור בקלט של כל קריאה ב-`out/spike/calls/`.
