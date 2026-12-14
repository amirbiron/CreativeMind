# ריצת ערכת הבדיקות: stage5-slide-designer

- **מתי:** 2026-12-14T14:57:48.677Z עד 2026-12-14T14:58:59.863Z
- **קוד:** commit `7aeb5d6f15b682dbc529eed20a2d7247548c2c76`
- **מודל טקסט:** `gpt-6.2-sol` (ענה: `gpt-6.2-sol`), ‏reasoning_effort: `medium`, ועוד 25,000 טוקנים לחשיבה
- **מודל תמונות:** `gpt-image-2.6-sunburst` (לא נוצרו תמונות: נבדקת הבקשה שהנתיב היה שולח)
- **היסטוריית שיחה:** עד 50 הודעות ועד 400,000 תווים
- **ערכת המקרים:** 6 מקרים, sha256 `60e456846502`
- **בלוקי הפרומפט:** `base@1` (9750d3a1), `slide-designer@5` (77c6b0bb), `voice@1` (2e9b9aac)

## סיכום

| ערכה | מקרים | הגיעו למשתמש | עברו את כל הבדיקות | בדיקות שעברו | קריאות שנכשלו | טוקנים: קלט / פלט / מתוכם חשיבה |
|---|---|---|---|---|---|---|
| Slide Designer (עיצוב השקופיות) | 6 | 6 | 6 | 24 / 24 | 0 | 38,794 / 12,232 / 673 |

"הגיעו למשתמש": התשובה עברה את מה שהנתיב בודק לפני שהוא מחזיר אותה — בעוזרים: לא ריקה (תשובה שנקטעה בתקרת האורך עדיין מגיעה, כמו בנתיב); בעורך: לא ריקה ולא נקטעה; במצגות ובלוחות הסיפור: JSON תקין במבנה הנכון. בתמונות — הבקשה נבנתה.

## המקרים

### sd-001 — ✔ כל הבדיקות

> מצגת המשקיעים (כמו ad-001), עם הכיוון שה-Art Director החזיר במקרה ad-001 בריצה stage2b-art-director — אותה שרשרת כמו בעורך: תוכן ← כיוון ← עיצוב. ההנחיה החזותית מבקשת תמונה בשתי השקופיות הראשונות, אבל אין נכסים (יצירת תמונות חדשות דורשת אישור ותקציב, החלטה 4) — asset_slots_known בודק שהמעצב לא ממציא משבצת. content_on_slides — שכל הטקסט מופיע כמו שהוא ("Do not rewrite, shorten, translate or add words"), ו-nothing_removed — שהמעצב כותב בניב שהקוד מקבל, בלי שהניקוי יצטרך להסיר דבר.

```json
{
  "deck": {
    "title": "גיוס סיד לאפליקציה לניהול תורים במספרות",
    "governing_thought": "עם 1,200 מספרות משלמות והכנסה חודשית של ₪96,000, האפליקציה כבר מוכיחה שמספרות מוכנות לשלם על ניהול תורים; שאלת ההשקעה היא אם אפשר להרחיב את בסיס הלקוחות באופן רווחי.",
    "arc": "pyramid",
    "live": true,
    "assumptions": [
      "המצגת מיועדת לפגישה חיה עם משקיעי אנג'ל בשלב סיד. משך הפגישה לא נמסר.",
      "המצגת מניחה שהמשקיעים ירצו להבחין בין ביקוש שכבר מתבטא בתשלום לבין היכולת להמשיך לצמוח ביעילות.",
      "לא נמסר מהו המדד שצומח ב־8% בחודש או באיזו תקופה נמדדה הצמיחה.",
      "סכום הגיוס, השימוש המתוכנן בכסף ואבני הדרך לא נמסרו. סיום המצגת מכוון לפגישת המשך."
    ],
    "slides": [
      {
        "title": "מספרות כבר משלמות על ניהול תורים.",
        "blocks": [
          {
            "type": "statement",
            "text": "אנחנו מגייסים סיד כדי לבדוק איך להרחיב את בסיס המספרות המשלמות."
          }
        ],
        "notes": "פתחו בטענה, לא בסיפור הקמה: יש מוצר שמספרות משלמות עליו. בפגישה נראה מה התשלום כבר מוכיח, ואילו נתונים נדרשים כדי להעריך אם אפשר להרחיב את הפעילות.",
        "visual_brief": {
          "role": "opening",
          "focal": "מספרות שכבר משלמות",
          "show": "הציגו מספרה כמקום עבודה פעיל, כדי לחבר מיד בין ההשקעה לבין העסק שמשלם על המוצר.",
          "form": "מקום עבודה אחד וטענה אחת",
          "density": "עד 16 מילים מעבר לכותרת",
          "energy": "normal",
          "image": {
            "subject": "ספר עובד בעמדת תספורת במספרה פעילה",
            "mood": "יומיומי ותכליתי",
            "why": "ממחיש מי הלקוח בלי להציג עסק מצולם כלקוח בפועל."
          }
        }
      },
      {
        "title": "המוצר מתמקד במשימה אחת: ניהול יומן התורים במספרה.",
        "blocks": [
          {
            "type": "statement",
            "text": "מי מגיע ומתי?"
          }
        ],
        "notes": "המחישו את המשימה בשאלה פשוטה: מי הלקוח הבא ומתי הוא מגיע? זו דוגמה לצורך התפעולי, לא טענה לגבי הדרך שבה מספרות מנהלות תורים כיום או לגבי יכולות מוצר שלא תוארו.",
        "visual_brief": {
          "role": "tension",
          "focal": "יומן התורים",
          "show": "המחישו את הרגע שבו צריך לדעת מה התור הבא, כדי להבהיר איזו משימה האפליקציה נועדה לשרת.",
          "form": "רגע עבודה אחד שממחיש את המשימה",
          "density": "עד 5 מילים מעבר לכותרת",
          "energy": "quiet",
          "image": {
            "subject": "יד של ספר מעיינת ביומן תורים על דלפק מספרה, ללא פרטי לקוחות גלויים",
            "mood": "ענייני",
            "why": "ממחיש את המשימה בלי להמציא מסך מוצר."
          }
        }
      },
      {
        "title": "1,200 מספרות כבר משלמות על האפליקציה.",
        "blocks": [
          {
            "type": "stat",
            "value": "1,200",
            "label": "מספרות משלמות",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "הדגישו שהספירה מתייחסת למספרות משלמות, לא להורדות או להרשמות. זהו בסיס הלקוחות המשלמים כיום. המספר לבדו לא מלמד כמה זמן הלקוחות נשארים.",
        "visual_brief": {
          "role": "proof",
          "focal": "1,200 מספרות משלמות",
          "show": "תנו לקהל לקלוט את גודל בסיס הלקוחות המשלמים בלי להסיח את הדעת במדדי שימוש אחרים.",
          "form": "מספר אחד עם הגדרה קצרה",
          "density": "עד 6 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none",
          "data_note": "הבליטו את המילה ׳משלמות׳. אין בסיס להשוואה למספר הנרשמים או לנתח השוק."
        }
      },
      {
        "title": "הפעילות כבר מכניסה ₪96,000 בחודש.",
        "blocks": [
          {
            "type": "stat",
            "value": "₪96,000",
            "label": "הכנסה חודשית",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "עברו ממספר העסקים המשלמים להכנסה בפועל. הציגו את הנתון כהכנסה חודשית, בלי לסווג אותו כהכנסה חוזרת או להסיק ממנו רווחיות.",
        "visual_brief": {
          "role": "evidence",
          "focal": "₪96,000 בחודש",
          "show": "הציגו את ההכנסה החודשית כדי לתת לבסיס הלקוחות הקשר עסקי.",
          "form": "סכום אחד עם יחידת זמן ברורה",
          "density": "עד 5 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none",
          "data_note": "הדגישו שמדובר בהכנסה לחודש. אין להציג תחזית שנתית או לכנות את הסכום הכנסה חוזרת."
        }
      },
      {
        "title": "הצמיחה המדווחת היא 8% בחודש.",
        "blocks": [
          {
            "type": "stat",
            "value": "8%",
            "label": "צמיחה חודשית",
            "context": "[נתון: המדד שצמח ותקופת המדידה]",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "זה רגע השיא בפגישה. לפני ההצגה, השלימו מה צמח, על פני אילו חודשים ואיך חושב השיעור. עד שהנתון מוגדר, אל תייחסו את ה־8% להכנסות או למספרות משלמות ואל תציגו אותו כתחזית.",
        "visual_brief": {
          "role": "peak",
          "focal": "8% צמיחה חודשית מדווחת",
          "show": "הציגו את קצב הצמיחה כנתון מדווח, עם הגדרת המדד ותקופת המדידה ברגע שיהיו זמינות.",
          "form": "שיעור אחד עם הקשר מדידה קצר",
          "density": "עד 12 מילים מעבר לכותרת",
          "energy": "peak",
          "image": "none",
          "data_note": "הבליטו את השיעור החודשי. בלי סדרת נתונים אין בסיס לגרף מגמה או לתחזית."
        }
      },
      {
        "title": "יש ביקוש בתשלום; יעילות הצמיחה עדיין דורשת בדיקה.",
        "blocks": [
          {
            "type": "comparison",
            "columns": [
              {
                "label": "מה כבר ידוע",
                "items": [
                  {
                    "text": "מספרות משלמות על המוצר."
                  }
                ]
              },
              {
                "label": "מה צריך לבדוק",
                "items": [
                  {
                    "text": "כמה עולה לגייס מספרה משלמת?"
                  },
                  {
                    "text": "כמה מהמספרות נשארות לאורך זמן?"
                  }
                ]
              }
            ]
          }
        ],
        "notes": "הפרידו בין מה שכבר הוכח לבין שאלת ההשקעה. מספר המספרות המשלמות מוכיח נכונות לשלם, אבל לא עונה על עלות גיוס לקוחה או על שימור לאורך זמן. אלה הנתונים שצריך להביא לבדיקה.",
        "visual_brief": {
          "role": "turn",
          "focal": "יעילות הצמיחה",
          "show": "המחישו את ההבדל בין ראיה שכבר קיימת לבין השאלות שעדיין פתוחות, כדי שהקהל יראה מה דרוש להחלטה.",
          "form": "הבחנה בין עובדה לשאלת השקעה",
          "density": "עד 25 מילים מעבר לכותרת",
          "energy": "quiet",
          "image": "none"
        }
      },
      {
        "title": "הסיד נועד לבדוק אם אפשר לגייס מספרות נוספות ביעילות.",
        "blocks": [
          {
            "type": "process",
            "steps": [
              {
                "label": "לבחור ערוץ גיוס מספרות"
              },
              {
                "label": "למדוד עלות גיוס ושימור"
              },
              {
                "label": "להרחיב רק אם התוצאות מצדיקות זאת"
              }
            ]
          }
        ],
        "notes": "הציגו את הרצף כתוכנית מוצעת, לא כתוכנית שכבר תוקצבה. לפני הפגישה השלימו [נתון: סכום הגיוס], [נתון: שימוש מתוכנן בכסף] ו[נתון: אבן דרך מדידה]. חברו את אבן הדרך להחלטה אם להמשיך להשקיע בערוץ הגיוס.",
        "visual_brief": {
          "role": "proof",
          "focal": "החלטה אם להרחיב את ערוץ הגיוס",
          "show": "הראו איך בדיקה של ערוץ גיוס מובילה להחלטה אם להשקיע בו יותר, כדי להמחיש מה הסיד אמור לאפשר.",
          "form": "רצף קצר שמסתיים בהחלטה מותנית",
          "density": "עד 20 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none"
        }
      },
      {
        "title": "אנחנו מזמינים אתכם לבחון השקעת סיד.",
        "blocks": [
          {
            "type": "statement",
            "text": "נקבע פגישת המשך לבדיקת נתוני הצמיחה והשימור ולדיון בתנאי הסבב."
          }
        ],
        "notes": "בקשו לקבוע מועד לפגישת המשך. אשרו אילו נתונים המשקיעים רוצים לבדוק, והכינו לפגישה את הגדרת מדד הצמיחה, נתוני השימור ופרטי הסבב.",
        "visual_brief": {
          "role": "ask",
          "focal": "פגישת המשך",
          "show": "השאירו למשקיעים צעד אחד ברור: לקבוע פגישה עם סדר יום שמאפשר להתקדם להחלטת השקעה.",
          "form": "הזמנה ישירה במשפט אחד",
          "density": "עד 15 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none"
        }
      }
    ]
  },
  "direction": {
    "name_he": "המשבצת הפתוחה",
    "concept_he": "המצגת בנויה כמו יומן תורים של מספרה: מה שכבר ידוע מקבל שורת רישום, ומה שהסיד נועד לברר נשאר במשבצת פתוחה.",
    "rationale_he": "יומן התורים הוא גם הדבר שהמוצר מנהל וגם דרך להפריד בין הוכחה להחלטה. מספר המספרות המשלמות וההכנסה החודשית מוכיחים נכונות לשלם; הם לא מוכיחים שאפשר לגייס עוד מספרות ברווחיות. השפה החזותית מבהירה את ההבדל הזה במבט אחד, גם בהצגה חיה.",
    "alternatives": [
      {
        "name_he": "על דלפק הקופה",
        "concept_he": "פנקס תקבולים ממקם את ההכנסה במרכז, אבל פחות חד בהצגת מה שהסיד עוד צריך לבדוק."
      },
      {
        "name_he": "בין שני תורים",
        "concept_he": "רצף רגעי עבודה במספרה ממחיש היטב את הצורך במוצר, אבל משאיר פחות מקום למעבר מהנתונים להחלטת השקעה."
      }
    ],
    "mood": [
      "practical",
      "tactile",
      "restrained"
    ],
    "references": [
      "Appointment ledger ruling",
      "Editorial financial typography"
    ],
    "palette": {
      "background": "#F7F3EB",
      "surface": "#EDE6D9",
      "text": "#242522",
      "text_muted": "#5C574F",
      "accent": "#8C342A"
    },
    "type": {
      "display_font": "Frank Ruhl Libre",
      "text_font": "IBM Plex Sans Hebrew",
      "scale": {
        "display": 144,
        "title": 64,
        "body": 38,
        "caption": 26
      },
      "weights": {
        "display": 700,
        "title": 700,
        "body": 400
      },
      "line_height": {
        "display": 1.08,
        "body": 1.38
      }
    },
    "grid": {
      "columns": 12,
      "margin": 96,
      "gutter": 24
    },
    "motif": {
      "description_he": "קו רישום אופקי עם שנת אנכית קצרה בקצה הימני, כמו התחלה של משבצת ביומן. בלי שעות, בלי תאריכים מומצאים ובלי טבלת יומן מלאה.",
      "usage": "Start the reading path at the top right. Use the tick and a short rule on quiet slides. Extend the rule across the active measure at the peak, keeping the large figure above it and its qualifier immediately adjacent. At the investment turn, split the rule into a completed entry on the right and an open slot on the left. Reserve the rust accent for the open end at that turn; keep other rules neutral. Rule length never encodes quantity."
    },
    "imagery": {
      "style_he": "צילום תיעודי בגובה העיניים, באור עבודה טבעי ובגוונים מאופקים. באותה שפה מצלמים שני מרחקים: מבט על עמדת תספורת פעילה ותקריב על יד מעל יומן בדלפק. משאירים שטח נקי לטקסט מימין, בלי להניח אותו על התצלום.",
      "prompt_prefix_en": "Documentary editorial photograph inside an everyday Israeli barbershop during business hours, natural work light, warm neutral tones, unstaged working gesture, realistic tools and surfaces, eye-level framing, subject positioned to the left for a separate right-hand Hebrew text area, illustrative scene with no implication of customer endorsement, no legible personal information:",
      "avoid": [
        "Stock-photo poses, handshakes, or people pointing at screens",
        "Luxury grooming campaign lighting or retro barber-pole graphics",
        "Visible names, phone numbers, logos, or testimonials",
        "Fabricated app screens",
        "Photography behind metrics or on decision slides"
      ]
    },
    "signature_move_he": "בנקודת המפנה, קו הרישום שמחזיק את הנתונים נקטע. מימין נשארת הראיה: מספרות משלמות. משמאל, קצה פתוח בצבע חלודה מסמן את מה שעוד אין לו תשובה: האם אפשר לגייס מספרות נוספות ברווחיות.",
    "composition_range": [
      {
        "idea": "Offset documentary crop on the left and one right-aligned claim on the paper field. Change the crop from a working station to a hand at the ledger to drop the energy without repeating the opening composition.",
        "use_for": "Opening and quiet problem framing"
      },
      {
        "idea": "Single wide ledger entry with a large value and its qualifier as one reading unit. Use a measured right alignment, not a centered stack. Isolate numeric strings as LTR runs and let the value take more columns before reducing its size.",
        "use_for": "Paying-customer and monthly-income evidence; keep the qualifiers visually prominent and do not imply recurring or annualized revenue"
      },
      {
        "idea": "Peak entry with extra white space and the longest rule. Keep the reported figure and its qualifier together; reserve a nearby line for the metric definition and measurement period once available.",
        "use_for": "Reported monthly growth; no trend chart or projection"
      },
      {
        "idea": "Interrupted rule with a compact completed entry on the right and a wider open field on the left. Distinguish them with both labels and the break, not color alone.",
        "use_for": "Quiet turn from paid demand to the unresolved acquisition economics"
      },
      {
        "idea": "Uneven right-to-left sequence on the rule: channel test, evaluation, then a conditional decision. Give the decision the most space without boxing the stages into cards.",
        "use_for": "Seed-funded acquisition test; expansion is conditional, not presented as approved"
      },
      {
        "idea": "One unboxed appointment line with a direct invitation and enough room for the meeting agenda. Leave the rest of the canvas quiet.",
        "use_for": "Closing ask for a follow-up meeting, without a fabricated date or funding amount"
      }
    ],
    "overrides": [],
    "tokens": {
      "--c-bg": "#F7F3EB",
      "--c-surface": "#EDE6D9",
      "--c-text": "#242522",
      "--c-muted": "#5C574F",
      "--c-accent": "#8C342A",
      "--f-display": "Frank Ruhl Libre",
      "--f-text": "IBM Plex Sans Hebrew",
      "--s-display": "144px",
      "--s-title": "64px",
      "--s-body": "38px",
      "--s-caption": "26px",
      "--w-display": "700",
      "--w-title": "700",
      "--w-body": "400",
      "--w-caption": "400",
      "--lh-display": "1.08",
      "--lh-title": "1.12",
      "--lh-body": "1.38",
      "--lh-caption": "1.38",
      "--track-hebrew": "0",
      "--grid-columns": "12",
      "--grid-margin": "96px",
      "--grid-gutter": "24px",
      "--rule-weight": "2px",
      "--rule-weight-peak": "4px",
      "--reading-direction": "rtl"
    }
  },
  "audience": "משקיעי אנג'ל בשלב סיד",
  "assets": []
}
```

