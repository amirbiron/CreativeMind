/**
 * בדיקת דפדפן לבידוד הכיווני (src/bidi.mjs): הבידוד נועד לשמור על קטע לטיני או מספרי כיחידה אחת, ואסור לו לשנות את סדר הקריאה
 * שהדפדפן היה נותן לטקסט בלי בידוד. המקרה שהוביל לבדיקה: ‏"רבעון 4, 2025" בשלב 2. הבידוד חיבר את "4, 2025" לקטע אחד משמאל לימין,
 * והשנה הופיעה מימין למספר הרבעון. ה-Critic סימן את זה בכל שלושת הסבבים, והמעצב לא יכול היה לתקן, כי העטיפה נעשית בקוד שלנו.
 * הבדיקה משווה את מיקום כל מספר על המסך בין טקסט רגיל (בלי בידוד) לבין הפלט של textFragment, באותו CSS בסיסי של המצגות.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { chromium } from "../src/pw.mjs";
import { buildDocument } from "../src/document.mjs";
import { textFragment } from "../src/bidi.mjs";

// לכל מחרוזת: המספרים והמילים הלטיניות שסדרם על המסך נבדק
const CASES = [
  { text: "רבעון 4, 2025", tokens: ["4", "2025"] },
  { text: "שלבים 1, 2, 3 בתהליך", tokens: ["1", "2", "3"] },
  { text: "ב-2025 ו-2026", tokens: ["2025", "2026"] },
  { text: "ה־ARR עלה מ־390,000 ל־680,400", tokens: ["ARR", "390,000", "680,400"] },
  { text: "היעד: Q4 2026", tokens: ["Q4", "2026"] },
  { text: "חבילת 4G LTE חדשה", tokens: ["4G", "LTE"] },
];

function deckFor(cases) {
  const { document } = new JSDOM("").window;
  const rows = cases.map((c, i) => {
    const ours = document.createElement("p");
    ours.className = "ours";
    ours.setAttribute("data-case", String(i));
    ours.appendChild(textFragment(document, c.text));
    const native = document.createElement("p");
    native.className = "native";
    native.setAttribute("data-case", String(i));
    native.textContent = c.text;
    return native.outerHTML + ours.outerHTML;
  });
  return {
    tokens: { "--c-bg": "#ffffff", "--c-text": "#111111", "--f-display": "IBM Plex Sans Hebrew", "--f-text": "IBM Plex Sans Hebrew" },
    sharedCss: "p{margin:0 96px 8px;font-family:var(--f-text);font-size:40px;line-height:1.2}",
    slides: [{ id: "sl_b", html: `<section class="slide" data-slide="sl_b" dir="rtl">${rows.join("")}</section>`, css: "", extraCss: "" }],
  };
}

// מיקום x של כל מופע של מחרוזת בתוך אלמנט, דרך Range על צמתי הטקסט (עובד גם כשהמחרוזת בתוך <bdi>)
async function xOf(page, selector, tokens) {
  return page.evaluate(({ selector, tokens }) => {
    const el = document.querySelector(selector);
    const nodes = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
    const full = nodes.map((n) => n.data).join("");
    let from = 0;
    return tokens.map((tok) => {
      const at = full.indexOf(tok, from);
      if (at < 0) return null;
      from = at + tok.length;
      // ממפים את טווח התווים בטקסט המלא לצמתים ולמיקומים בתוכם
      let start = at, end = at + tok.length, acc = 0;
      const range = document.createRange();
      for (const n of nodes) {
        if (start >= acc && start <= acc + n.data.length) range.setStart(n, start - acc);
        if (end >= acc && end <= acc + n.data.length) { range.setEnd(n, end - acc); break; }
        acc += n.data.length;
      }
      return range.getBoundingClientRect().left;
    });
  }, { selector, tokens });
}

const order = (xs) => xs.map((x, i) => [x, i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i);

test("הבידוד לא משנה את סדר הקריאה של מספרים ומילים לטיניות לעומת טקסט רגיל", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.setContent(buildDocument(deckFor(CASES), { mode: "path1" }));
    for (const [i, c] of CASES.entries()) {
      const native = await xOf(page, `p.native[data-case="${i}"]`, c.tokens);
      const ours = await xOf(page, `p.ours[data-case="${i}"]`, c.tokens);
      assert.ok(!native.includes(null) && !ours.includes(null), `${c.text}: token not found`);
      // סדר מימין ← לשמאל: האינדקס של המחרוזת הימנית ביותר ראשון
      assert.deepEqual(order(ours), order(native), `${c.text}: native ${JSON.stringify(native)} ours ${JSON.stringify(ours)}`);
    }
  } finally {
    await browser.close();
  }
});
