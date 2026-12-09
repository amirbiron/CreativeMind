# ריצת ערכת הבדיקות: stage5-image

- **מתי:** 2026-12-09T13:59:19.144Z עד 2026-12-09T13:59:27.472Z
- **קוד:** commit `b3049e9dea3b90137c82abdb43b6d09b97c2181e` (עם שינויים שלא נשמרו בקומיט)
- **מודל טקסט:** `gpt-6.2-sol` (ענה: `gpt-6.2-sol`), ‏reasoning_effort: `medium`, ועוד 25,000 טוקנים לחשיבה
- **מודל תמונות:** `gpt-image-1` (לא נוצרו תמונות: נבדקת הבקשה שהנתיב היה שולח)
- **היסטוריית שיחה:** עד 50 הודעות ועד 400,000 תווים
- **ערכת המקרים:** 5 מקרים, sha256 `e3647cceee8d`
- **בלוקי הפרומפט:** `base@1` (9750d3a1), `image-prompt-engineer@1` (b68afd8d)

## סיכום

| ערכה | מקרים | הגיעו למשתמש | עברו את כל הבדיקות | בדיקות שעברו | קריאות שנכשלו | טוקנים: קלט / פלט / מתוכם חשיבה |
|---|---|---|---|---|---|---|
| תמונות | 5 | 5 | 5 | 11 / 11 | 0 | 3,375 / 712 / 0 |

"הגיעו למשתמש": התשובה עברה את מה שהנתיב בודק לפני שהוא מחזיר אותה (JSON תקין, לא ריקה, לא נקטעה). בתמונות — הבקשה נבנתה.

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
| ✔ | `prompt_within_limit` | תווים: 526; תקרה: 32000 |

טוקנים: 649 קלט (0 מהמטמון) · 116 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 6611ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
A ceramic cup of cappuccino with a thin layer of milk foam rests on a wooden table beside a window. In the square frame, place the cup slightly off-center and photograph it from just above table height, angled down enough to show the foam. Soft morning light from the window grazes the rim and brings out the wood grain, casting a gentle shadow across the table. Keep the cup and nearby grain in sharp focus, with the window softly blurred. Realistic still-life photography with warm wood tones and natural, understated color.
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
| ✔ | `prompt_within_limit` | תווים: 655; תקרה: 32000 |

טוקנים: 640 קלט (0 מהמטמון) · 151 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 8240ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
A small green shoot rises beside a rain puddle on a cobblestone lane just after a storm. In a wide 3:2 landscape composition, place the shoot in the lower-left foreground and let the lane curve toward a break in the clouds over distant hills. A shaft of pale gold sunlight catches the shoot’s two leaves and reflects in the puddle. Paint in transparent watercolor on cold-pressed paper: soft, wet-on-wet washes of slate blue and lavender for the retreating clouds, crisp brushstrokes for the wet stones and fresh leaves, and a sliver of untouched paper where the sky opens. Let the cool shadows linger at the edges so the first warmth feels newly arrived.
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
| ✔ | `prompt_within_limit` | תווים: 378; תקרה: 32000 |
| ✔ | `contains_all` | כולם נמצאו |

טוקנים: 657 קלט (0 מהמטמון) · 93 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 5281ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
Design a minimalist end-of-season sale poster for a clothing store in a 1024 × 1536 portrait layout. Center the exact Hebrew headline “מבצע סוף עונה” on a single line, reading right to left, in oversized, bold black Hebrew sans-serif type. Use a flat, warm ivory background and generous margins. The headline is the only element on the poster; render it without quotation marks.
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
| ✔ | `prompt_within_limit` | תווים: 545; תקרה: 32000 |

טוקנים: 651 קלט (0 מהמטמון) · 135 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 6663ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
A young fox wearing a red scarf sits on the ridge of a clay-tiled roof, gazing up at a full moon. In a wide 3:2 landscape composition, place the fox in three-quarter rear view at the lower left and the moon high at the upper right. The roof ridge leads the eye toward the fox, and the scarf drapes across the curved tiles. Cool moonlight traces the fox’s ears and picks out the edges of the tiles. Use soft, painted textures and clean silhouettes, with russet fur and a bright red scarf against a deep indigo sky. A quiet storybook illustration.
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
| ✔ | `prompt_within_limit` | תווים: 942; תקרה: 32000 |

טוקנים: 778 קלט (0 מהמטמון) · 217 פלט, מתוכם 0 חשיבה · finish_reason: `stop` · 7236ms

<details>
<summary>ההנחיה שהייתה נשלחת לספק</summary>

```text
A naturalistic interior photograph of a small study in an old Jerusalem apartment, with pale stone walls and an arched window overlooking rooftops and a distant dome. Compose a vertical 1024x1536 image from the doorway at eye level, wide enough to show the faded kilim rug in the foreground and the ceiling-high bookshelf packed with books, with a wooden ladder leaning against it. Set a heavy wooden desk near the window, with a green typewriter, a stack of letters tied with red string, a lit copper desk lamp, and a cup of tea with fresh mint leaves. Beside the desk, a gray cat sleeps on an armchair with an embroidered cushion. Late-afternoon sunlight slants through the arch, catching dust motes above the desk and grazing the rough stone. The copper lamp casts a small pool of warm light over the letters. Render the worn wood, weathered stone, and faded rug in soft, true-to-life colors. The room feels quiet, lived-in, and nostalgic.
```

</details>