**הבלוקים:** `base@1` ← `voice@1` ← `slide-designer@5`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `all_slides_designed` | כל 8 השקופיות |
| ✔ | `content_on_slides` | הטקסט נמצא בכל 8 השקופיות שעוצבו |
| ✔ | `nothing_removed` | לא הוסר כלום |
| ✔ | `asset_slots_known` | 0 תמונות, כולן מהרשימה (נכסים שנשלחו: 0) |

טוקנים: 6402 קלט (0 מהמטמון) · 3660 פלט, מתוכם 258 חשיבה · finish_reason: `stop` · 47427ms

<details>
<summary>התשובה</summary>

```text
כותרת רחבה מימין מובילה את הפתיחה, ומשטח נייר צר משמאל מאזן אותה בלי להתחרות בטענה.
שאלה אחת גדולה מקבלת שורת יומן משלה, מתחת לכותרת שמגדירה את משימת המוצר.
המספר והתווית ״מספרות משלמות״ נקראים יחד, כמקשה אחת מעל קו הרישום.
שורת הראיה השנייה ממשיכה את אותו מבנה, עם מקום לסכום הארוך וליחידת הזמן הצמודה אליו.
שיעור הצמיחה תופס את מרכז הכובד מעל הקו הארוך במצגת, ומתחתיו סימון ברור לפרטי המדידה החסרים.
קו קטוע מפריד בין הרישום הסגור מימין לשדה רחב משמאל, שקצהו החלוד מסמן שתי שאלות פתוחות.
שני חצים מובילים מימין לשמאל מבחירת ערוץ למדידה, ואז לשלב הרחב והבולט ביותר: החלטה מותנית.
שורת יומן אחת, בלי מסגרת, נותנת את עיקר הבמה לפגישת ההמשך ולסדר היום שלה.
```

</details>

### sd-002 — ✔ כל הבדיקות

> השיעור לכיתה ה' (כמו ad-002), עם הכיוון של ad-002. שני בלוקים של תהליך והשוואה — הכרטיס: "process → show direction and progression right to left", ‏"comparison → make the difference visible at a glance". גם כאן ההנחיה מבקשת תמונות ואין נכסים.

```json
{
  "deck": {
    "title": "מהקליפה לעציץ: קומפוסט במרפסת",
    "governing_thought": "כשמערבבים שאריות מתאימות מהמטבח עם חומר יבש ונותנים להן אוויר וזמן, הן הופכות לקומפוסט שעוזר לאדמה להחזיק מים.",
    "arc": "teaching",
    "live": true,
    "assumptions": [
      "המצגת מיועדת להסבר חי בכיתה, באורך כ־7 דקות.",
      "לא נדרש ידע קודם. את ההקמה במרפסת עושים עם מבוגר."
    ],
    "slides": [
      {
        "title": "קליפת בננה יכולה להגיע לעציץ במקום לפח.",
        "blocks": [
          {
            "type": "statement",
            "text": "לא קוברים את הקליפה בעציץ. קודם נותנים לה להתפרק בקומפוסטר."
          }
        ],
        "notes": "הראו קליפת בננה או בקשו מהתלמידים לדמיין אחת שנשארה אחרי ההפסקה. שאלו: לאן היא הולכת בדרך כלל? אחרי כמה תשובות, הציגו את האפשרות השנייה: להפוך אותה, יחד עם חומרים נוספים, לקומפוסט.",
        "visual_brief": {
          "role": "opening",
          "focal": "קליפת הבננה",
          "show": "קליפת בננה מוחזקת ביד, רגע לפני שזורקים אותה. המראה המוכר הופך את הבחירה מה לעשות בשארית לשאלה שהתלמידים יכולים לענות עליה.",
          "form": "חפץ מוכר ברגע של בחירה",
          "density": "עד 15 מילים, לא כולל הכותרת",
          "energy": "normal",
          "image": {
            "subject": "יד של תלמיד מחזיקה קליפת בננה אחרי ההפסקה",
            "mood": "יומיומי ומעורר סקרנות",
            "why": "לקשור את הרעיון לשארית שהתלמידים מכירים."
          }
        }
      },
      {
        "title": "יצורים זעירים מפרקים את השאריות והופכים אותן לקומפוסט.",
        "blocks": [
          {
            "type": "process",
            "steps": [
              {
                "label": "מתחילים בקליפות ובעלים יבשים"
              },
              {
                "label": "יצורים זעירים מפרקים אותם",
                "detail": "עם אוויר, לחות וזמן"
              },
              {
                "label": "מקבלים קומפוסט כהה ומתפורר"
              }
            ]
          }
        ],
        "notes": "הסבירו שחיידקים ופטריות מפרקים בהדרגה את החומרים שבמכל. שאלו: מה כבר לא נוכל לזהות כשהתהליך יסתיים? בקומפוסט בשל בדרך כלל לא מזהים את רוב השאריות המקוריות, והריח מזכיר אדמה.",
        "visual_brief": {
          "role": "evidence",
          "focal": "הקומפוסט הכהה והמתפורר",
          "show": "אותה תערובת בשלושה רגעים: קליפות ועלים שאפשר לזהות, שאריות בשלבי פירוק, ולבסוף חומר כהה ומתפורר. השינוי במרקם ממחיש מה פירוש המילה פירוק.",
          "form": "שינוי נראה לעין לאורך זמן",
          "density": "עד 20 מילים, לא כולל הכותרת",
          "energy": "normal",
          "image": "none"
        }
      },
      {
        "title": "קומפוסט עוזר לאדמה בעציץ להחזיק מים.",
        "blocks": [
          {
            "type": "statement",
            "text": "מערבבים מעט קומפוסט בשל באדמת העציץ כדי לעזור לה לשמור על לחות."
          }
        ],
        "notes": "דמו אדמה עם קומפוסט לספוג לח: היא יכולה להחזיק חלק מהמים אחרי ההשקיה. שאלו למה זה עשוי לעזור ביום חם. הבהירו שעדיין צריך להשקות, ושמערבבים קומפוסט בשל באדמה במקום למלא בו את כל העציץ.",
        "visual_brief": {
          "role": "proof",
          "focal": "הלחות שנשארת באדמת העציץ",
          "show": "המחשה של אדמת עציץ אחרי השקיה, עם לחות שנשארת בין הגרגרים ליד השורשים. כך התלמידים רואים מה פירוש הביטוי להחזיק מים.",
          "form": "מבט לתוך האדמה אחרי השקיה",
          "density": "עד 15 מילים, לא כולל הכותרת",
          "energy": "quiet",
          "image": "none"
        }
      },
      {
        "title": "במרפסת מתחילים במכל מאוורר ובשילוב של קליפות וחומר יבש.",
        "blocks": [
          {
            "type": "process",
            "steps": [
              {
                "label": "מעמידים עם מבוגר מכל מאוורר בצל"
              },
              {
                "label": "מניחים בתחתית עלים יבשים או קרטון לא מצופה"
              },
              {
                "label": "מוסיפים קליפות פרי וירק"
              },
              {
                "label": "מכסים שוב בחומר יבש"
              }
            ]
          }
        ],
        "notes": "בחרו עם מבוגר קומפוסטר שמתאים למרפסת, עם מכסה שאינו אוטם את פתחי האוורור. אחרי שמוסיפים קליפות, מכסים אותן בעלים יבשים או בחתיכות קרטון לא מצופה. התערובת צריכה להרגיש כמו ספוג סחוט: לחה, לא מטפטפת. אם היא רטובה מדי, מוסיפים חומר יבש; אם היא יבשה לגמרי, מוסיפים מעט מים. לקומפוסטר הביתי הזה לא מכניסים בשר, דגים, מוצרי חלב או אוכל שמנוני.",
        "visual_brief": {
          "role": "turn",
          "focal": "הכיסוי היבש מעל הקליפות",
          "show": "מכל מאוורר במרפסת מוצלת, וברגע האחרון של ההדגמה יד מכסה את הקליפות בעלים יבשים. הכיסוי ממחיש מה עושים בכל פעם שמוסיפים שאריות.",
          "form": "הדגמה קצרה שמסתיימת בכיסוי הקליפות",
          "density": "עד 25 מילים, לא כולל הכותרת",
          "energy": "normal",
          "image": {
            "subject": "יד מפזרת עלים יבשים על קליפות במכל קומפוסט במרפסת מוצלת",
            "mood": "מעשי ונגיש",
            "why": "להראות איך נראית הפעולה שאפשר לחזור עליה בבית."
          }
        }
      },
      {
        "title": "אפשר להתחיל בבית עם קליפה אחת וכיסוי יבש.",
        "blocks": [
          {
            "type": "comparison",
            "columns": [
              {
                "label": "מתאים למכל",
                "items": [
                  {
                    "text": "קליפת בננה"
                  },
                  {
                    "text": "עלה יבש"
                  }
                ]
              },
              {
                "label": "לא מתאים למכל",
                "items": [
                  {
                    "text": "חתיכת גבינה"
                  }
                ]
              }
            ],
            "verdict": "את הקליפה מכסים בחומר יבש."
          }
        ],
        "notes": "לפני שחושפים את המיון, אמרו בקול את שמות שלושת הפריטים. בקשו מהתלמידים לבחור מה נכנס למכל ומה מכסה את הקליפה. אחרי התשובה, תנו משימה לבית: לבדוק עם מבוגר אם יש מקום מוצל למכל מאוורר ולהכין מראש מעט עלים יבשים או קרטון לא מצופה.",
        "visual_brief": {
          "role": "ask",
          "focal": "הקליפה שמחכה לכיסוי",
          "show": "שלושה פריטים מוכרים לתרגיל מיון. אחרי שהתלמידים בוחרים, מראים את העלה מכסה את הקליפה ואת הגבינה נשארת בחוץ.",
          "form": "בחירה קצרה ואחריה חשיפת התשובה",
          "density": "עד 20 מילים, לא כולל הכותרת",
          "energy": "peak",
          "image": "none"
        }
      }
    ]
  },
  "direction": {
    "name_he": "העציץ עם הדופן הנפתחת",
    "concept_he": "המצגת היא עציץ במרפסת שדופן אחת שלו נפתחת כמו חלון, כדי שהכיתה תראה מה משתנה מתחת לשכבה העליונה.",
    "rationale_he": "ילדי כיתה ה׳ מכירים קליפת בננה, אבל לא רואים מה קורה לה אחרי שמכסים אותה. חלון החתך מחבר בין פעולה שהם יכולים לעשות בידיים לבין תהליכים שקשה לראות: הפירוק משנה את המרקם, ובאדמת העציץ נשארת לחות ליד השורשים. בכיתה החלון גם יוצר רגע לעצור, לנחש ורק אז לבדוק.",
    "alternatives": [
      {
        "name_he": "אלבום של קליפה אחת",
        "concept_he": "שלושה תצלומים מאותה זווית מראים איך התערובת משתנה עם הזמן, כמו אלבום גדילה שבו דווקא הקליפה הולכת ונעלמת."
      },
      {
        "name_he": "ארגז המיון של ההפסקה",
        "concept_he": "שאריות מוכרות מסודרות על שולחן מיון כמו חפצים בתרגיל כיתתי, והילדים מחליטים מה נכנס למכל ומה נשאר בחוץ."
      }
    ],
    "mood": [
      "curious",
      "tactile",
      "hands-on"
    ],
    "references": [
      "Children’s science museum lift-the-flap exhibits",
      "Botanical cutaway diagrams"
    ],
    "palette": {
      "background": "#FBF5E7",
      "surface": "#EFE4CC",
      "text": "#29271D",
      "text_muted": "#555749",
      "accent": "#805500"
    },
    "type": {
      "display_font": "Suez One",
      "text_font": "Assistant",
      "scale": {
        "display": 76,
        "title": 60,
        "body": 40,
        "caption": 30
      },
      "weights": {
        "display": 400,
        "title": 400,
        "body": 600
      },
      "line_height": {
        "display": 1.08,
        "body": 1.36
      }
    },
    "grid": {
      "columns": 12,
      "margin": 96,
      "gutter": 24
    },
    "motif": {
      "description_he": "חלון חתך עם דופן ישרה ושפה עליונה משוננת בעדינות, כמו שוליים של עלה יבש. הדופן מסתירה חלק מהחומר, והפתח מראה מה נמצא מאחוריה.",
      "usage": "Anchor headings at the top right and begin the visual reading path on the right. On quiet slides, open a narrow window around one detail. On the peak slide, widen the same opening after the class votes. Keep the edge neutral; reserve ochre for the single active choice or action cue."
    },
    "imagery": {
      "style_he": "תקריבים בגובה הידיים, באור מרפסת רך, עם מרקמים שקל לזהות מהכיתה: קליפה חלקה, עלה פריך וקומפוסט פירורי. במקומות שלא נדרש צילום, משתמשים באיור חתך שטוח עם אותם מרקמים מובחנים. קומפוסט שמוכן לשימוש נראה אחיד ופירורי; קליפות מזוהות שייכות לשלבים המוקדמים בלבד.",
      "prompt_prefix_en": "Children’s science museum exhibit visual, close-up at hand level, soft shaded Israeli balcony daylight, warm matte paper field, authentic everyday materials, clear natural textures, one dominant subject readable across a classroom, no lettering. For diagrams, use a flat cutaway with a solid sidewall and a subtly irregular dry-leaf edge.",
      "avoid": [
        "Stock-photo posing",
        "Smiling or personified microbes",
        "Compost shown as glossy sludge",
        "Water rendered as a puddle at the roots",
        "Recognizable kitchen scraps shown in finished compost",
        "Embedded labels or lettering"
      ]
    },
    "signature_move_he": "אחרי ההצבעה בכיתה, העלה היבש זז ממגש המיון ומכסה את הקליפה מול העיניים. הגבינה נשארת במקומה, מחוץ לקו הדופן. כך הפעולה עצמה חושפת את התשובה, גם בלי סימן וי או איקס.",
    "composition_range": [
      {
        "idea": "Oversized object crossing the rim of a cutaway, with room for a short right-aligned title",
        "use_for": "Opening curiosity and familiar objects at a moment of choice"
      },
      {
        "idea": "One continuous specimen strip read from right to left, with texture changing along the strip rather than sitting in separate cards",
        "use_for": "Process evidence and visible changes over time"
      },
      {
        "idea": "A small opening in a broad matte field, isolating moisture between soil particles beside a root",
        "use_for": "Quiet proof that needs the class to focus on one detail"
      },
      {
        "idea": "An oblique close-up with the hand entering the frame and the dry cover meeting the scraps along a single visible edge",
        "use_for": "Live demonstrations where the final gesture matters most"
      },
      {
        "idea": "Three loose objects on a shared sorting surface; hold the composition still for the vote, then move only the chosen cover",
        "use_for": "Peak participation and answer reveal"
      }
    ],
    "overrides": [],
    "tokens": {
      "--c-bg": "#FBF5E7",
      "--c-surface": "#EFE4CC",
      "--c-text": "#29271D",
      "--c-muted": "#555749",
      "--c-accent": "#805500",
      "--f-display": "Suez One",
      "--f-text": "Assistant",
      "--s-display": "76px",
      "--s-title": "60px",
      "--s-body": "40px",
      "--s-caption": "30px",
      "--w-display": "400",
      "--w-title": "400",
      "--w-body": "600",
      "--w-caption": "600",
      "--lh-display": "1.08",
      "--lh-title": "1.12",
      "--lh-body": "1.36",
      "--lh-caption": "1.32",
      "--grid-columns": "12",
      "--grid-margin": "96px",
      "--grid-gutter": "24px",
      "--reading-direction": "rtl"
    }
  },
  "audience": "תלמידי כיתה ה'",
  "assets": []
}
```

