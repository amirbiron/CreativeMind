/**
 * שלב 0 של Presentation Studio V2 (החלטה 3 של אמיר): ניסוי קטן בכרטיס ה-Art Director בלבד, בלי ליצור מצגות.
 *
 * השאלה: למה ה-Art Director חוזר על אותה פלטה (רקע קרם והדגשה חלודה) בכל מצגת, ומה משנה את זה. שני גורמים, בניסוי 2×2:
 *   - worlds: הנחיה שמחייבת לשקול שלושה עולמות חזותיים שונים במהות, ולא שלושה שמות למראה דומה (מחליפה את הסעיף הראשון ב-Defaults)
 *   - noExample: הסרת הדוגמה היחידה לקונספט בכרטיס, "מחברת שטח של חוקר" (חפץ של נייר), והשארת הכלל עצמו
 * כל גרסה רצה על שלושה תכנים בלי מותג (המשקיעים וההדרכה משלב 2, ו"אוטומציה בקלות" מה-Spike), שלוש פעמים, ופעם אחת על בית הקפה
 * (מסמך מותג מחייב): שם בודקים רק שההנחיה לא שוברת נאמנות למותג.
 * הקלט זהה תו בתו למה שנשלח בשלב 2 וב-Spike (artDirectorInput ו-artDirectorSystem, נבדק מול לוג הקריאות). מה שמשתנה הוא הכרטיס בלבד.
 * כל תוצאה נשמרת לדיסק, וריצה חוזרת משלימה רק מה שחסר. ניתוח: scripts/ad-test-report.mjs.
 * שימוש: node scripts/ad-test.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DECKS, artDirectorInput } from "../src/decks.mjs";
import { callJson } from "../src/llm.mjs";
import { artDirectorCard, artDirectorSystem, replaceOnce } from "../src/prompts.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = path.join(ROOT, "out", "ad-test");
const REPS = 3;
const CONCURRENCY = 4;

const WORLDS = {
  from: "- Before committing, consider at least three genuinely different concepts. Choose the one that fits the content and audience best AND is least predictable for this topic. Report the two runners-up in one line each.",
  to: "- Before committing, consider at least three concepts from substantively different visual worlds, not three names for the same look. Different worlds differ in material, medium or era, in palette family (background lightness and hue, accent hue) and in type character. If two of your concepts would share a background family and an accent hue, replace one of them. Choose the one that fits the content and audience best AND is least predictable for this topic. Report the two runners-up in one line each.",
};
const NO_EXAMPLE = {
  from: '- The concept is a metaphor or a world, not adjectives. "מחברת שטח של חוקר", not "מודרני ונקי".',
  to: "- The concept is a metaphor or a world, not adjectives.",
};

/** ארבע גרסאות הכרטיס. כל שינוי הוא החלפה מפורשת שחייבת להופיע בכרטיס פעם אחת בדיוק (replaceOnce) */
export const VARIANTS = {
  base: [],
  worlds: [WORLDS],
  noExample: [NO_EXAMPLE],
  both: [WORLDS, NO_EXAMPLE],
};
export function variantCard(name) {
  let card = artDirectorCard();
  for (const c of VARIANTS[name]) card = replaceOnce(card, c.from, c.to, `ad-test ${name}`);
  return card;
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const spike = readJson(path.join(ROOT, "content", "deck.json"));
/** התכנים: שלושה בלי מותג, ובית הקפה עם מסמך מותג */
export const CONTENTS = {
  investor: { cfg: DECKS.investor, deck: readJson(path.join(ROOT, "content", "full", "investor.json")), reps: REPS },
  training: { cfg: DECKS.training, deck: readJson(path.join(ROOT, "content", "full", "training.json")), reps: REPS },
  spike: { cfg: { audience: spike.audience }, deck: spike, reps: REPS },
  cafe: { cfg: DECKS.cafe, deck: readJson(path.join(ROOT, "content", "full", "cafe.json")), reps: 1 },
};

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  // הכרטיסים לתיעוד, כדי שאפשר יהיה לקרוא בדיוק מה כל גרסה קיבלה
  for (const v of Object.keys(VARIANTS)) {
    fs.mkdirSync(path.join(OUT, "cards"), { recursive: true });
    fs.writeFileSync(path.join(OUT, "cards", `${v}.txt`), variantCard(v) + "\n");
  }
  const jobs = [];
  for (const v of Object.keys(VARIANTS)) for (const [k, c] of Object.entries(CONTENTS)) for (let r = 1; r <= c.reps; r++) {
    const file = path.join(OUT, v, `${k}-r${r}.json`);
    if (fs.existsSync(file)) continue;
    jobs.push(async () => {
      const { json } = await callJson({
        outDir: OUT, meta: { role: "art-director", arm: k, phase: `${v}-r${r}` }, answerTokens: 5000,
        messages: [{ role: "system", content: artDirectorSystem(variantCard(v)) }, { role: "user", content: JSON.stringify(artDirectorInput(c.cfg, c.deck)) }],
      });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
    });
  }
  console.log(`jobs: ${jobs.length}`);
  // עד CONCURRENCY קריאות במקביל. קריאה שנכשלה (גם אחרי הניסיון החוזר של callJson) נרשמת בלוג, והשאר ממשיכות
  let next = 0, failed = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      try { await job(); } catch (e) { failed++; console.error("job failed:", e?.message ?? e); }
    }
  }));
  console.log(`done, failed: ${failed}`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
