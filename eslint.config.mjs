import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
});

// experiments/ — ניסויים מבודדים עם תלויות משלהם; לא חלק מהאפליקציה
export default [{ ignores: ["experiments/**"] }, ...compat.extends("next/core-web-vitals", "next/typescript")];