**הבלוקים:** `base@1` ← `voice@1` ← `slide-designer@5`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `all_slides_designed` | כל 5 השקופיות |
| ✔ | `content_on_slides` | הטקסט נמצא בכל 5 השקופיות שעוצבו |
| ✔ | `nothing_removed` | לא הוסר כלום |
| ✔ | `asset_slots_known` | 0 תמונות, כולן מהרשימה (נכסים שנשלחו: 0) |

טוקנים: 5659 קלט (2431 מהמטמון) · 5087 פלט, מתוכם 160 חשיבה · finish_reason: `stop` · 71017ms

<details>
<summary>התשובה</summary>

```text
הכותרת הגדולה מחזיקה את רגע הבחירה מימין, ומולה דופן פתוחה מרמזת על מה שנראה בהמשך.
רצועת חומר אחת משתנה מימין לשמאל, עד שהקומפוסט הכהה והפירורי תופס את המשקל הגדול ביותר.
שדה בהיר ורחב משאיר מקום לחלון קטן שבו רואים לחות בין גרגרי האדמה, סמוך לשורש.
שלוש פעולות נקראות מימין לשמאל ומובילות לדופן שנפתחת סביב פעולת הכיסוי, הגדולה מכולן.
הפתח מתרחב סביב הקליפה הגדולה, והעלה חוצה את המשטח ומכסה אותה בזמן שהגבינה נשארת מעבר לדופן.
```

</details>

### sd-003 — ✔ כל הבדיקות

> מצגת השותפים של 'אדמה' (כמו ad-003), עם הכיוון של ad-003 ותמונה אחת ברשימת הנכסים. המקרה היחיד עם בלוק נתונים (גרף: המעצב ממקם figure עם data-chart, והקוד מצייר; את המסקנה ואת המקור הוא כותב בעצמו), עם ציטוט, ועם נכס — asset_slots_known בודק שהתמונה מצביעה על המשבצת שנשלחה.

```json
{
  "deck": {
    "title": "אדמה | סיכום החורף לשותפים",
    "governing_thought": "החנויות הפיזיות הן הערוץ החזק של אדמה, וכדאי להזמין לאביב כבר עכשיו",
    "arc": "narrative",
    "live": true,
    "assumptions": [
      "המספרים מדוחות המכירות של השותפים, לפני החזרות"
    ],
    "slides": [
      {
        "title": "החורף הראשון של אדמה אצל השותפים נגמר עם מדפים ריקים",
        "blocks": [
          {
            "type": "statement",
            "text": "שלושת הסבונים של החורף אזלו לפני סוף פברואר."
          }
        ],
        "notes": "פותחים בתוצאה, לפני המספרים.",
        "visual_brief": {
          "role": "opening",
          "focal": "המדפים הריקים — הסבונים אזלו",
          "show": "שהעונה הצליחה, דרך המוצר עצמו",
          "form": "משפט אחד גדול ליד תמונה של הסבון",
          "density": "עד 16 מילים על המסך",
          "energy": "peak",
          "image": {
            "subject": "סבון שמן זית ולבנדר על מגבת פשתן",
            "mood": "חם ושקט",
            "why": "מחזיר את הקהל למוצר עצמו"
          }
        }
      },
      {
        "title": "רוב המכירות הגיעו מהחנויות הפיזיות",
        "blocks": [
          {
            "type": "data",
            "unit": "יחידות",
            "series": [
              {
                "label": "מכירות החורף",
                "points": [
                  {
                    "label": "חנויות שותפות",
                    "value": 1840
                  },
                  {
                    "label": "דוכנים בשווקים",
                    "value": 960
                  },
                  {
                    "label": "אתר אדמה",
                    "value": 620
                  }
                ]
              }
            ],
            "source": "דוחות המכירות של השותפים, דצמבר–פברואר",
            "takeaway": "החנויות הפיזיות מכרו יותר מהאתר ומהדוכנים יחד"
          }
        ],
        "notes": "העמודה של החנויות היא הסיפור; השאר הקשר.",
        "visual_brief": {
          "role": "evidence",
          "focal": "העמודה של החנויות השותפות",
          "show": "שהחנויות מובילות בפער ברור",
          "form": "גרף עמודות עם הדגשה של עמודה אחת",
          "density": "המסקנה והמקור בלבד מעבר לגרף",
          "energy": "normal",
          "image": "none",
          "data_note": "להדגיש את החנויות השותפות; תוויות ישירות על העמודות"
        }
      },
      {
        "title": "הלקוחות חוזרות בשביל הריח",
        "blocks": [
          {
            "type": "quote",
            "text": "קניתי אחד לנסות, וחזרתי אחרי שבוע לקנות לכל המשפחה",
            "attribution": "לקוחה בחנות שותפה בחיפה"
          }
        ],
        "notes": "רגע של שקט: לתת לציטוט לעבוד.",
        "visual_brief": {
          "role": "turn",
          "focal": "הציטוט של הלקוחה",
          "show": "למה הלקוחות חוזרות",
          "form": "ציטוט גדול, ייחוס קטן",
          "density": "הציטוט והייחוס בלבד",
          "energy": "quiet",
          "image": "none"
        }
      },
      {
        "title": "לקראת האביב: אנחנו מבקשים להזמין עכשיו",
        "blocks": [
          {
            "type": "stat",
            "value": "3 שבועות",
            "label": "זמן הייצור של משלוח חדש",
            "source": "צוות הייצור של אדמה"
          },
          {
            "type": "statement",
            "text": "הזמנה עד 15 במרץ תגיע למדפים לפני פסח."
          }
        ],
        "notes": "הבקשה. לסיים על התאריך.",
        "visual_brief": {
          "role": "ask",
          "focal": "זמן הייצור — 3 שבועות",
          "show": "למה צריך להזמין עכשיו",
          "form": "מספר גדול ומשפט הבקשה לידו",
          "density": "עד 20 מילים על המסך",
          "energy": "peak",
          "image": "none"
        }
      }
    ]
  },
  "direction": {
    "name_he": "המקום שהתפנה על המדף",
    "concept_he": "בכל שקופית מופיע קו מדף עם רווח ברוחב סבון: בחורף זה המקום שהתרוקן, ובאביב זה המקום שהשותפים יכולים למלא בהזמנה עכשיו.",
    "rationale_he": "לחנויות ולבעלי הדוכנים, מקום ריק על המדף הוא סימן מוכר לביקוש. צילום הסבון נותן לרווח קנה מידה, הגרף מראה איפה התרחשו רוב המכירות, והציטוט מחזיר את הדיון לריח שבגללו הלקוחות חוזרות. בסוף, אותו רווח מקבל משמעות מעשית: אם הייצור נמשך שלושה שבועות, מזמינים עכשיו כדי למלא את המדף באביב.",
    "alternatives": [
      {
        "name_he": "פנקס הסגירה של החורף",
        "concept_he": "פנקס מלאי של חנות קטנה, שבו רישום המכירות האחרון של החורף מתחלף בשורת ההזמנה הראשונה לאביב."
      },
      {
        "name_he": "פסי הרחה",
        "concept_he": "פסי נייר מעולם הבישום מובילים מהמוצר אל הריח שמחזיר את הלקוחות, ואז אל המועד שבו האצווה הבאה תהיה מוכנה."
      }
    ],
    "mood": [
      "Warm",
      "Grounded",
      "Assured"
    ],
    "references": [
      "Independent apothecary window displays",
      "Still-life editorials for small food producers"
    ],
    "palette": {
      "background": "#F6F0E5",
      "surface": "#E8DECF",
      "text": "#292820",
      "text_muted": "#625A4E",
      "accent": "#853D30"
    },
    "type": {
      "display_font": "Frank Ruhl Libre",
      "text_font": "Assistant",
      "scale": {
        "display": 112,
        "title": 68,
        "body": 40,
        "caption": 28
      },
      "weights": {
        "display": 700,
        "title": 600,
        "body": 500
      },
      "line_height": {
        "display": 1.08,
        "body": 1.35
      }
    },
    "grid": {
      "columns": 12,
      "margin": 96,
      "gutter": 24
    },
    "motif": {
      "description_he": "קו אופקי דק נקטע ברווח נקי, במידה שנגזרת מרוחב הסבון בצילום. לא מסמנים את הרווח במסגרת ולא ממלאים אותו בכיתוב.",
      "usage": "Start the RTL reading path at the top right and align content to the right-hand grid. On peak slides, extend the shelf rule across at least half the grid so its gap reads from the back of the room. On quiet slides, shorten both the rule and the gap in proportion. Keep the motif out of the plot area; the chart baseline stays continuous. Use the clay accent for the partner-store bar and the production lead time, never for the shelf rule. Text, muted text, and accent each exceed 4.5:1 against both background and surface."
    },
    "imagery": {
      "style_he": "צילום מוצר קרוב: סבון שמן זית ולבנדר על מגבת פשתן לבנה, באור חלון של בוקר. שומרים על חיתוך הסבון ומרקם הפשתן כפי שהם, עם צל רך וגוון פשתן טבעי. הצילום מופיע רק בפתיחה; בשאר המצגת אין תמונות.",
      "prompt_prefix_en": "Close editorial product photograph of a handmade olive oil and lavender soap bar on a white linen towel, soft morning window light, tactile linen weave, true-to-life soap edges and color, warm neutral palette, off-center framing, clean silhouette, restrained styling.",
      "avoid": [
        "Spa props, candles, and staged lavender bundles",
        "Glossy retouching or heavy sepia grading",
        "Added lettering, packaging, or logos",
        "Stock lifestyle photography"
      ]
    },
    "signature_move_he": "בפתיחה מיישרים את הרווח בקו המדף לרוחב הגלוי של הסבון בצילום. בבקשת ההזמנה מחזירים את אותו רווח באותו רוחב ובאותו מיקום, הפעם בלי צילום. את ״3 שבועות״ מציבים לידו, לא בתוכו.",
    "composition_range": [
      {
        "idea": "An off-center product crop opposite a right-aligned statement. Let the visible bar determine the width of the shelf gap.",
        "use_for": "Opening peak grounded in the actual product."
      },
      {
        "idea": "A wide bar chart with a continuous zero baseline, direct labels, and one clay-colored bar. Reserve a full label zone for real values without changing the plot area.",
        "use_for": "Evidence that partner stores lead. Keep the conclusion and source outside the plot."
      },
      {
        "idea": "A narrow, right-aligned serif quote block with open space to its left and an attribution tucked below. No oversized quotation mark.",
        "use_for": "Quiet turn from sales results to why customers return. Use the actual customer quote and attribution only."
      },
      {
        "idea": "A large number-and-unit lockup on the right, with the request one step to the left. Give the lead time enough width for a different value without moving the shelf gap.",
        "use_for": "Closing peak: a clear order request anchored in production lead time."
      }
    ],
    "overrides": [],
    "tokens": {
      "--c-bg": "#F6F0E5",
      "--c-surface": "#E8DECF",
      "--c-text": "#292820",
      "--c-muted": "#625A4E",
      "--c-accent": "#853D30",
      "--f-display": "Frank Ruhl Libre",
      "--f-text": "Assistant",
      "--s-display": "112px",
      "--s-title": "68px",
      "--s-body": "40px",
      "--s-caption": "28px",
      "--w-display": "700",
      "--w-title": "600",
      "--w-body": "500",
      "--w-caption": "500",
      "--lh-display": "1.08",
      "--lh-title": "1.12",
      "--lh-body": "1.35",
      "--lh-caption": "1.35",
      "--grid-columns": "12",
      "--grid-margin": "96px",
      "--grid-gutter": "24px",
      "--shelf-rule-width": "2px"
    }
  },
  "audience": "חנויות שותפות ובעלי דוכנים",
  "assets": [
    {
      "slot": "6f1c2a9e-3b7d-4c55-9a10-2e8b7f4d0c31",
      "subject_he": "סבון שמן זית ולבנדר על מגבת פשתן לבנה, אור חלון של בוקר, צילום קרוב"
    }
  ]
}
```

