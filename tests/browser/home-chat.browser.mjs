/*
 * מדידה בדפדפן של העוזר בעמוד הבית — העמוד האמיתי (/), עם API מדומה ב-Playwright שמחזיק את השיחות בזיכרון.
 * בודק את מה שהמשתמש עושה: שליחה ראשונה שפותחת שיחה, המשך באותה שיחה, בחירת כלי, מעבר לשיחה מהרשימה,
 * "יצירה חדשה", שגיאה וניסיון חוזר, ומשתמש שלא מחובר. הטענות נבדקות לפי מה שמוצג על המסך ולפי הבקשות שיצאו.
 *
 * הרצה (דורש Playwright ו-Chromium; בסשנים בענן הם מותקנים מראש):
 *     npm run build && npx next start -p 3100
 *     node tests/browser/home-chat.browser.mjs            # או BASE=http://127.0.0.1:PORT
 */
import { createRequire } from "node:module";
import { fulfillChatStream } from "./chat-stream-mock.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const SHOT = process.env.SHOT; // נתיב לצילום מסך (אופציונלי)
const ok = (cond, msg) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  -", msg); };

function mockApi(page, { signedIn = true } = {}) {
  const state = {
    conversations: [{ id: "c-old", title: "שיחה ישנה", updated_at: "2026-12-01T10:00:00Z" }],
    messages: { "c-old": [
      { id: "o1", role: "user", content: "שאלה מהשיחה הישנה" },
      { id: "o2", role: "assistant", content: "תשובה מהשיחה הישנה" },
    ] },
    requests: [],
    failNextSend: false,
    sendDelay: 0,
  };
  let n = 0;   // מזהי הודעות
  let convN = 0; // מזהי שיחות
  const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    state.requests.push({ method, path, body });
    if (path === "/api/account") return json(route, 200, signedIn ? { email: "a@x" } : {});
    if (path === "/api/projects") return json(route, 200, { projects: [] });
    if (!signedIn) return json(route, 401, { error: "יש להתחבר כדי לשוחח עם העוזר." });
    if (path === "/api/conversations" && method === "GET") {
      return json(route, 200, { conversations: [...state.conversations].sort((a, b) => b.updated_at.localeCompare(a.updated_at)) });
    }
    if (path === "/api/conversations" && method === "POST") {
      const c = { id: `c-new-${++convN}`, title: "שיחה חדשה", updated_at: new Date().toISOString() };
      state.conversations.push(c);
      state.messages[c.id] = [];
      return json(route, 200, { conversation: c });
    }
    const m = /^\/api\/conversations\/([^/]+)$/.exec(path);
    if (m && method === "GET") return json(route, 200, { messages: state.messages[m[1]] });
    if (m && method === "POST") {
      if (state.sendDelay) await new Promise((r) => setTimeout(r, state.sendDelay));
      if (state.failNextSend) { state.failNextSend = false; return json(route, 502, { error: "העוזר לא הצליח לענות כרגע. נסו שוב בעוד רגע." }); }
      const conv = state.conversations.find((c) => c.id === m[1]);
      const list = state.messages[m[1]];
      if (!list.length) conv.title = body.prompt.slice(0, 80);
      conv.updated_at = new Date().toISOString();
      const pair = [
        { id: `u${++n}`, role: "user", content: body.prompt },
        { id: `a${++n}`, role: "assistant", content: `תשובה ל: ${body.prompt}` },
      ];
      list.push(...pair);
      return fulfillChatStream(route, pair);
    }
    return json(route, 404, { error: "לא נמצא" });
  });
  return state;
}

const thread = (page) => page.locator('[aria-label="השיחה"] article').evaluateAll((els) =>
  els.map((e) => [e.querySelector("p").textContent.trim(), e.querySelectorAll("p")[1].textContent]));
const sidebarItems = (page) => page.locator("aside nav button[aria-current], aside nav button:has(svg.lucide-message-circle)").evaluateAll((els) =>
  els.map((e) => ({ title: e.textContent.trim(), current: e.getAttribute("aria-current") === "true" })));
