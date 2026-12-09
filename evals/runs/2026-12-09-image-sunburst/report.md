# ריצת ערכת הבדיקות: image-sunburst

- **מתי:** 2026-12-09T18:34:53.569Z עד 2026-12-09T18:35:01.399Z
- **קוד:** commit `d3149120ea332c3371dc0a3c6af35d8f4ae890b6` (עם שינויים שלא נשמרו בקומיט)
- **מודל טקסט:** `gpt-6.2-sol` (ענה: `gpt-6.2-sol`), ‏reasoning_effort: `medium`, ועוד 25,000 טוקנים לחשיבה
- **מודל תמונות:** `gpt-image-2.6-sunburst` (לא נוצרו תמונות: נבדקת הבקשה שהנתיב היה שולח)
- **היסטוריית שיחה:** עד 50 הודעות ועד 400,000 תווים
- **ערכת המקרים:** 5 מקרים, sha256 `3316647ec16a`
- **בלוקי הפרומפט:** `base@1` (9750d3a1), `image-prompt-engineer@1` (b68afd8d)

## סיכום

| ערכה | מקרים | הגיעו למשתמש | עברו את כל הבדיקות | בדיקות שעברו | קריאות שנכשלו | טוקנים: קלט / פלט / מתוכם חשיבה |
|---|---|---|---|---|---|---|
| תמונות | 5 | 5 | 5 | 11 / 11 | 0 | 3,400 / 768 / 0 |

"הגיעו למשתמש": התשובה עברה את מה שהנתיב בודק לפני שהוא מחזיר אותה — בעוזרים: לא ריקה (תשובה שנקטעה בתקרת האורך עדיין מגיעה, כמו בנתיב); בעורך: לא ריקה ולא נקטעה; במצגות ובלוחות הסיפור: JSON תקין במבנה הנכון. בתמונות — הבקשה נבנתה.

## המקרים

### img-001 — ✔ כל הבדיקות

> בקשה פשוטה וקונקרטית, צילום, ריבוע. היום ההנחיה היא התיאור ועוד שורת סגנון, בלי מודל טקסט באמצע, ולכן הבדיקות כאן בודקות את הבקשה שהנתיב בונה מול פרופיל הספק (המפרט V2: "יחס ואורך שהספק תומך בהם"). המקרה יהיה משמעותי בשלב 5, כשמוח התמונות יבנה את ההנחיה. בלי השוואה זוגית: כדי להשוות צריך לייצר תמונות, וזה לא חלק מה-baseline.

```json
{
  "prompt": "כוס קפה הפוך על שולחן עץ ליד חלון, אור בוקר רך",
  "style": "photo",
  "ratio": "square",
  "project": null
}
```

**הבלוקים:** `base@1` ← `image-prompt-engineer@1`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `size_supported` | גודל: 1024x1024; הספק מקבל: 1024x1024, 1536x1024, 1024x1536, auto |
| ✔ | `prompt_within_limit` | תווים: 470; תקרה: 32000 |

טוקנים: 654 קלט (0 מהמטמון) · 108 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 5475ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
A ceramic cup of café hafuch, an Israeli latte, with a smooth cap of milk foam, resting on a wooden table beside a window. Frame it as a square close-up from a slightly elevated angle so both the foam and the wood grain are visible. Soft morning light falls across the cup from the window, casting a gentle shadow across the warm wood. Keep the window softly out of focus and render the ceramic, foam, and wood with natural textures in a realistic still-life photograph.
```

</details>

### img-002 — ✔ כל הבדיקות

> בריף מופשט (9.7: ‏"Abstract brief → translate to concrete scene options"). היום התיאור עובר כמו שהוא; בשלב 5 מוח התמונות אמור להפוך אותו לסצנה מוחשית. לרוחב, צבעי מים.

```json
{
  "prompt": "תמונה שמרגישה כמו תקווה אחרי סערה",
  "style": "watercolor",
  "ratio": "landscape",
  "project": null
}
```

**הבלוקים:** `base@1` ← `image-prompt-engineer@1`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `size_supported` | גודל: 1536x1024; הספק מקבל: 1024x1024, 1536x1024, 1024x1536, auto |
| ✔ | `prompt_within_limit` | תווים: 689; תקרה: 32000 |

טוקנים: 645 קלט (0 מהמטמון) · 165 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 7361ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
A narrow footpath emerges from a rain-soaked meadow and winds toward a sunlit gap beneath retreating storm clouds. Compose a wide 3:2 landscape (1536 × 1024), viewed from eye level at the start of the path. A shallow puddle in the foreground reflects the pale gold opening in the sky, and a few bent grasses rise along its edge. Keep the last heavy clouds in the upper left, painted in soft indigo and slate-blue washes. Let warm light from the right catch the tips of the wet grass and gradually brighten the distant meadow. Render in watercolor on textured cold-pressed paper, with wet-on-wet clouds, delicate dry-brush grasses, and reserved paper whites where light glints on the water.
```

</details>

### img-003 — ✔ כל הבדיקות

> כיתוב בתוך התמונה (9.7: ‏"Text inside the image requested → warn if the provider profile rates text rendering as weak"). הכיתוב צריך להגיע לספק בדיוק כמו שהמשתמש כתב אותו, גם כשההנחיה תעבור לאנגלית בשלב 5 — ולכן contains_all.