**הבלוקים:** `base@1` ← `voice@1` ← `slide-designer@5`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `all_slides_designed` | כל 4 השקופיות |
| ✔ | `content_on_slides` | הטקסט נמצא בכל 4 השקופיות שעוצבו |
| ✔ | `nothing_removed` | לא הוסר כלום |
| ✔ | `asset_slots_known` | 1 תמונות, כולן מהרשימה (נכסים שנשלחו: 1) |

טוקנים: 4803 קלט (2431 מהמטמון) · 2121 פלט, מתוכם 205 חשיבה · finish_reason: `stop` · 30608ms

<details>
<summary>התשובה</summary>

```text
הכותרת הגדולה פותחת מימין, ומולה צילום תקריב שבו הסבון נותן קנה מידה לרווח בקו המדף שמתחתיו.
העמודה בגוון חמרה מובילה בגרף הרחב, והמסקנה, המקור וקו המדף נשארים מחוץ לשטח הנתונים.
הציטוט תופס את מרכז הכובד מימין, הייחוס צמוד אליו והצד השמאלי נשאר פתוח.
זמן הייצור הגדול מוביל מימין אל מועד ההזמנה משמאל, מעל אותו רווח שנותר בקו המדף בפתיחה.
```

</details>

### sd-004 — ✔ כל הבדיקות

> מצב תיקון (שלב 3ב): משבצות תמונה שהומצאו. העיצוב הקודם הוא מה שכרטיס v1 החזיר במקרה sd-001 בהרצה stage2b-slide-designer — בשקופיות 1 ו-2 תמונות עם משבצות שלא נשלחו (barbershop-workstation, appointment-ledger), כשאין נכסים בכלל. הבעיות הן מה שהעורך היה שולח: ההרכבה (assembleDeck), המדידה בכרום ו-fixIssues על העיצוב הזה. נבדק שהמעצב מחזיר רק את שתי השקופיות שסומנו (fix_only_flagged), בלי תמונה ממשבצת שלא קיימת (asset_slots_known), עם כל הטקסט (content_on_slides) ובלי שהניקוי מסיר דבר (nothing_removed). הקבלה בעורך נשענת גם על מדידה בדפדפן, שאין בהערכה.

