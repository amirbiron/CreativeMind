// מכין את קובץ התוכן הקבוע של הניסוי: בדיקה מול הסכמה (Zod) והצמדת מזהים. רץ פעם אחת; כל הזרועות קוראות את content/deck.json
import fs from "node:fs";
import { DeckFile, assignIds, deckContentHash, slideContentHash } from "../src/content.mjs";

const out = new URL("../content/deck.json", import.meta.url);
if (fs.existsSync(out) && !process.argv.includes("--force")) {
  console.error("content/deck.json כבר קיים — המזהים קבועים לכל הניסוי. ‏--force כדי ליצור מחדש");
  process.exit(1);
}
const src = DeckFile.parse(JSON.parse(fs.readFileSync(new URL("../content/deck.source.json", import.meta.url), "utf8")));
const deck = assignIds(src);
DeckFile.parse(deck);
fs.writeFileSync(out, JSON.stringify(deck, null, 2) + "\n");
console.log("content_hash", deckContentHash(deck));
for (const s of deck.slides) console.log(s.id, slideContentHash(s).slice(0, 12), s.blocks.map((b) => `${b.type}:${b.id}`).join(" "));
