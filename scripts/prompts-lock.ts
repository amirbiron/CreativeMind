/*
 * מוסיף לקובץ הנעילה (lib/prompts/versions.lock.json) את הבלוקים החדשים שבקוד — רק חדשים. בלוק שכבר רשום לא משתנה
 * לעולם, גם אם הטקסט שלו בקוד השתנה: אז הסקריפט נכשל, כי זו עריכה של גרסה שפורסמה, וצריך גרסה חדשה.
 *     npm run prompts:lock
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { lockProblems, withNewBlocks, type VersionLock } from "../lib/prompts/lock.ts";
import { PROMPT_BLOCKS } from "../lib/prompts/registry.ts";

const FILE = fileURLToPath(new URL("../lib/prompts/versions.lock.json", import.meta.url));
const lock = JSON.parse(readFileSync(FILE, "utf8")) as VersionLock;
const { lock: next, added } = withNewBlocks(PROMPT_BLOCKS, lock);
const problems = lockProblems(PROMPT_BLOCKS, next);
if (problems.length) {
  console.error("לא נכתב — יש בלוקים ששונו בלי גרסה חדשה:\n" + problems.map((p) => "  " + p).join("\n"));
  process.exit(1);
}
writeFileSync(FILE, JSON.stringify(next, null, 2) + "\n");
console.log(added.length ? `נוספו: ${added.join(", ")}` : "אין בלוקים חדשים");