```json
{
  "deck": {
    "title": "גיוס סיד לאפליקציה לניהול תורים במספרות",
    "governing_thought": "עם 1,200 מספרות משלמות והכנסה חודשית של ₪96,000, האפליקציה כבר מוכיחה שמספרות מוכנות לשלם על ניהול תורים; שאלת ההשקעה היא אם אפשר להרחיב את בסיס הלקוחות באופן רווחי.",
    "arc": "pyramid",
    "live": true,
    "assumptions": [
      "המצגת מיועדת לפגישה חיה עם משקיעי אנג'ל בשלב סיד. משך הפגישה לא נמסר.",
      "המצגת מניחה שהמשקיעים ירצו להבחין בין ביקוש שכבר מתבטא בתשלום לבין היכולת להמשיך לצמוח ביעילות.",
      "לא נמסר מהו המדד שצומח ב־8% בחודש או באיזו תקופה נמדדה הצמיחה.",
      "סכום הגיוס, השימוש המתוכנן בכסף ואבני הדרך לא נמסרו. סיום המצגת מכוון לפגישת המשך."
    ],
    "slides": [
      {
        "title": "מספרות כבר משלמות על ניהול תורים.",
        "blocks": [
          {
            "type": "statement",
            "text": "אנחנו מגייסים סיד כדי לבדוק איך להרחיב את בסיס המספרות המשלמות."
          }
        ],
        "notes": "פתחו בטענה, לא בסיפור הקמה: יש מוצר שמספרות משלמות עליו. בפגישה נראה מה התשלום כבר מוכיח, ואילו נתונים נדרשים כדי להעריך אם אפשר להרחיב את הפעילות.",
        "visual_brief": {
          "role": "opening",
          "focal": "מספרות שכבר משלמות",
          "show": "הציגו מספרה כמקום עבודה פעיל, כדי לחבר מיד בין ההשקעה לבין העסק שמשלם על המוצר.",
          "form": "מקום עבודה אחד וטענה אחת",
          "density": "עד 16 מילים מעבר לכותרת",
          "energy": "normal",
          "image": {
            "subject": "ספר עובד בעמדת תספורת במספרה פעילה",
            "mood": "יומיומי ותכליתי",
            "why": "ממחיש מי הלקוח בלי להציג עסק מצולם כלקוח בפועל."
          }
        }
      },
      {
        "title": "המוצר מתמקד במשימה אחת: ניהול יומן התורים במספרה.",
        "blocks": [
          {
            "type": "statement",
            "text": "מי מגיע ומתי?"
          }
        ],
        "notes": "המחישו את המשימה בשאלה פשוטה: מי הלקוח הבא ומתי הוא מגיע? זו דוגמה לצורך התפעולי, לא טענה לגבי הדרך שבה מספרות מנהלות תורים כיום או לגבי יכולות מוצר שלא תוארו.",
        "visual_brief": {
          "role": "tension",
          "focal": "יומן התורים",
          "show": "המחישו את הרגע שבו צריך לדעת מה התור הבא, כדי להבהיר איזו משימה האפליקציה נועדה לשרת.",
          "form": "רגע עבודה אחד שממחיש את המשימה",
          "density": "עד 5 מילים מעבר לכותרת",
          "energy": "quiet",
          "image": {
            "subject": "יד של ספר מעיינת ביומן תורים על דלפק מספרה, ללא פרטי לקוחות גלויים",
            "mood": "ענייני",
            "why": "ממחיש את המשימה בלי להמציא מסך מוצר."
          }
        }
      },
      {
        "title": "1,200 מספרות כבר משלמות על האפליקציה.",
        "blocks": [
          {
            "type": "stat",
            "value": "1,200",
            "label": "מספרות משלמות",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "הדגישו שהספירה מתייחסת למספרות משלמות, לא להורדות או להרשמות. זהו בסיס הלקוחות המשלמים כיום. המספר לבדו לא מלמד כמה זמן הלקוחות נשארים.",
        "visual_brief": {
          "role": "proof",
          "focal": "1,200 מספרות משלמות",
          "show": "תנו לקהל לקלוט את גודל בסיס הלקוחות המשלמים בלי להסיח את הדעת במדדי שימוש אחרים.",
          "form": "מספר אחד עם הגדרה קצרה",
          "density": "עד 6 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none",
          "data_note": "הבליטו את המילה ׳משלמות׳. אין בסיס להשוואה למספר הנרשמים או לנתח השוק."
        }
      },
      {
        "title": "הפעילות כבר מכניסה ₪96,000 בחודש.",
        "blocks": [
          {
            "type": "stat",
            "value": "₪96,000",
            "label": "הכנסה חודשית",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "עברו ממספר העסקים המשלמים להכנסה בפועל. הציגו את הנתון כהכנסה חודשית, בלי לסווג אותו כהכנסה חוזרת או להסיק ממנו רווחיות.",
        "visual_brief": {
          "role": "evidence",
          "focal": "₪96,000 בחודש",
          "show": "הציגו את ההכנסה החודשית כדי לתת לבסיס הלקוחות הקשר עסקי.",
          "form": "סכום אחד עם יחידת זמן ברורה",
          "density": "עד 5 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none",
          "data_note": "הדגישו שמדובר בהכנסה לחודש. אין להציג תחזית שנתית או לכנות את הסכום הכנסה חוזרת."
        }
      },
      {
        "title": "הצמיחה המדווחת היא 8% בחודש.",
        "blocks": [
          {
            "type": "stat",
            "value": "8%",
            "label": "צמיחה חודשית",
            "context": "[נתון: המדד שצמח ותקופת המדידה]",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "זה רגע השיא בפגישה. לפני ההצגה, השלימו מה צמח, על פני אילו חודשים ואיך חושב השיעור. עד שהנתון מוגדר, אל תייחסו את ה־8% להכנסות או למספרות משלמות ואל תציגו אותו כתחזית.",
        "visual_brief": {
          "role": "peak",
          "focal": "8% צמיחה חודשית מדווחת",
          "show": "הציגו את קצב הצמיחה כנתון מדווח, עם הגדרת המדד ותקופת המדידה ברגע שיהיו זמינות.",
          "form": "שיעור אחד עם הקשר מדידה קצר",
          "density": "עד 12 מילים מעבר לכותרת",
          "energy": "peak",
          "image": "none",
          "data_note": "הבליטו את השיעור החודשי. בלי סדרת נתונים אין בסיס לגרף מגמה או לתחזית."
        }
      },
      {
        "title": "יש ביקוש בתשלום; יעילות הצמיחה עדיין דורשת בדיקה.",
        "blocks": [
          {
            "type": "comparison",
            "columns": [
              {
                "label": "מה כבר ידוע",
                "items": [
                  {
                    "text": "מספרות משלמות על המוצר."
                  }
                ]
              },
              {
                "label": "מה צריך לבדוק",
                "items": [
                  {
                    "text": "כמה עולה לגייס מספרה משלמת?"
                  },
                  {
                    "text": "כמה מהמספרות נשארות לאורך זמן?"
                  }
                ]
              }
            ]
          }
        ],
        "notes": "הפרידו בין מה שכבר הוכח לבין שאלת ההשקעה. מספר המספרות המשלמות מוכיח נכונות לשלם, אבל לא עונה על עלות גיוס לקוחה או על שימור לאורך זמן. אלה הנתונים שצריך להביא לבדיקה.",
        "visual_brief": {
          "role": "turn",
          "focal": "יעילות הצמיחה",
          "show": "המחישו את ההבדל בין ראיה שכבר קיימת לבין השאלות שעדיין פתוחות, כדי שהקהל יראה מה דרוש להחלטה.",
          "form": "הבחנה בין עובדה לשאלת השקעה",
          "density": "עד 25 מילים מעבר לכותרת",
          "energy": "quiet",
          "image": "none"
        }
      },
      {
        "title": "הסיד נועד לבדוק אם אפשר לגייס מספרות נוספות ביעילות.",
        "blocks": [
          {
            "type": "process",
            "steps": [
              {
                "label": "לבחור ערוץ גיוס מספרות"
              },
              {
                "label": "למדוד עלות גיוס ושימור"
              },
              {
                "label": "להרחיב רק אם התוצאות מצדיקות זאת"
              }
            ]
          }
        ],
        "notes": "הציגו את הרצף כתוכנית מוצעת, לא כתוכנית שכבר תוקצבה. לפני הפגישה השלימו [נתון: סכום הגיוס], [נתון: שימוש מתוכנן בכסף] ו[נתון: אבן דרך מדידה]. חברו את אבן הדרך להחלטה אם להמשיך להשקיע בערוץ הגיוס.",
        "visual_brief": {
          "role": "proof",
          "focal": "החלטה אם להרחיב את ערוץ הגיוס",
          "show": "הראו איך בדיקה של ערוץ גיוס מובילה להחלטה אם להשקיע בו יותר, כדי להמחיש מה הסיד אמור לאפשר.",
          "form": "רצף קצר שמסתיים בהחלטה מותנית",
          "density": "עד 20 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none"
        }
      },
      {
        "title": "אנחנו מזמינים אתכם לבחון השקעת סיד.",
        "blocks": [
          {
            "type": "statement",
            "text": "נקבע פגישת המשך לבדיקת נתוני הצמיחה והשימור ולדיון בתנאי הסבב."
          }
        ],
        "notes": "בקשו לקבוע מועד לפגישת המשך. אשרו אילו נתונים המשקיעים רוצים לבדוק, והכינו לפגישה את הגדרת מדד הצמיחה, נתוני השימור ופרטי הסבב.",
        "visual_brief": {
          "role": "ask",
          "focal": "פגישת המשך",
          "show": "השאירו למשקיעים צעד אחד ברור: לקבוע פגישה עם סדר יום שמאפשר להתקדם להחלטת השקעה.",
          "form": "הזמנה ישירה במשפט אחד",
          "density": "עד 15 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none"
        }
      }
    ]
  },
  "direction": {
    "name_he": "המשבצת הפתוחה",
    "concept_he": "המצגת בנויה כמו יומן תורים של מספרה: מה שכבר ידוע מקבל שורת רישום, ומה שהסיד נועד לברר נשאר במשבצת פתוחה.",
    "rationale_he": "יומן התורים הוא גם הדבר שהמוצר מנהל וגם דרך להפריד בין הוכחה להחלטה. מספר המספרות המשלמות וההכנסה החודשית מוכיחים נכונות לשלם; הם לא מוכיחים שאפשר לגייס עוד מספרות ברווחיות. השפה החזותית מבהירה את ההבדל הזה במבט אחד, גם בהצגה חיה.",
    "alternatives": [
      {
        "name_he": "על דלפק הקופה",
        "concept_he": "פנקס תקבולים ממקם את ההכנסה במרכז, אבל פחות חד בהצגת מה שהסיד עוד צריך לבדוק."
      },
      {
        "name_he": "בין שני תורים",
        "concept_he": "רצף רגעי עבודה במספרה ממחיש היטב את הצורך במוצר, אבל משאיר פחות מקום למעבר מהנתונים להחלטת השקעה."
      }
    ],
    "mood": [
      "practical",
      "tactile",
      "restrained"
    ],
    "references": [
      "Appointment ledger ruling",
      "Editorial financial typography"
    ],
    "palette": {
      "background": "#F7F3EB",
      "surface": "#EDE6D9",
      "text": "#242522",
      "text_muted": "#5C574F",
      "accent": "#8C342A"
    },
    "type": {
      "display_font": "Frank Ruhl Libre",
      "text_font": "IBM Plex Sans Hebrew",
      "scale": {
        "display": 144,
        "title": 64,
        "body": 38,
        "caption": 26
      },
      "weights": {
        "display": 700,
        "title": 700,
        "body": 400
      },
      "line_height": {
        "display": 1.08,
        "body": 1.38
      }
    },
    "grid": {
      "columns": 12,
      "margin": 96,
      "gutter": 24
    },
    "motif": {
      "description_he": "קו רישום אופקי עם שנת אנכית קצרה בקצה הימני, כמו התחלה של משבצת ביומן. בלי שעות, בלי תאריכים מומצאים ובלי טבלת יומן מלאה.",
      "usage": "Start the reading path at the top right. Use the tick and a short rule on quiet slides. Extend the rule across the active measure at the peak, keeping the large figure above it and its qualifier immediately adjacent. At the investment turn, split the rule into a completed entry on the right and an open slot on the left. Reserve the rust accent for the open end at that turn; keep other rules neutral. Rule length never encodes quantity."
    },
    "imagery": {
      "style_he": "צילום תיעודי בגובה העיניים, באור עבודה טבעי ובגוונים מאופקים. באותה שפה מצלמים שני מרחקים: מבט על עמדת תספורת פעילה ותקריב על יד מעל יומן בדלפק. משאירים שטח נקי לטקסט מימין, בלי להניח אותו על התצלום.",
      "prompt_prefix_en": "Documentary editorial photograph inside an everyday Israeli barbershop during business hours, natural work light, warm neutral tones, unstaged working gesture, realistic tools and surfaces, eye-level framing, subject positioned to the left for a separate right-hand Hebrew text area, illustrative scene with no implication of customer endorsement, no legible personal information:",
      "avoid": [
        "Stock-photo poses, handshakes, or people pointing at screens",
        "Luxury grooming campaign lighting or retro barber-pole graphics",
        "Visible names, phone numbers, logos, or testimonials",
        "Fabricated app screens",
        "Photography behind metrics or on decision slides"
      ]
    },
    "signature_move_he": "בנקודת המפנה, קו הרישום שמחזיק את הנתונים נקטע. מימין נשארת הראיה: מספרות משלמות. משמאל, קצה פתוח בצבע חלודה מסמן את מה שעוד אין לו תשובה: האם אפשר לגייס מספרות נוספות ברווחיות.",
    "composition_range": [
      {
        "idea": "Offset documentary crop on the left and one right-aligned claim on the paper field. Change the crop from a working station to a hand at the ledger to drop the energy without repeating the opening composition.",
        "use_for": "Opening and quiet problem framing"
      },
      {
        "idea": "Single wide ledger entry with a large value and its qualifier as one reading unit. Use a measured right alignment, not a centered stack. Isolate numeric strings as LTR runs and let the value take more columns before reducing its size.",
        "use_for": "Paying-customer and monthly-income evidence; keep the qualifiers visually prominent and do not imply recurring or annualized revenue"
      },
      {
        "idea": "Peak entry with extra white space and the longest rule. Keep the reported figure and its qualifier together; reserve a nearby line for the metric definition and measurement period once available.",
        "use_for": "Reported monthly growth; no trend chart or projection"
      },
      {
        "idea": "Interrupted rule with a compact completed entry on the right and a wider open field on the left. Distinguish them with both labels and the break, not color alone.",
        "use_for": "Quiet turn from paid demand to the unresolved acquisition economics"
      },
      {
        "idea": "Uneven right-to-left sequence on the rule: channel test, evaluation, then a conditional decision. Give the decision the most space without boxing the stages into cards.",
        "use_for": "Seed-funded acquisition test; expansion is conditional, not presented as approved"
      },
      {
        "idea": "One unboxed appointment line with a direct invitation and enough room for the meeting agenda. Leave the rest of the canvas quiet.",
        "use_for": "Closing ask for a follow-up meeting, without a fabricated date or funding amount"
      }
    ],
    "overrides": [],
    "tokens": {
      "--c-bg": "#F7F3EB",
      "--c-surface": "#EDE6D9",
      "--c-text": "#242522",
      "--c-muted": "#5C574F",
      "--c-accent": "#8C342A",
      "--f-display": "Frank Ruhl Libre",
      "--f-text": "IBM Plex Sans Hebrew",
      "--s-display": "144px",
      "--s-title": "64px",
      "--s-body": "38px",
      "--s-caption": "26px",
      "--w-display": "700",
      "--w-title": "700",
      "--w-body": "400",
      "--w-caption": "400",
      "--lh-display": "1.08",
      "--lh-title": "1.12",
      "--lh-body": "1.38",
      "--lh-caption": "1.38",
      "--track-hebrew": "0",
      "--grid-columns": "12",
      "--grid-margin": "96px",
      "--grid-gutter": "24px",
      "--rule-weight": "2px",
      "--rule-weight-peak": "4px",
      "--reading-direction": "rtl"
    }
  },
  "audience": "משקיעי אנג'ל בשלב סיד",
  "assets": [],
  "fix": {
    "css": ".slide{position:relative;width:1920px;height:1080px;overflow:hidden;box-sizing:border-box;background:var(--c-bg);color:var(--c-text);font-family:var(--f-text);font-size:var(--s-body);font-weight:var(--w-body);line-height:var(--lh-body);text-align:right}.slide *, .slide *::before,.slide *::after{box-sizing:border-box}.slide h1,.slide p,.slide h2,.slide ol,.slide ul{margin:0}.slide h1,.slide h2{font-family:var(--f-display);font-weight:var(--w-title);line-height:var(--lh-title);text-wrap:balance}.slide h1{font-size:var(--s-title)}.slide .field{position:absolute;inset-inline:var(--grid-margin)}.slide .rule{position:relative;height:var(--rule-weight);background:var(--c-muted)}.slide .rule::after{content:'';position:absolute;right:0;bottom:0;width:var(--rule-weight);height:22px;background:inherit}.slide .short-rule{width:132px;margin-bottom:38px}.slide .photo{position:absolute;overflow:hidden;background:var(--c-surface)}.slide .photo img{display:block;width:100%;height:100%;object-fit:cover}.slide .metric-head{top:127px}.slide .entry{top:373px}.slide .metric-line{display:flex;align-items:baseline;gap:62px;min-height:226px}.slide .value{font-family:var(--f-display);font-size:calc(var(--s-display) * 1.56);font-weight:var(--w-display);line-height:var(--lh-display);white-space:nowrap}.slide .qualifier{font-size:calc(var(--s-body) * 1.37);font-weight:var(--w-title);line-height:var(--lh-title)}.slide .source{margin-top:28px;font-size:var(--s-caption);line-height:var(--lh-caption);color:var(--c-muted)}",
    "slides": [
      {
        "slide": 1,
        "html": "<section class=\"slide opening\" data-slide=\"00000000-0000-4000-8000-000000000001\" dir=\"rtl\"><div class=\"photo\"><img data-asset=\"barbershop-workstation\" data-focus=\"0.42,0.46\" alt=\"\"></div><div class=\"opening-copy\"><div class=\"rule short-rule\" aria-hidden=\"true\"></div><h1>מספרות כבר משלמות על ניהול תורים.</h1><p>אנחנו מגייסים סיד כדי לבדוק איך להרחיב את בסיס המספרות המשלמות.</p></div></section>",
        "css": "section[data-slide=\"00000000-0000-4000-8000-000000000001\"].opening .photo{left:0;top:112px;width:826px;height:856px}section[data-slide=\"00000000-0000-4000-8000-000000000001\"].opening .photo img{object-position:42% 46%}section[data-slide=\"00000000-0000-4000-8000-000000000001\"].opening .opening-copy{position:absolute;top:219px;right:var(--grid-margin);width:892px}section[data-slide=\"00000000-0000-4000-8000-000000000001\"].opening h1{font-size:104px}section[data-slide=\"00000000-0000-4000-8000-000000000001\"].opening p{max-width:745px;margin-top:42px}"
      },
      {
        "slide": 2,
        "html": "<section class=\"slide ledger-detail\" data-slide=\"00000000-0000-4000-8000-000000000003\" dir=\"rtl\"><div class=\"field detail-head\"><div class=\"rule short-rule\" aria-hidden=\"true\"></div><h1>המוצר מתמקד במשימה אחת: ניהול יומן התורים במספרה.</h1></div><div class=\"photo\"><img data-asset=\"appointment-ledger\" data-focus=\"0.51,0.57\" alt=\"\"></div><p class=\"detail-question\">מי מגיע ומתי?</p></section>",
        "css": "section[data-slide=\"00000000-0000-4000-8000-000000000003\"].ledger-detail .detail-head{top:126px}section[data-slide=\"00000000-0000-4000-8000-000000000003\"].ledger-detail h1{max-width:1440px}section[data-slide=\"00000000-0000-4000-8000-000000000003\"].ledger-detail .photo{left:var(--grid-margin);top:403px;width:1000px;height:492px}section[data-slide=\"00000000-0000-4000-8000-000000000003\"].ledger-detail .photo img{object-position:51% 57%}section[data-slide=\"00000000-0000-4000-8000-000000000003\"].ledger-detail .detail-question{position:absolute;right:var(--grid-margin);top:582px;width:610px;color:var(--c-muted);font-size:50px}"
      }
    ],
    "issues": [
      {
        "slide": 1,
        "checks": [
          {
            "check": "unknown-asset",
            "detail": "barbershop-workstation"
          }
        ]
      },
      {
        "slide": 2,
        "checks": [
          {
            "check": "unknown-asset",
            "detail": "appointment-ledger"
          }
        ]
      }
    ]
  }
}
```

**הבלוקים:** `base@1` ← `voice@1` ← `slide-designer@5`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `fix_only_flagged` | חזרו בדיוק 2 השקופיות שסומנו |
| ✔ | `content_on_slides` | הטקסט נמצא בכל 2 השקופיות שעוצבו |
| ✔ | `nothing_removed` | לא הוסר כלום |
| ✔ | `asset_slots_known` | 0 תמונות, כולן מהרשימה (נכסים שנשלחו: 0) |

