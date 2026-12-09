/*
 * הגבול בין הדפדפן לפרומפטים: אף קובץ שרץ בדפדפן ("use client") לא מגיע, בשרשרת הייבוא, לשכבת הפרומפטים
 * (lib/prompts). כל קוד שבונה הוראות מערכת מייבא משם — ולכן מה שלא מגיע לשם, לא מכניס פרומפט ל-JavaScript של הדף.
 *     npm test        (או: node --test "tests/prompts/*.test.ts")
 *
 * למה: משלב 3 הוראות המערכת כוללות את השכבות המשותפות (lib/prompts/layers), והמפרט הקודם (סעיף 9) קובע שלא חושפים
 * אותן למשתמש רגיל. הדף של המצגות
 * מייבא את lib/studio/presentation.ts, ועד שלב 3 ישבה שם הוראת המערכת; היא לא הגיעה ל-JavaScript של הדף רק כי ה-bundler
 * השמיט קבוע שלא בשימוש (נבדק בבנייה של 9.12.2026). הבדיקה הזו לא נשענת על ההשמטה: מה שהדפדפן מייבא לא מגיע לשכבת
 * הפרומפטים בכלל. ובבנייה בודקים גם את התוצאה עצמה — שהטקסט לא נמצא ב-.next/static.
 *
 * הפענוח של הייבוא פשוט בכוונה: import / export from / import() עם מחרוזת, ו-"@/" כשורש הריפו (tsconfig.json, ‏paths).
 * חבילות מ-node_modules לא נבדקות.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FORBIDDEN = join(ROOT, "lib", "prompts") + "/";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** "use client" כהוראה ראשונה בקובץ (אחרי הערות ורווחים) */
function isClient(code: string): boolean {
  const body = code.replace(/^(\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/))*\s*/, "");
  return /^["']use client["']/.test(body);
}

const SPECIFIER = /(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(ROOT, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** כל הקבצים שהקובץ מגיע אליהם בייבוא, עם הנתיב הראשון שמוביל לכל אחד */
function reachable(entry: string): Map<string, string[]> {
  const paths = new Map<string, string[]>([[entry, [entry]]]);
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift()!;
    const code = readFileSync(file, "utf8");
    for (const m of code.matchAll(SPECIFIER)) {
      const target = resolveImport(file, m[1] ?? m[2] ?? m[3]);
      if (target && !paths.has(target)) {
        paths.set(target, [...paths.get(file)!, target]);
        queue.push(target);
      }
    }
  }
  return paths;
}

const clientFiles = [...sourceFiles(join(ROOT, "app")), ...sourceFiles(join(ROOT, "components"))]
  .filter((f) => isClient(readFileSync(f, "utf8")));

test("יש קובצי דפדפן לבדוק (אחרת הבדיקה לא בודקת כלום)", () => {
  // הדפים העיקריים הם client components; אם המספר ירד לאפס, הזיהוי של "use client" נשבר
  assert.ok(clientFiles.length >= 8, `נמצאו רק ${clientFiles.length}`);
  assert.ok(clientFiles.some((f) => f.endsWith(join("app", "presentations", "page.tsx"))));
});

test("אף קובץ דפדפן לא מגיע לשכבת הפרומפטים (lib/prompts)", () => {
  const leaks: string[] = [];
  for (const file of clientFiles) {
    for (const [target, path] of reachable(file)) {
      if (target.startsWith(FORBIDDEN)) leaks.push(path.map((p) => relative(ROOT, p)).join(" ← "));
    }
  }
  assert.deepEqual(leaks, []);
});

test("הבדיקה עצמה תופסת דליפה: קובץ שרת שמייבא את השכבות כן מגיע ל-lib/prompts", () => {
  const route = join(ROOT, "app", "api", "presentations", "route.ts");
  assert.ok([...reachable(route).keys()].some((t) => t.startsWith(FORBIDDEN)), "הנתיב של המצגות אמור להגיע לשכבות דרך presentation-prompt.ts");
});

/**
 * סוכני היצירה (app/api/workflows) נשארים עם הפרומפטים שלהם, בלי שכבה משותפת, עד שלב 7 — השורה workflows בטבלה
 * (lib/prompts/roles.ts). **מחכה לאישור של אמיר**; אם יוחלט לחבר אותם, הבדיקה הזו נמחקת יחד עם ההחלטה.
 */
test("סוכני היצירה לא מגיעים לשכבת הפרומפטים", () => {
  const route = join(ROOT, "app", "api", "workflows", "route.ts");
  const reached = [...reachable(route).keys()].filter((t) => t.startsWith(FORBIDDEN)).map((t) => relative(ROOT, t));
  assert.deepEqual(reached, []);
});