const sends = (state) => state.requests.filter((r) => r.method === "POST");

const browser = await chromium.launch();
try {
  // --- משתמש מחובר ---
  const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  const state = mockApi(page);
  await page.goto(BASE + "/");
  await page.getByText("שיחות אחרונות").waitFor();
  ok((await sidebarItems(page)).some((i) => i.title === "שיחה ישנה"), "הרשימה בסרגל הצד מציגה את השיחות מהשרת");

  // שליחה ראשונה: נפתחת שיחה, ואז נשלחת ההודעה
  state.sendDelay = 400;
  await page.getByLabel("תיאור הרעיון").fill("כתוב שיר על הים");
  await page.getByRole("button", { name: /מתחילים ליצור/ }).click();
  await page.getByText("העוזר חושב...").waitFor();
  ok((await thread(page)).some(([who, text]) => who === "אני" && text === "כתוב שיר על הים"), "בזמן ההמתנה ההודעה שנשלחה כבר מוצגת בשרשור");
  ok(await page.getByRole("button", { name: /יוצרים/ }).isDisabled(), "בזמן השליחה הכפתור נעול");
  ok(await page.getByRole("button", { name: "שיחה ישנה" }).isDisabled(), "בזמן השליחה אי אפשר לעבור שיחה");
  await page.getByText("תשובה ל: כתוב שיר על הים").waitFor();
  state.sendDelay = 0;
  let posts = sends(state);
  ok(posts.length === 2 && posts[0].path === "/api/conversations" && posts[1].path === "/api/conversations/c-new-1",
    "שליחה ראשונה: קודם נפתחת שיחה, ואז ההודעה נשלחת אליה");
  ok(JSON.stringify(posts[1].body) === JSON.stringify({ prompt: "כתוב שיר על הים", task: "chat", profile: null }), "גוף הבקשה: ההודעה, הכלי, ופרופיל אוטומטי (null)");
  ok(JSON.stringify(await thread(page)) === JSON.stringify([["אני", "כתוב שיר על הים"], ["העוזר", "תשובה ל: כתוב שיר על הים"]]),
    "השרשור: השאלה ואחריה התשובה");
  ok(await page.getByLabel("תיאור הרעיון").inputValue() === "", "תיבת הטקסט התרוקנה אחרי השליחה");
  await page.waitForFunction(() => [...document.querySelectorAll("aside nav button")].some((b) => b.textContent.includes("כתוב שיר על הים") && b.getAttribute("aria-current") === "true"));
  ok(true, "השיחה החדשה מופיעה ברשימה, בשם ההודעה הראשונה, ומסומנת כפעילה");

  // המשך באותה שיחה, עם כלי "כתיבה חכמה"
  await page.getByRole("button", { name: "כתיבה חכמה" }).first().click();
  await page.getByLabel("תיאור הרעיון").fill("עכשיו בחרוזים");
  await page.getByRole("button", { name: /שליחה/ }).click();
  await page.getByText("תשובה ל: עכשיו בחרוזים").waitFor();
  posts = sends(state);
  ok(posts.length === 3 && posts[2].path === "/api/conversations/c-new-1", "הודעה שנייה נכנסת לאותה שיחה, בלי לפתוח חדשה");
  ok(posts[2].body.task === "writing", "הכלי שנבחר נשלח (writing)");
  ok((await thread(page)).length === 4, "בשרשור ארבע הודעות");

  // תגית הפרופיל: הבחירה נשלחת עם ההודעה הבאה
  await page.getByLabel("פרופיל עבודה").selectOption("critique");
  await page.getByLabel("תיאור הרעיון").fill("מה דעתך על השיר?");
  await page.getByRole("button", { name: /שליחה/ }).click();
  await page.getByText("תשובה ל: מה דעתך על השיר?").waitFor();
  posts = sends(state);
  ok(posts.at(-1).body.profile === "critique", "הפרופיל שנבחר בתגית נשלח (critique)");
  await page.getByLabel("פרופיל עבודה").selectOption("auto");
  await page.getByLabel("תיאור הרעיון").fill("");

  // טיוטה שנכתבה בזמן ההמתנה לתשובה לא נמחקת כשהתשובה מגיעה
  state.sendDelay = 500;
  await page.getByLabel("תיאור הרעיון").fill("שאלה שלישית");
  await page.getByRole("button", { name: /שליחה/ }).click();
  await page.getByText("העוזר חושב...").waitFor();
  await page.getByLabel("תיאור הרעיון").fill("טיוטה שנכתבה בזמן ההמתנה");
  await page.getByText("תשובה ל: שאלה שלישית").waitFor();
  state.sendDelay = 0;
  ok(await page.getByLabel("תיאור הרעיון").inputValue() === "טיוטה שנכתבה בזמן ההמתנה", "טיוטה חדשה שנכתבה בזמן ההמתנה נשארת בתיבה");
  ok(sends(state).at(-1).body.prompt === "שאלה שלישית", "נשלח הטקסט שהיה בתיבה בזמן הלחיצה");
  await page.getByLabel("תיאור הרעיון").fill("");

  // מעבר לשיחה מהרשימה
  await page.getByRole("button", { name: "שיחה ישנה" }).click();
  await page.getByText("תשובה מהשיחה הישנה").waitFor();
  ok(JSON.stringify(await thread(page)) === JSON.stringify([["אני", "שאלה מהשיחה הישנה"], ["העוזר", "תשובה מהשיחה הישנה"]]),
    "בחירה ברשימה טוענת את השיחה ומחליפה את השרשור");
  ok((await sidebarItems(page)).find((i) => i.title === "שיחה ישנה")?.current === true, "השיחה שנבחרה מסומנת כפעילה");

  // שגיאה בשליחה, וניסיון חוזר נכנס לאותה שיחה
  await page.getByRole("button", { name: /יצירה חדשה/ }).click();
  ok((await page.locator('[aria-label="השיחה"]').count()) === 0, "יצירה חדשה מנקה את השרשור");
  state.failNextSend = true;
  await page.getByLabel("תיאור הרעיון").fill("ניסיון");
  await page.getByRole("button", { name: /מתחילים ליצור/ }).click();
  await page.getByText("העוזר לא הצליח לענות כרגע").waitFor();
  ok(await page.getByLabel("תיאור הרעיון").inputValue() === "ניסיון", "אחרי שגיאה ההודעה נשארת בתיבה");
  await page.getByRole("button", { name: /מתחילים ליצור/ }).click();
  await page.getByText("תשובה ל: ניסיון").waitFor();
  posts = sends(state);
  const created = posts.filter((p) => p.path === "/api/conversations");
  ok(created.length === 2 && posts.at(-1).path === posts.at(-2).path && posts.at(-1).path === "/api/conversations/c-new-2",
    "אחרי שגיאה, הניסיון החוזר נשלח לשיחה שכבר נפתחה, בלי לפתוח עוד אחת");
  // מחכים שאנימציית הכניסה (mk-pop) תסתיים, כדי שהצילום יראה את המצב הסופי
  if (SHOT) { await page.waitForTimeout(800); await page.screenshot({ path: SHOT, fullPage: false }); }
  await page.close();

  // --- משתמש שלא מחובר ---
  const anon = await browser.newPage({ viewport: { width: 1366, height: 1024 } });
  mockApi(anon, { signedIn: false });
  await anon.goto(BASE + "/");
  await anon.getByRole("link", { name: "כניסה" }).waitFor();
  ok((await anon.getByText("שיחות אחרונות").count()) === 0, "משתמש שלא מחובר לא רואה רשימת שיחות");
  await anon.getByLabel("תיאור הרעיון").fill("שלום");
  await anon.getByRole("button", { name: /מתחילים ליצור/ }).click();
  await anon.getByText("יש להתחבר כדי לשוחח עם העוזר.").waitFor();
  ok(true, "שליחה בלי חיבור מציגה את הודעת ההתחברות מהשרת");
  await anon.close();
} finally {
  await browser.close();
}
