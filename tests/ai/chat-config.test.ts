/*
 * בדיקות להגדרות זיכרון השיחה ולבחירת ההיסטוריה שנשלחת למודל (lib/ai/chat-config.ts) — קוד טהור, בלי שרת.
 *     npm test        (או: node --test "tests/ai/*.test.ts")
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_HISTORY_MAX_CHARS, DEFAULT_HISTORY_MESSAGES, fitHistory, readChatConfig, type HistoryMessage,
} from "../../lib/ai/chat-config.ts";

test("הגדרות: בלי משתני סביבה — ברירות המחדל, בלי אזהרות", () => {
  const c = readChatConfig({});
  assert.equal(c.historyMessages, DEFAULT_HISTORY_MESSAGES);
  assert.equal(c.historyMaxChars, DEFAULT_HISTORY_MAX_CHARS);
  assert.deepEqual(c.warnings, []);
  assert.equal(DEFAULT_HISTORY_MESSAGES, 50);
});

test("הגדרות: ערך תקין נקרא, כולל רווחים מסביב ו-0 (בלי זיכרון)", () => {
  assert.equal(readChatConfig({ AI_CHAT_HISTORY_MESSAGES: "80" }).historyMessages, 80);
  assert.equal(readChatConfig({ AI_CHAT_HISTORY_MESSAGES: " 30 " }).historyMessages, 30);
  assert.equal(readChatConfig({ AI_CHAT_HISTORY_MESSAGES: "0" }).historyMessages, 0);
  assert.equal(readChatConfig({ AI_CHAT_HISTORY_MAX_CHARS: "120000" }).historyMaxChars, 120000);
  assert.equal(readChatConfig({ AI_CHAT_HISTORY_MESSAGES: "" }).historyMessages, DEFAULT_HISTORY_MESSAGES);
});

test("הגדרות: ערך לא תקין — ברירת המחדל ואזהרה, בלי לזרוק", () => {
  for (const bad of ["abc", "-5", "12.5", "1e3", "50 הודעות"]) {
    const c = readChatConfig({ AI_CHAT_HISTORY_MESSAGES: bad });
    assert.equal(c.historyMessages, DEFAULT_HISTORY_MESSAGES, bad);
    assert.equal(c.warnings.length, 1, bad);
    assert.match(c.warnings[0], /AI_CHAT_HISTORY_MESSAGES/);
  }
  const tooBig = readChatConfig({ AI_CHAT_HISTORY_MESSAGES: "5000", AI_CHAT_HISTORY_MAX_CHARS: "99999999" });
  assert.equal(tooBig.historyMessages, DEFAULT_HISTORY_MESSAGES);
  assert.equal(tooBig.historyMaxChars, DEFAULT_HISTORY_MAX_CHARS);
  assert.equal(tooBig.warnings.length, 2);
});

const msg = (role: "user" | "assistant", content: string): HistoryMessage => ({ role, content });

test("היסטוריה: תקרת הודעות — האחרונות בלבד, מהישנה לחדשה", () => {
  const newestFirst = [msg("assistant", "ת3"), msg("user", "ש3"), msg("assistant", "ת2"), msg("user", "ש2"), msg("assistant", "ת1"), msg("user", "ש1")];
  assert.deepEqual(fitHistory(newestFirst, 4, 1000).map((m) => m.content), ["ש2", "ת2", "ש3", "ת3"]);
  assert.deepEqual(fitHistory(newestFirst, 50, 1000).map((m) => m.content), ["ש1", "ת1", "ש2", "ת2", "ש3", "ת3"]);
  assert.deepEqual(fitHistory(newestFirst, 0, 1000), []);
  assert.deepEqual(fitHistory([], 50, 1000), []);
});

test("היסטוריה: תקרת תווים — נעצרים בהודעה שלא נכנסת, בלי לדלג אליה מעבר", () => {
  const newestFirst = [msg("assistant", "a".repeat(10)), msg("user", "b".repeat(100)), msg("assistant", "c".repeat(5))];
  // 10 נכנסים; 100 לא — ולכן גם ה-5 הישנים יותר לא נשלחים (אחרת היה חור באמצע השיחה)
  assert.deepEqual(fitHistory(newestFirst, 50, 50).map((m) => m.content.length), [10]);
  // בדיוק על התקרה — נכנס
  assert.deepEqual(fitHistory(newestFirst, 50, 110).map((m) => m.content.length), [100, 10]);
  assert.deepEqual(fitHistory(newestFirst, 50, 0), []);
});

test("היסטוריה: תווים נספרים כנקודות קוד — אמוג'י הוא תו אחד", () => {
  const newestFirst = [msg("user", "😀".repeat(3))];
  assert.equal("😀".repeat(3).length, 6);
  assert.deepEqual(fitHistory(newestFirst, 50, 3).length, 1);
  assert.deepEqual(fitHistory(newestFirst, 50, 2).length, 0);
});
