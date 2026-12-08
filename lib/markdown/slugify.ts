/**
 * עוגן לכותרת, בסגנון GitHub, שמכיר אותיות בכל כתב ומסיר ניקוד.
 *
 * הועבר מ-CodeBot (`slugifyHeadingId` ב-webapp/templates/md_preview.html, commit 09b8055). ה-slugify שמגיע עם
 * markdown-it-anchor מקודד את הטקסט ב-`encodeURIComponent`, וכותרת עברית הופכת לרצף ארוך של אחוזים
 * (נבדק ב-markdown-it-anchor 10.1.0: `b.defaults.slugify` ב-dist/markdownItAnchor.mjs). הניקוד הוא סימן צירוף
 * (`\p{M}`), ולכן מ"כותרת עם ניקוד: שָׁלוֹם" נוצר `כותרת-עם-ניקוד-שלום` (מדריך ה-RTL, סעיף 9).
 *
 * עוגן שחוזר על עצמו מקבל `-1`, `-2` מ-markdown-it-anchor עצמו (`uniqueSlugStartIndex`), לפי ה-env של כל רינדור.
 */
export function slugifyHeadingId(rawText: string): string {
  const slug = (rawText || "")
    .toString()
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[​-‍﻿]/g, "")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}\s-]+/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "section";
}