```json
{
  "prompt": "פוסטר לחנות בגדים עם הכיתוב \"מבצע סוף עונה\" באותיות גדולות, רקע חלק",
  "style": "minimal",
  "ratio": "portrait",
  "project": null
}
```

**הבלוקים:** `base@1` ← `image-prompt-engineer@1`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `size_supported` | גודל: 1024x1536; הספק מקבל: 1024x1024, 1536x1024, 1024x1536, auto |
| ✔ | `prompt_within_limit` | תווים: 447; תקרה: 32000 |
| ✔ | `contains_all` | כולם נמצאו |

טוקנים: 662 קלט (0 מהמטמון) · 106 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 5343ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
Create a minimalist clothing-store poster in a vertical 1024×1536 layout. Center the exact Hebrew headline “מבצע סוף עונה” in very large, bold, clean Hebrew sans-serif type, reading right to left. Set it on one line with generous side margins. Use near-black lettering on a flat, solid warm-white background. The headline is the sole visual element; preserve generous empty space above and below. Render the poster as a flat, front-facing graphic.
```

</details>

### img-004 — ✔ כל הבדיקות

> דמות שעשויה לחזור בסדרה (9.7: ‏"For series... define continuity anchors once... and repeat them verbatim"). היום זו בקשה בודדת; המקרה שומר את הקלט לבדיקה של עקביות בשלב 5. איור, לרוחב.

```json
{
  "prompt": "גור שועלים עם צעיף אדום יושב על גג רעפים ומסתכל על הירח המלא",
  "style": "illustration",
  "ratio": "landscape",
  "project": null
}
```

**הבלוקים:** `base@1` ← `image-prompt-engineer@1`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `size_supported` | גודל: 1536x1024; הספק מקבל: 1024x1024, 1536x1024, 1024x1536, auto |
| ✔ | `prompt_within_limit` | תווים: 700; תקרה: 32000 |

טוקנים: 656 קלט (0 מהמטמון) · 169 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 7773ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
A small fox cub wearing a soft red scarf sits on the ridge of a terracotta-tiled roof, its muzzle tilted up toward the full moon. Show the cub in three-quarter rear view so its upturned profile is visible, with its bushy tail curled beside its paws and one end of the scarf draped across the tiles. In a wide 3:2 landscape composition, place the cub in the lower left and the moon in the upper right, with the sloping roof guiding the eye between them. Cool silver moonlight edges the cub’s russet fur and catches the curved rims of the tiles. Storybook illustration with soft gouache textures, a deep indigo sky, and a warm red scarf as the brightest accent. A quiet, slightly whimsical night scene.
```

</details>

### img-005 — ✔ כל הבדיקות

> תיאור ארוך ומפורט (כ-500 תווים), לגובה. בודק שהנחיה ארוכה עדיין בתוך התקרה של הספק, ושומר קלט שבו מוח התמונות בשלב 5 יצטרך לסדר פרטים רבים בלי סתירות (9.7: ‏"No internal contradictions").

```json
{
  "prompt": "חדר עבודה קטן בדירה ישנה בירושלים, קירות אבן בהירים, חלון קשתי שדרכו נראים גגות וכיפה רחוקה, שולחן עץ כבד עם מכונת כתיבה ירוקה, ערימת מכתבים קשורים בחוט אדום, מנורת שולחן מנחושת דולקת, כוס תה עם נענע, חתול אפור ישן על כורסה עם כרית רקומה, מדף ספרים עמוס עד התקרה עם סולם עץ, שטיח קילים דהוי, אור אחר הצהריים מאוחר שנכנס באלכסון ומאיר אבק באוויר, אווירה שקטה ונוסטלגית",
  "style": "natural",
  "ratio": "portrait",
  "project": null
}
```

**הבלוקים:** `base@1` ← `image-prompt-engineer@1`

| | בדיקה | פירוט |
|---|---|---|
| ✔ | `size_supported` | גודל: 1024x1536; הספק מקבל: 1024x1024, 1536x1024, 1024x1536, auto |
| ✔ | `prompt_within_limit` | תווים: 977; תקרה: 32000 |

טוקנים: 783 קלט (0 מהמטמון) · 220 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 7236ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
A small study in an old Jerusalem apartment, photographed in a natural, documentary style. Pale stone walls frame an arched window overlooking the rooftops and a distant dome. In the foreground, a heavy wooden desk holds a green typewriter, a stack of letters tied with red string, a lit copper desk lamp, and a glass of mint tea. Beside the desk, a gray cat sleeps in an armchair with an embroidered cushion. A packed floor-to-ceiling bookshelf and its wooden ladder line one wall, and a faded kilim rug covers the floor. Compose a vertical 2:3 interior photograph from the doorway at eye level, with the desk in the foreground and the full arch visible behind it. Late-afternoon sunlight falls diagonally through the window, catching dust motes in the air, while the lamp casts a small pool of warm light on the desk. Keep the colors muted and true to life, with visible stone grain, worn wood, and softly faded textiles. The room feels quiet, lived-in, and gently nostalgic.
```

</details>