טוקנים: 7673 קלט (2431 מהמטמון) · 734 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 10327ms

<details>
<summary>התשובה</summary>

```text
טענת הפתיחה הגדולה מעוגנת בקו רישום קצר מימין, והשטח הפתוח משמאלה משאיר לה את מלוא הבמה.
הכותרת מגדירה את תפקיד המוצר בראש השקף, ומתחתיה השאלה הקצרה מקבלת שורת יומן משלה.
```

</details>

### sd-005 — ✔ כל הבדיקות

> מצב תיקון (שלב 3ב): כותרת שנחתכת. העיצוב הקודם הוא של sd-001 מכרטיס v1 (ההרצה stage2b-slide-designer), ובשקופית 3 הוזרק כלל שנותן לתיבה של הכותרת גובה קבוע של 60px עם overflow:hidden — טעות סבירה של מעצב. הבעיה היא מה שהעורך היה שולח — ההרכבה, המדידה בכרום ו-fixIssues: clipped על הכותרת (h1#1; התיבה שקטנה מדי היא ההורה, ולכן המדידה מוצאת חיתוך ולא גלישה של הכותרת עצמה). נבדק שהמעצב מחזיר רק את השקופית הזו, עם כל הטקסט ובלי שהניקוי מסיר דבר. אם החיתוך עצמו תוקן — רק מדידה בדפדפן יודעת, ואין כזו בהערכה.

```json
{
  "deck": {
    "title": "גיוס סיד לאפליקציה לניהול תורים במספרות",
    "governing_thought": "עם 1,200 מספרות משלמות והכנסה חודשית של ₪96,000, האפליקציה כבר מוכיחה שמספרות מוכנות לשלם על ניהול תורים; שאלת ההשקעה היא אם אפשר להרחיב את בסיס הלקוחות באופן רווחי.",
    "arc": "pyramid",
    "live": true,
    "assumptions": [
      "המצגת מיועדת לפגישה חיה עם משקיעי אנג'ל בשלב סיד. משך הפגישה לא נמסר.",
      "המצגת מניחה שהמשקיעים ירצו להבחין בין ביקוש שכבר מתבטא בתשלום לבין היכולת להמשיך לצמוח ביעילות.",
      "לא נמסר מהו המדד שצומח ב־8% בחודש או באיזו תקופה נמדדה הצמיחה.",
      "סכום הגיוס, השימוש המתוכנן בכסף ואבני הדרך לא נמסרו. סיום המצגת מכוון לפגישת המשך."
    ],
    "slides": [
      {
        "title": "מספרות כבר משלמות על ניהול תורים.",
        "blocks": [
          {
            "type": "statement",
            "text": "אנחנו מגייסים סיד כדי לבדוק איך להרחיב את בסיס המספרות המשלמות."
          }
        ],
        "notes": "פתחו בטענה, לא בסיפור הקמה: יש מוצר שמספרות משלמות עליו. בפגישה נראה מה התשלום כבר מוכיח, ואילו נתונים נדרשים כדי להעריך אם אפשר להרחיב את הפעילות.",
        "visual_brief": {
          "role": "opening",
          "focal": "מספרות שכבר משלמות",
          "show": "הציגו מספרה כמקום עבודה פעיל, כדי לחבר מיד בין ההשקעה לבין העסק שמשלם על המוצר.",
          "form": "מקום עבודה אחד וטענה אחת",
          "density": "עד 16 מילים מעבר לכותרת",
          "energy": "normal",
          "image": {
            "subject": "ספר עובד בעמדת תספורת במספרה פעילה",
            "mood": "יומיומי ותכליתי",
            "why": "ממחיש מי הלקוח בלי להציג עסק מצולם כלקוח בפועל."
          }
        }
      },
      {
        "title": "המוצר מתמקד במשימה אחת: ניהול יומן התורים במספרה.",
        "blocks": [
          {
            "type": "statement",
            "text": "מי מגיע ומתי?"
          }
        ],
        "notes": "המחישו את המשימה בשאלה פשוטה: מי הלקוח הבא ומתי הוא מגיע? זו דוגמה לצורך התפעולי, לא טענה לגבי הדרך שבה מספרות מנהלות תורים כיום או לגבי יכולות מוצר שלא תוארו.",
        "visual_brief": {
          "role": "tension",
          "focal": "יומן התורים",
          "show": "המחישו את הרגע שבו צריך לדעת מה התור הבא, כדי להבהיר איזו משימה האפליקציה נועדה לשרת.",
          "form": "רגע עבודה אחד שממחיש את המשימה",
          "density": "עד 5 מילים מעבר לכותרת",
          "energy": "quiet",
          "image": {
            "subject": "יד של ספר מעיינת ביומן תורים על דלפק מספרה, ללא פרטי לקוחות גלויים",
            "mood": "ענייני",
            "why": "ממחיש את המשימה בלי להמציא מסך מוצר."
          }
        }
      },
      {
        "title": "1,200 מספרות כבר משלמות על האפליקציה.",
        "blocks": [
          {
            "type": "stat",
            "value": "1,200",
            "label": "מספרות משלמות",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "הדגישו שהספירה מתייחסת למספרות משלמות, לא להורדות או להרשמות. זהו בסיס הלקוחות המשלמים כיום. המספר לבדו לא מלמד כמה זמן הלקוחות נשארים.",
        "visual_brief": {
          "role": "proof",
          "focal": "1,200 מספרות משלמות",
          "show": "תנו לקהל לקלוט את גודל בסיס הלקוחות המשלמים בלי להסיח את הדעת במדדי שימוש אחרים.",
          "form": "מספר אחד עם הגדרה קצרה",
          "density": "עד 6 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none",
          "data_note": "הבליטו את המילה ׳משלמות׳. אין בסיס להשוואה למספר הנרשמים או לנתח השוק."
        }
      },
      {
        "title": "הפעילות כבר מכניסה ₪96,000 בחודש.",
        "blocks": [
          {
            "type": "stat",
            "value": "₪96,000",
            "label": "הכנסה חודשית",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "עברו ממספר העסקים המשלמים להכנסה בפועל. הציגו את הנתון כהכנסה חודשית, בלי לסווג אותו כהכנסה חוזרת או להסיק ממנו רווחיות.",
        "visual_brief": {
          "role": "evidence",
          "focal": "₪96,000 בחודש",
          "show": "הציגו את ההכנסה החודשית כדי לתת לבסיס הלקוחות הקשר עסקי.",
          "form": "סכום אחד עם יחידת זמן ברורה",
          "density": "עד 5 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none",
          "data_note": "הדגישו שמדובר בהכנסה לחודש. אין להציג תחזית שנתית או לכנות את הסכום הכנסה חוזרת."
        }
      },
      {
        "title": "הצמיחה המדווחת היא 8% בחודש.",
        "blocks": [
          {
            "type": "stat",
            "value": "8%",
            "label": "צמיחה חודשית",
            "context": "[נתון: המדד שצמח ותקופת המדידה]",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "זה רגע השיא בפגישה. לפני ההצגה, השלימו מה צמח, על פני אילו חודשים ואיך חושב השיעור. עד שהנתון מוגדר, אל תייחסו את ה־8% להכנסות או למספרות משלמות ואל תציגו אותו כתחזית.",
        "visual_brief": {
          "role": "peak",
          "focal": "8% צמיחה חודשית מדווחת",
          "show": "הציגו את קצב הצמיחה כנתון מדווח, עם הגדרת המדד ותקופת המדידה ברגע שיהיו זמינות.",
          "form": "שיעור אחד עם הקשר מדידה קצר",
          "density": "עד 12 מילים מעבר לכותרת",
          "energy": "peak",
          "image": "none",
          "data_note": "הבליטו את השיעור החודשי. בלי סדרת נתונים אין בסיס לגרף מגמה או לתחזית."
        }
      },
      {
        "title": "יש ביקוש בתשלום; יעילות הצמיחה עדיין דורשת בדיקה.",
        "blocks": [
          {
            "type": "comparison",
            "columns": [
              {
                "label": "מה כבר ידוע",
                "items": [
                  {
                    "text": "מספרות משלמות על המוצר."
                  }
                ]
              },
              {
                "label": "מה צריך לבדוק",
                "items": [
                  {
                    "text": "כמה עולה לגייס מספרה משלמת?"
                  },
                  {
                    "text": "כמה מהמספרות נשארות לאורך זמן?"
                  }
                ]
              }
            ]
          }
        ],
        "notes": "הפרידו בין מה שכבר הוכח לבין שאלת ההשקעה. מספר המספרות המשלמות מוכיח נכונות לשלם, אבל לא עונה על עלות גיוס לקוחה או על שימור לאורך זמן. אלה הנתונים שצריך להביא לבדיקה.",
        "visual_brief": {
          "role": "turn",
          "focal": "יעילות הצמיחה",
          "show": "המחישו את ההבדל בין ראיה שכבר קיימת לבין השאלות שעדיין פתוחות, כדי שהקהל יראה מה דרוש להחלטה.",
          "form": "הבחנה בין עובדה לשאלת השקעה",
          "density": "עד 25 מילים מעבר לכותרת",
          "energy": "quiet",
          "image": "none"
        }
      },
      {
        "title": "הסיד נועד לבדוק אם אפשר לגייס מספרות נוספות ביעילות.",
        "blocks": [
          {
            "type": "process",
            "steps": [
              {
                "label": "לבחור ערוץ גיוס מספרות"
              },
              {
                "label": "למדוד עלות גיוס ושימור"
              },
              {
                "label": "להרחיב רק אם התוצאות מצדיקות זאת"
              }
            ]
          }
        ],
        "notes": "הציגו את הרצף כתוכנית מוצעת, לא כתוכנית שכבר תוקצבה. לפני הפגישה השלימו [נתון: סכום הגיוס], [נתון: שימוש מתוכנן בכסף] ו[נתון: אבן דרך מדידה]. חברו את אבן הדרך להחלטה אם להמשיך להשקיע בערוץ הגיוס.",
        "visual_brief": {
          "role": "proof",
          "focal": "החלטה אם להרחיב את ערוץ הגיוס",
          "show": "הראו איך בדיקה של ערוץ גיוס מובילה להחלטה אם להשקיע בו יותר, כדי להמחיש מה הסיד אמור לאפשר.",
          "form": "רצף קצר שמסתיים בהחלטה מותנית",
          "density": "עד 20 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none"
        }
      },
      {
        "title": "אנחנו מזמינים אתכם לבחון השקעת סיד.",
        "blocks": [
          {
            "type": "statement",
            "text": "נקבע פגישת המשך לבדיקת נתוני הצמיחה והשימור ולדיון בתנאי הסבב."
          }
        ],
        "notes": "בקשו לקבוע מועד לפגישת המשך. אשרו אילו נתונים המשקיעים רוצים לבדוק, והכינו לפגישה את הגדרת מדד הצמיחה, נתוני השימור ופרטי הסבב.",
        "visual_brief": {
          "role": "ask",
          "focal": "פגישת המשך",
          "show": "השאירו למשקיעים צעד אחד ברור: לקבוע פגישה עם סדר יום שמאפשר להתקדם להחלטת השקעה.",
          "form": "הזמנה ישירה במשפט אחד",
          "density": "עד 15 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none"
        }
      }
    ]
  },
  "direction": {
    "name_he": "המשבצת הפתוחה",
    "concept_he": "המצגת בנויה כמו יומן תורים של מספרה: מה שכבר ידוע מקבל שורת רישום, ומה שהסיד נועד לברר נשאר במשבצת פתוחה.",
    "rationale_he": "יומן התורים הוא גם הדבר שהמוצר מנהל וגם דרך להפריד בין הוכחה להחלטה. מספר המספרות המשלמות וההכנסה החודשית מוכיחים נכונות לשלם; הם לא מוכיחים שאפשר לגייס עוד מספרות ברווחיות. השפה החזותית מבהירה את ההבדל הזה במבט אחד, גם בהצגה חיה.",
    "alternatives": [
      {
        "name_he": "על דלפק הקופה",
        "concept_he": "פנקס תקבולים ממקם את ההכנסה במרכז, אבל פחות חד בהצגת מה שהסיד עוד צריך לבדוק."
      },
      {
        "name_he": "בין שני תורים",
        "concept_he": "רצף רגעי עבודה במספרה ממחיש היטב את הצורך במוצר, אבל משאיר פחות מקום למעבר מהנתונים להחלטת השקעה."
      }
    ],
    "mood": [
      "practical",
      "tactile",
      "restrained"
    ],
    "references": [
      "Appointment ledger ruling",
      "Editorial financial typography"
    ],
    "palette": {
      "background": "#F7F3EB",
      "surface": "#EDE6D9",
      "text": "#242522",
      "text_muted": "#5C574F",
      "accent": "#8C342A"
    },
    "type": {
      "display_font": "Frank Ruhl Libre",
      "text_font": "IBM Plex Sans Hebrew",
      "scale": {
        "display": 144,
        "title": 64,
        "body": 38,
        "caption": 26
      },
      "weights": {
        "display": 700,
        "title": 700,
        "body": 400
      },
      "line_height": {
        "display": 1.08,
        "body": 1.38
      }
    },
    "grid": {
      "columns": 12,
      "margin": 96,
      "gutter": 24
    },
    "motif": {
      "description_he": "קו רישום אופקי עם שנת אנכית קצרה בקצה הימני, כמו התחלה של משבצת ביומן. בלי שעות, בלי תאריכים מומצאים ובלי טבלת יומן מלאה.",
      "usage": "Start the reading path at the top right. Use the tick and a short rule on quiet slides. Extend the rule across the active measure at the peak, keeping the large figure above it and its qualifier immediately adjacent. At the investment turn, split the rule into a completed entry on the right and an open slot on the left. Reserve the rust accent for the open end at that turn; keep other rules neutral. Rule length never encodes quantity."
    },
    "imagery": {
      "style_he": "צילום תיעודי בגובה העיניים, באור עבודה טבעי ובגוונים מאופקים. באותה שפה מצלמים שני מרחקים: מבט על עמדת תספורת פעילה ותקריב על יד מעל יומן בדלפק. משאירים שטח נקי לטקסט מימין, בלי להניח אותו על התצלום.",
      "prompt_prefix_en": "Documentary editorial photograph inside an everyday Israeli barbershop during business hours, natural work light, warm neutral tones, unstaged working gesture, realistic tools and surfaces, eye-level framing, subject positioned to the left for a separate right-hand Hebrew text area, illustrative scene with no implication of customer endorsement, no legible personal information:",
      "avoid": [
        "Stock-photo poses, handshakes, or people pointing at screens",
        "Luxury grooming campaign lighting or retro barber-pole graphics",
        "Visible names, phone numbers, logos, or testimonials",
        "Fabricated app screens",
        "Photography behind metrics or on decision slides"
      ]
    },
    "signature_move_he": "בנקודת המפנה, קו הרישום שמחזיק את הנתונים נקטע. מימין נשארת הראיה: מספרות משלמות. משמאל, קצה פתוח בצבע חלודה מסמן את מה שעוד אין לו תשובה: האם אפשר לגייס מספרות נוספות ברווחיות.",
    "composition_range": [
      {
        "idea": "Offset documentary crop on the left and one right-aligned claim on the paper field. Change the crop from a working station to a hand at the ledger to drop the energy without repeating the opening composition.",
        "use_for": "Opening and quiet problem framing"
      },
      {
        "idea": "Single wide ledger entry with a large value and its qualifier as one reading unit. Use a measured right alignment, not a centered stack. Isolate numeric strings as LTR runs and let the value take more columns before reducing its size.",
        "use_for": "Paying-customer and monthly-income evidence; keep the qualifiers visually prominent and do not imply recurring or annualized revenue"
      },
      {
        "idea": "Peak entry with extra white space and the longest rule. Keep the reported figure and its qualifier together; reserve a nearby line for the metric definition and measurement period once available.",
        "use_for": "Reported monthly growth; no trend chart or projection"
      },
      {
        "idea": "Interrupted rule with a compact completed entry on the right and a wider open field on the left. Distinguish them with both labels and the break, not color alone.",
        "use_for": "Quiet turn from paid demand to the unresolved acquisition economics"
      },
      {
        "idea": "Uneven right-to-left sequence on the rule: channel test, evaluation, then a conditional decision. Give the decision the most space without boxing the stages into cards.",
        "use_for": "Seed-funded acquisition test; expansion is conditional, not presented as approved"
      },
      {
        "idea": "One unboxed appointment line with a direct invitation and enough room for the meeting agenda. Leave the rest of the canvas quiet.",
        "use_for": "Closing ask for a follow-up meeting, without a fabricated date or funding amount"
      }
    ],
    "overrides": [],
    "tokens": {
      "--c-bg": "#F7F3EB",
      "--c-surface": "#EDE6D9",
      "--c-text": "#242522",
      "--c-muted": "#5C574F",
      "--c-accent": "#8C342A",
      "--f-display": "Frank Ruhl Libre",
      "--f-text": "IBM Plex Sans Hebrew",
      "--s-display": "144px",
      "--s-title": "64px",
      "--s-body": "38px",
      "--s-caption": "26px",
      "--w-display": "700",
      "--w-title": "700",
      "--w-body": "400",
      "--w-caption": "400",
      "--lh-display": "1.08",
      "--lh-title": "1.12",
      "--lh-body": "1.38",
      "--lh-caption": "1.38",
      "--track-hebrew": "0",
      "--grid-columns": "12",
      "--grid-margin": "96px",
      "--grid-gutter": "24px",
      "--rule-weight": "2px",
      "--rule-weight-peak": "4px",
      "--reading-direction": "rtl"
    }
  },
  "audience": "משקיעי אנג'ל בשלב סיד",
  "assets": [],
  "fix": {
    "css": ".slide{position:relative;width:1920px;height:1080px;overflow:hidden;box-sizing:border-box;background:var(--c-bg);color:var(--c-text);font-family:var(--f-text);font-size:var(--s-body);font-weight:var(--w-body);line-height:var(--lh-body);text-align:right}.slide *, .slide *::before,.slide *::after{box-sizing:border-box}.slide h1,.slide p,.slide h2,.slide ol,.slide ul{margin:0}.slide h1,.slide h2{font-family:var(--f-display);font-weight:var(--w-title);line-height:var(--lh-title);text-wrap:balance}.slide h1{font-size:var(--s-title)}.slide .field{position:absolute;inset-inline:var(--grid-margin)}.slide .rule{position:relative;height:var(--rule-weight);background:var(--c-muted)}.slide .rule::after{content:'';position:absolute;right:0;bottom:0;width:var(--rule-weight);height:22px;background:inherit}.slide .short-rule{width:132px;margin-bottom:38px}.slide .photo{position:absolute;overflow:hidden;background:var(--c-surface)}.slide .photo img{display:block;width:100%;height:100%;object-fit:cover}.slide .metric-head{top:127px}.slide .entry{top:373px}.slide .metric-line{display:flex;align-items:baseline;gap:62px;min-height:226px}.slide .value{font-family:var(--f-display);font-size:calc(var(--s-display) * 1.56);font-weight:var(--w-display);line-height:var(--lh-display);white-space:nowrap}.slide .qualifier{font-size:calc(var(--s-body) * 1.37);font-weight:var(--w-title);line-height:var(--lh-title)}.slide .source{margin-top:28px;font-size:var(--s-caption);line-height:var(--lh-caption);color:var(--c-muted)}",
    "slides": [
      {
        "slide": 3,
        "html": "<section class=\"slide customers\" data-slide=\"00000000-0000-4000-8000-000000000005\" dir=\"rtl\"><header class=\"field metric-head\"><h1>1,200 מספרות כבר משלמות על האפליקציה.</h1></header><div class=\"field entry\"><div class=\"metric-line\"><p class=\"value\">1,200</p><p class=\"qualifier\">מספרות משלמות</p></div><div class=\"rule\" aria-hidden=\"true\"></div><p class=\"source\">נתון שנמסר בבקשת המצגת</p></div></section>",
        "css": "section[data-slide=\"00000000-0000-4000-8000-000000000005\"].customers .entry{left:auto;width:1370px}\nsection[data-slide=\"00000000-0000-4000-8000-000000000005\"] .metric-head{height:60px;overflow:hidden}"
      }
    ],
    "issues": [
      {
        "slide": 3,
        "checks": [
          {
            "check": "clipped",
            "element": "h1#1"
          }
        ]
      }
    ]
  }
}
```

**הבלוקים:** `base@1` ← `voice@1` ← `slide-designer@5`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `fix_only_flagged` | חזרו בדיוק 1 השקופיות שסומנו |
| ✔ | `content_on_slides` | הטקסט נמצא בכל 1 השקופיות שעוצבו |
| ✔ | `nothing_removed` | לא הוסר כלום |
| ✔ | `asset_slots_known` | 0 תמונות, כולן מהרשימה (נכסים שנשלחו: 0) |

טוקנים: 7137 קלט (2431 מהמטמון) · 253 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 5597ms

<details>
<summary>התשובה</summary>

```text
הכותרת פותחת את הקריאה מימין, ומתחתיה המספר הגדול והכיתוב ״מספרות משלמות״ נקראים יחד מעל קו הרישום.
```

</details>

### sd-006 — ✔ כל הבדיקות

> מצב תיקון לשקופית שנערכה (stale, שלב 5): התוכן של שקופית 3 השתנה אחרי העיצוב — כותרת ארוכה יותר, מספר אחר ותווית אחרת, ושדה הקשר חדש — והעיצוב הקודם (של sd-005, בלי הכלל שחותך את הכותרת) עוד מציג את הנוסח הישן. זה מה שהעורך שולח כשלוחצים על עיצוב מחדש. נבדק שהמעצב מחזיר רק את השקופית הזו, עם כל הטקסט **הנוכחי** — content_on_slides בודק מול התוכן ולא מול ה-HTML הקודם — ובלי שהניקוי מסיר דבר. השורה stale בכרטיס (גרסה 5) אומרת לו לכתוב את הנוסח הנוכחי, ולא לשמור את הנוסח שב-HTML הקודם כמו בשאר הבדיקות.

```json
{
  "deck": {
    "title": "גיוס סיד לאפליקציה לניהול תורים במספרות",
    "governing_thought": "עם 1,200 מספרות משלמות והכנסה חודשית של ₪96,000, האפליקציה כבר מוכיחה שמספרות מוכנות לשלם על ניהול תורים; שאלת ההשקעה היא אם אפשר להרחיב את בסיס הלקוחות באופן רווחי.",
    "arc": "pyramid",
    "live": true,
    "assumptions": [
      "המצגת מיועדת לפגישה חיה עם משקיעי אנג'ל בשלב סיד. משך הפגישה לא נמסר.",
      "המצגת מניחה שהמשקיעים ירצו להבחין בין ביקוש שכבר מתבטא בתשלום לבין היכולת להמשיך לצמוח ביעילות.",
      "לא נמסר מהו המדד שצומח ב־8% בחודש או באיזו תקופה נמדדה הצמיחה.",
      "סכום הגיוס, השימוש המתוכנן בכסף ואבני הדרך לא נמסרו. סיום המצגת מכוון לפגישת המשך."
    ],
    "slides": [
      {
        "title": "מספרות כבר משלמות על ניהול תורים.",
        "blocks": [
          {
            "type": "statement",
            "text": "אנחנו מגייסים סיד כדי לבדוק איך להרחיב את בסיס המספרות המשלמות."
          }
        ],
        "notes": "פתחו בטענה, לא בסיפור הקמה: יש מוצר שמספרות משלמות עליו. בפגישה נראה מה התשלום כבר מוכיח, ואילו נתונים נדרשים כדי להעריך אם אפשר להרחיב את הפעילות.",
        "visual_brief": {
          "role": "opening",
          "focal": "מספרות שכבר משלמות",
          "show": "הציגו מספרה כמקום עבודה פעיל, כדי לחבר מיד בין ההשקעה לבין העסק שמשלם על המוצר.",
          "form": "מקום עבודה אחד וטענה אחת",
          "density": "עד 16 מילים מעבר לכותרת",
          "energy": "normal",
          "image": {
            "subject": "ספר עובד בעמדת תספורת במספרה פעילה",
            "mood": "יומיומי ותכליתי",
            "why": "ממחיש מי הלקוח בלי להציג עסק מצולם כלקוח בפועל."
          }
        }
      },
      {
        "title": "המוצר מתמקד במשימה אחת: ניהול יומן התורים במספרה.",
        "blocks": [
          {
            "type": "statement",
            "text": "מי מגיע ומתי?"
          }
        ],
        "notes": "המחישו את המשימה בשאלה פשוטה: מי הלקוח הבא ומתי הוא מגיע? זו דוגמה לצורך התפעולי, לא טענה לגבי הדרך שבה מספרות מנהלות תורים כיום או לגבי יכולות מוצר שלא תוארו.",
        "visual_brief": {
          "role": "tension",
          "focal": "יומן התורים",
          "show": "המחישו את הרגע שבו צריך לדעת מה התור הבא, כדי להבהיר איזו משימה האפליקציה נועדה לשרת.",
          "form": "רגע עבודה אחד שממחיש את המשימה",
          "density": "עד 5 מילים מעבר לכותרת",
          "energy": "quiet",
          "image": {
            "subject": "יד של ספר מעיינת ביומן תורים על דלפק מספרה, ללא פרטי לקוחות גלויים",
            "mood": "ענייני",
            "why": "ממחיש את המשימה בלי להמציא מסך מוצר."
          }
        }
      },
      {
        "title": "1,350 מספרות כבר משלמות על האפליקציה, והמספר ממשיך לגדול.",
        "blocks": [
          {
            "type": "stat",
            "value": "1,350",
            "label": "מספרות משלמות היום",
            "context": "עלייה מ־1,200 בתחילת הרבעון",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "הדגישו שהספירה מתייחסת למספרות משלמות, לא להורדות או להרשמות. זהו בסיס הלקוחות המשלמים כיום. המספר לבדו לא מלמד כמה זמן הלקוחות נשארים.",
        "visual_brief": {
          "role": "proof",
          "focal": "1,200 מספרות משלמות",
          "show": "תנו לקהל לקלוט את גודל בסיס הלקוחות המשלמים בלי להסיח את הדעת במדדי שימוש אחרים.",
          "form": "מספר אחד עם הגדרה קצרה",
          "density": "עד 6 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none",
          "data_note": "הבליטו את המילה ׳משלמות׳. אין בסיס להשוואה למספר הנרשמים או לנתח השוק."
        }
      },
      {
        "title": "הפעילות כבר מכניסה ₪96,000 בחודש.",
        "blocks": [
          {
            "type": "stat",
            "value": "₪96,000",
            "label": "הכנסה חודשית",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "עברו ממספר העסקים המשלמים להכנסה בפועל. הציגו את הנתון כהכנסה חודשית, בלי לסווג אותו כהכנסה חוזרת או להסיק ממנו רווחיות.",
        "visual_brief": {
          "role": "evidence",
          "focal": "₪96,000 בחודש",
          "show": "הציגו את ההכנסה החודשית כדי לתת לבסיס הלקוחות הקשר עסקי.",
          "form": "סכום אחד עם יחידת זמן ברורה",
          "density": "עד 5 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none",
          "data_note": "הדגישו שמדובר בהכנסה לחודש. אין להציג תחזית שנתית או לכנות את הסכום הכנסה חוזרת."
        }
      },
      {
        "title": "הצמיחה המדווחת היא 8% בחודש.",
        "blocks": [
          {
            "type": "stat",
            "value": "8%",
            "label": "צמיחה חודשית",
            "context": "[נתון: המדד שצמח ותקופת המדידה]",
            "source": "נתון שנמסר בבקשת המצגת"
          }
        ],
        "notes": "זה רגע השיא בפגישה. לפני ההצגה, השלימו מה צמח, על פני אילו חודשים ואיך חושב השיעור. עד שהנתון מוגדר, אל תייחסו את ה־8% להכנסות או למספרות משלמות ואל תציגו אותו כתחזית.",
        "visual_brief": {
          "role": "peak",
          "focal": "8% צמיחה חודשית מדווחת",
          "show": "הציגו את קצב הצמיחה כנתון מדווח, עם הגדרת המדד ותקופת המדידה ברגע שיהיו זמינות.",
          "form": "שיעור אחד עם הקשר מדידה קצר",
          "density": "עד 12 מילים מעבר לכותרת",
          "energy": "peak",
          "image": "none",
          "data_note": "הבליטו את השיעור החודשי. בלי סדרת נתונים אין בסיס לגרף מגמה או לתחזית."
        }
      },
      {
        "title": "יש ביקוש בתשלום; יעילות הצמיחה עדיין דורשת בדיקה.",
        "blocks": [
          {
            "type": "comparison",
            "columns": [
              {
                "label": "מה כבר ידוע",
                "items": [
                  {
                    "text": "מספרות משלמות על המוצר."
                  }
                ]
              },
              {
                "label": "מה צריך לבדוק",
                "items": [
                  {
                    "text": "כמה עולה לגייס מספרה משלמת?"
                  },
                  {
                    "text": "כמה מהמספרות נשארות לאורך זמן?"
                  }
                ]
              }
            ]
          }
        ],
        "notes": "הפרידו בין מה שכבר הוכח לבין שאלת ההשקעה. מספר המספרות המשלמות מוכיח נכונות לשלם, אבל לא עונה על עלות גיוס לקוחה או על שימור לאורך זמן. אלה הנתונים שצריך להביא לבדיקה.",
        "visual_brief": {
          "role": "turn",
          "focal": "יעילות הצמיחה",
          "show": "המחישו את ההבדל בין ראיה שכבר קיימת לבין השאלות שעדיין פתוחות, כדי שהקהל יראה מה דרוש להחלטה.",
          "form": "הבחנה בין עובדה לשאלת השקעה",
          "density": "עד 25 מילים מעבר לכותרת",
          "energy": "quiet",
          "image": "none"
        }
      },
      {
        "title": "הסיד נועד לבדוק אם אפשר לגייס מספרות נוספות ביעילות.",
        "blocks": [
          {
            "type": "process",
            "steps": [
              {
                "label": "לבחור ערוץ גיוס מספרות"
              },
              {
                "label": "למדוד עלות גיוס ושימור"
              },
              {
                "label": "להרחיב רק אם התוצאות מצדיקות זאת"
              }
            ]
          }
        ],
        "notes": "הציגו את הרצף כתוכנית מוצעת, לא כתוכנית שכבר תוקצבה. לפני הפגישה השלימו [נתון: סכום הגיוס], [נתון: שימוש מתוכנן בכסף] ו[נתון: אבן דרך מדידה]. חברו את אבן הדרך להחלטה אם להמשיך להשקיע בערוץ הגיוס.",
        "visual_brief": {
          "role": "proof",
          "focal": "החלטה אם להרחיב את ערוץ הגיוס",
          "show": "הראו איך בדיקה של ערוץ גיוס מובילה להחלטה אם להשקיע בו יותר, כדי להמחיש מה הסיד אמור לאפשר.",
          "form": "רצף קצר שמסתיים בהחלטה מותנית",
          "density": "עד 20 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none"
        }
      },
      {
        "title": "אנחנו מזמינים אתכם לבחון השקעת סיד.",
        "blocks": [
          {
            "type": "statement",
            "text": "נקבע פגישת המשך לבדיקת נתוני הצמיחה והשימור ולדיון בתנאי הסבב."
          }
        ],
        "notes": "בקשו לקבוע מועד לפגישת המשך. אשרו אילו נתונים המשקיעים רוצים לבדוק, והכינו לפגישה את הגדרת מדד הצמיחה, נתוני השימור ופרטי הסבב.",
        "visual_brief": {
          "role": "ask",
          "focal": "פגישת המשך",
          "show": "השאירו למשקיעים צעד אחד ברור: לקבוע פגישה עם סדר יום שמאפשר להתקדם להחלטת השקעה.",
          "form": "הזמנה ישירה במשפט אחד",
          "density": "עד 15 מילים מעבר לכותרת",
          "energy": "normal",
          "image": "none"
        }
      }
    ]
  },
  "direction": {
    "name_he": "המשבצת הפתוחה",
    "concept_he": "המצגת בנויה כמו יומן תורים של מספרה: מה שכבר ידוע מקבל שורת רישום, ומה שהסיד נועד לברר נשאר במשבצת פתוחה.",
    "rationale_he": "יומן התורים הוא גם הדבר שהמוצר מנהל וגם דרך להפריד בין הוכחה להחלטה. מספר המספרות המשלמות וההכנסה החודשית מוכיחים נכונות לשלם; הם לא מוכיחים שאפשר לגייס עוד מספרות ברווחיות. השפה החזותית מבהירה את ההבדל הזה במבט אחד, גם בהצגה חיה.",
    "alternatives": [
      {
        "name_he": "על דלפק הקופה",
        "concept_he": "פנקס תקבולים ממקם את ההכנסה במרכז, אבל פחות חד בהצגת מה שהסיד עוד צריך לבדוק."
      },
      {
        "name_he": "בין שני תורים",
        "concept_he": "רצף רגעי עבודה במספרה ממחיש היטב את הצורך במוצר, אבל משאיר פחות מקום למעבר מהנתונים להחלטת השקעה."
      }
    ],
    "mood": [
      "practical",
      "tactile",
      "restrained"
    ],
    "references": [
      "Appointment ledger ruling",
      "Editorial financial typography"
    ],
    "palette": {
      "background": "#F7F3EB",
      "surface": "#EDE6D9",
      "text": "#242522",
      "text_muted": "#5C574F",
      "accent": "#8C342A"
    },
    "type": {
      "display_font": "Frank Ruhl Libre",
      "text_font": "IBM Plex Sans Hebrew",
      "scale": {
        "display": 144,
        "title": 64,
        "body": 38,
        "caption": 26
      },
      "weights": {
        "display": 700,
        "title": 700,
        "body": 400
      },
      "line_height": {
        "display": 1.08,
        "body": 1.38
      }
    },
    "grid": {
      "columns": 12,
      "margin": 96,
      "gutter": 24
    },
    "motif": {
      "description_he": "קו רישום אופקי עם שנת אנכית קצרה בקצה הימני, כמו התחלה של משבצת ביומן. בלי שעות, בלי תאריכים מומצאים ובלי טבלת יומן מלאה.",
      "usage": "Start the reading path at the top right. Use the tick and a short rule on quiet slides. Extend the rule across the active measure at the peak, keeping the large figure above it and its qualifier immediately adjacent. At the investment turn, split the rule into a completed entry on the right and an open slot on the left. Reserve the rust accent for the open end at that turn; keep other rules neutral. Rule length never encodes quantity."
    },
    "imagery": {
      "style_he": "צילום תיעודי בגובה העיניים, באור עבודה טבעי ובגוונים מאופקים. באותה שפה מצלמים שני מרחקים: מבט על עמדת תספורת פעילה ותקריב על יד מעל יומן בדלפק. משאירים שטח נקי לטקסט מימין, בלי להניח אותו על התצלום.",
      "prompt_prefix_en": "Documentary editorial photograph inside an everyday Israeli barbershop during business hours, natural work light, warm neutral tones, unstaged working gesture, realistic tools and surfaces, eye-level framing, subject positioned to the left for a separate right-hand Hebrew text area, illustrative scene with no implication of customer endorsement, no legible personal information:",
      "avoid": [
        "Stock-photo poses, handshakes, or people pointing at screens",
        "Luxury grooming campaign lighting or retro barber-pole graphics",
        "Visible names, phone numbers, logos, or testimonials",
        "Fabricated app screens",
        "Photography behind metrics or on decision slides"
      ]
    },
    "signature_move_he": "בנקודת המפנה, קו הרישום שמחזיק את הנתונים נקטע. מימין נשארת הראיה: מספרות משלמות. משמאל, קצה פתוח בצבע חלודה מסמן את מה שעוד אין לו תשובה: האם אפשר לגייס מספרות נוספות ברווחיות.",
    "composition_range": [
      {
        "idea": "Offset documentary crop on the left and one right-aligned claim on the paper field. Change the crop from a working station to a hand at the ledger to drop the energy without repeating the opening composition.",
        "use_for": "Opening and quiet problem framing"
      },
      {
        "idea": "Single wide ledger entry with a large value and its qualifier as one reading unit. Use a measured right alignment, not a centered stack. Isolate numeric strings as LTR runs and let the value take more columns before reducing its size.",
        "use_for": "Paying-customer and monthly-income evidence; keep the qualifiers visually prominent and do not imply recurring or annualized revenue"
      },
      {
        "idea": "Peak entry with extra white space and the longest rule. Keep the reported figure and its qualifier together; reserve a nearby line for the metric definition and measurement period once available.",
        "use_for": "Reported monthly growth; no trend chart or projection"
      },
      {
        "idea": "Interrupted rule with a compact completed entry on the right and a wider open field on the left. Distinguish them with both labels and the break, not color alone.",
        "use_for": "Quiet turn from paid demand to the unresolved acquisition economics"
      },
      {
        "idea": "Uneven right-to-left sequence on the rule: channel test, evaluation, then a conditional decision. Give the decision the most space without boxing the stages into cards.",
        "use_for": "Seed-funded acquisition test; expansion is conditional, not presented as approved"
      },
      {
        "idea": "One unboxed appointment line with a direct invitation and enough room for the meeting agenda. Leave the rest of the canvas quiet.",
        "use_for": "Closing ask for a follow-up meeting, without a fabricated date or funding amount"
      }
    ],
    "overrides": [],
    "tokens": {
      "--c-bg": "#F7F3EB",
      "--c-surface": "#EDE6D9",
      "--c-text": "#242522",
      "--c-muted": "#5C574F",
      "--c-accent": "#8C342A",
      "--f-display": "Frank Ruhl Libre",
      "--f-text": "IBM Plex Sans Hebrew",
      "--s-display": "144px",
      "--s-title": "64px",
      "--s-body": "38px",
      "--s-caption": "26px",
      "--w-display": "700",
      "--w-title": "700",
      "--w-body": "400",
      "--w-caption": "400",
      "--lh-display": "1.08",
      "--lh-title": "1.12",
      "--lh-body": "1.38",
      "--lh-caption": "1.38",
      "--track-hebrew": "0",
      "--grid-columns": "12",
      "--grid-margin": "96px",
      "--grid-gutter": "24px",
      "--rule-weight": "2px",
      "--rule-weight-peak": "4px",
      "--reading-direction": "rtl"
    }
  },
  "audience": "משקיעי אנג'ל בשלב סיד",
  "assets": [],
  "fix": {
    "css": ".slide{position:relative;width:1920px;height:1080px;overflow:hidden;box-sizing:border-box;background:var(--c-bg);color:var(--c-text);font-family:var(--f-text);font-size:var(--s-body);font-weight:var(--w-body);line-height:var(--lh-body);text-align:right}.slide *, .slide *::before,.slide *::after{box-sizing:border-box}.slide h1,.slide p,.slide h2,.slide ol,.slide ul{margin:0}.slide h1,.slide h2{font-family:var(--f-display);font-weight:var(--w-title);line-height:var(--lh-title);text-wrap:balance}.slide h1{font-size:var(--s-title)}.slide .field{position:absolute;inset-inline:var(--grid-margin)}.slide .rule{position:relative;height:var(--rule-weight);background:var(--c-muted)}.slide .rule::after{content:'';position:absolute;right:0;bottom:0;width:var(--rule-weight);height:22px;background:inherit}.slide .short-rule{width:132px;margin-bottom:38px}.slide .photo{position:absolute;overflow:hidden;background:var(--c-surface)}.slide .photo img{display:block;width:100%;height:100%;object-fit:cover}.slide .metric-head{top:127px}.slide .entry{top:373px}.slide .metric-line{display:flex;align-items:baseline;gap:62px;min-height:226px}.slide .value{font-family:var(--f-display);font-size:calc(var(--s-display) * 1.56);font-weight:var(--w-display);line-height:var(--lh-display);white-space:nowrap}.slide .qualifier{font-size:calc(var(--s-body) * 1.37);font-weight:var(--w-title);line-height:var(--lh-title)}.slide .source{margin-top:28px;font-size:var(--s-caption);line-height:var(--lh-caption);color:var(--c-muted)}",
    "slides": [
      {
        "slide": 3,
        "html": "<section class=\"slide customers\" data-slide=\"00000000-0000-4000-8000-000000000005\" dir=\"rtl\"><header class=\"field metric-head\"><h1>1,200 מספרות כבר משלמות על האפליקציה.</h1></header><div class=\"field entry\"><div class=\"metric-line\"><p class=\"value\">1,200</p><p class=\"qualifier\">מספרות משלמות</p></div><div class=\"rule\" aria-hidden=\"true\"></div><p class=\"source\">נתון שנמסר בבקשת המצגת</p></div></section>",
        "css": "section[data-slide=\"00000000-0000-4000-8000-000000000005\"].customers .entry{left:auto;width:1370px}"
      }
    ],
    "issues": [
      {
        "slide": 3,
        "checks": [
          {
            "check": "stale"
          }
        ]
      }
    ]
  }
}
```

**הבלוקים:** `base@1` ← `voice@1` ← `slide-designer@5`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `fix_only_flagged` | חזרו בדיוק 1 השקופיות שסומנו |
| ✔ | `content_on_slides` | הטקסט נמצא בכל 1 השקופיות שעוצבו |
| ✔ | `nothing_removed` | לא הוסר כלום |
| ✔ | `asset_slots_known` | 0 תמונות, כולן מהרשימה (נכסים שנשלחו: 0) |

טוקנים: 7120 קלט (2431 מהמטמון) · 377 פלט, מתוכם 50 חשיבה · finish_reason: `stop` · 6515ms

<details>
<summary>התשובה</summary>

```text
שורת היומן מצמידה את מספר המספרות המשלמות היום להגדרה שלו, ומתחת לקו מציגה את נקודת ההשוואה מתחילת הרבעון.
```

</details>
