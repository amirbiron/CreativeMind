/**
 * הגופנים העבריים שה-Art Director בוחר מהם (Presentation Studio V2, שלב 2ב). הרשימה, המשקלים שמוגשים והאופי של כל גופן — מהניסוי:
 * fonts/verification.json ו-src/fonts.mjs בענף claude/presentation-v2-ad-test (כל 16 הגופנים עברו שם את האימות: חבילת @fontsource עם
 * תת-קבוצה עברית). הקבצים עצמם — בחבילות @fontsource שבתלויות (package.json); ההצגה בדפדפן (שלב 3) והייצוא (שלב 4) טוענים מהן.
 *
 * קוד טהור בלי תלויות: הניקוי בשרת (sanitize.ts) בודק מולו את font-family, וההקשר של ה-Art Director נבנה ממנו.
 */

export type DesignFont = { family: string; dir: string; weights: readonly number[]; character_he: string };

export const DESIGN_FONTS: readonly DesignFont[] = [
  { family: "Alef", dir: "alef", weights: [400, 700], character_he: "פשוט" },
  { family: "Amatic SC", dir: "amatic-sc", weights: [400, 700], character_he: "כתב-יד" },
  { family: "Assistant", dir: "assistant", weights: [200, 300, 400, 500, 600, 700, 800], character_he: "שימושי" },
  { family: "Bellefair", dir: "bellefair", weights: [400], character_he: "אלגנטי" },
  { family: "David Libre", dir: "david-libre", weights: [400, 500, 700], character_he: "מסורתי" },
  { family: "Frank Ruhl Libre", dir: "frank-ruhl-libre", weights: [300, 400, 500, 600, 700, 800, 900], character_he: "ספרותי" },
  { family: "Heebo", dir: "heebo", weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], character_he: "נקי" },
  { family: "IBM Plex Sans Hebrew", dir: "ibm-plex-sans-hebrew", weights: [100, 200, 300, 400, 500, 600, 700], character_he: "טכני" },
  { family: "Karantina", dir: "karantina", weights: [300, 400, 700], character_he: "דחוס" },
  { family: "Miriam Libre", dir: "miriam-libre", weights: [400, 500, 600, 700], character_he: "גאומטרי" },
  { family: "Noto Sans Hebrew", dir: "noto-sans-hebrew", weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], character_he: "ניטרלי" },
  { family: "Noto Serif Hebrew", dir: "noto-serif-hebrew", weights: [100, 200, 300, 400, 500, 600, 700, 800, 900], character_he: "רשמי" },
  { family: "Rubik", dir: "rubik", weights: [300, 400, 500, 600, 700, 800, 900], character_he: "רך" },
  { family: "Secular One", dir: "secular-one", weights: [400], character_he: "חזק" },
  { family: "Suez One", dir: "suez-one", weights: [400], character_he: "דרמטי" },
  { family: "Varela Round", dir: "varela-round", weights: [400], character_he: "עגול" },
];

export const FONT_FAMILIES: ReadonlySet<string> = new Set(DESIGN_FONTS.map((f) => f.family));

/** הרשימה כפי שהיא נכנסת להקשר של ה-Art Director — כמו fontListForModel בניסוי */
export function fontListForModel(): { family: string; character_he: string; weights: readonly number[] }[] {
  return DESIGN_FONTS.map((f) => ({ family: f.family, character_he: f.character_he, weights: f.weights }));
}
