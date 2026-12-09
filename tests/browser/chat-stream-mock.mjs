/*
 * תשובה מדומה של העוזר בפורמט של הנתיב האמיתי: זרם NDJSON לפי חוזה האירועים (lib/ai/chat-events.ts) — started,
 * ‏status, הטקסט, ו-completed עם שתי ההודעות שנשמרו. בשביל בדיקות הדפדפן שמדמות את ה-API ב-Playwright: route.fulfill
 * שולח את כל הגוף בבת אחת, ולכן כאן נבדק הפענוח וההצגה של התשובה הסופית; ההצגה בזמן אמת, חתיכה אחרי חתיכה, נבדקת
 * מול הנתיב האמיתי ב-tests/browser/chat-stream.browser.mjs.
 */
export function fulfillChatStream(route, pair) {
  const saved = pair.map((m) => ({ created_at: "2026-12-09T00:00:00Z", ...m }));
  const events = [
    { type: "started", conversationId: "c" },
    { type: "status", code: "thinking" },
    { type: "text_delta", text: saved[1].content },
    { type: "completed", messages: saved },
  ];
  return route.fulfill({ status: 200, contentType: "application/x-ndjson; charset=utf-8", body: events.map((e) => JSON.stringify(e) + "\n").join("") });
}
