import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";
import { globalIgnores } from "eslint/config";

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
});

// קבצים שלא אנחנו כותבים: הפלט של הבנייה (.next, ו-next-env.d.ts שהבנייה יוצרת — שניהם ב-.gitignore), והספרייה החיצונית
// שבריפו (public/vendor — dom-to-pptx, עם התיקונים שלנו מתועדים ב-README שלה). בלי זה, `npm run lint` אחרי build בודק גם אותם
// ומדווח עשרות שגיאות שאינן בקוד. אובייקט שיש בו רק ignores הוא התעלמות גלובלית (‏@eslint/config-array, ה-getter ignores).
const config = [
  globalIgnores([".next/**", "next-env.d.ts", "public/vendor/**"], "build output and vendored code"),
  ...compat.extends("next/core-web-vitals", "next/typescript"),
];

export default config;
