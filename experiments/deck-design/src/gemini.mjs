/**
 * קריאת טקסט (JSON) ל-Gemini, לניסוי ב-Gemini במקום GPT (out/ad-test-gemini/PLAN.md). אותו חוזה ואותו יומן כמו callJson
 * ב-src/llm.mjs, כדי שאותם סקריפטים, אותו סיכום עלויות ואותו שופט יעבדו על שני הספקים.
 *
 * מקורות (נבדקו 13.12.2026):
 * - הנתיב: ‏POST /v1beta/models/{model}:generateContent (aistudio.google.com/api-reference/generate-content).
 * - המפתח: הכותרת x-goog-api-key (aistudio.google.com/docs/api-key). המפתח לא נכנס לכתובת, ללוג או לשגיאה.
 * - גוף הבקשה: systemInstruction, ‏contents (role ו-parts/text), ‏generationConfig.responseMimeType, ‏maxOutputTokens,
 *   ‏thinkingConfig.thinkingLevel. אומתו מול ה-API: שדה לא מוכר מחזיר 400 ("Unknown name ... Cannot find field"), ולכן
 *   200 מאשר שהשדות קיימים. ‏thinkingLevel "minimal" מחזיר 400 ב-Gemini 4 (גם לפי aistudio.google.com/docs/thinking).
 * - maxOutputTokens כולל את טוקני החשיבה (docs/thinking: "including thought tokens").
 * - השימוש: usageMetadata — promptTokenCount, ‏cachedContentTokenCount, ‏candidatesTokenCount, ‏thoughtsTokenCount.
 * - המחירים, לפי aistudio.google.com/docs/pricing: דולר למיליון טוקנים; החשיבה מחויבת כפלט ("including thinking tokens").
 */
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { HttpsProxyAgent } from "https-proxy-agent";

const HOST = "generativelanguage.googleapis.com";
const PRICES = {
  "gemini-4-hydrogen": { input: 1.5, cached: 0.075, output: 7.5 },
  "gemini-4-neon": { input: 3.0, cached: 0.15, output: 15.0 },
};
// מקום לחשיבה מעבר לתשובה עצמה, כמו REASONING_ALLOWANCE_TOKENS ב-llm.mjs; התקרה של שני המודלים: 65,536 (models.list)
const THINKING_ALLOWANCE_TOKENS = 25_000;
const MAX_OUTPUT_LIMIT = 65_536;

/** העלות בדולרים, או null כשאין מחיר או שימוש */
export function geminiCostUsd(model, u) {
  const p = PRICES[model];
  if (!p || !u || typeof u.promptTokenCount !== "number") return null;
  const cached = u.cachedContentTokenCount ?? 0;
  const out = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
  return ((u.promptTokenCount - cached) * p.input + cached * p.cached + out * p.output) / 1e6;
}

/** הודעות בצורת OpenAI ← גוף בקשה של Gemini. רק טקסט: תוכן שאינו מחרוזת נזרק, ולא נשלח בשקט בצורה אחרת */
export function geminiBody(messages, maxOutputTokens, thinkingLevel) {
  const text = (m) => {
    if (typeof m.content !== "string") throw new Error(`gemini: only text content is supported (role ${m.role})`);
    return m.content;
  };
  const system = messages.filter((m) => m.role === "system").map(text).join("\n\n");
  const contents = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: text(m) }] }));
  return {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents,
    generationConfig: { responseMimeType: "application/json", maxOutputTokens, thinkingConfig: { thinkingLevel } },
  };
}

/** בקשת POST אחת דרך הפרוקסי של הסביבה. מחזיר { status, json }; כשל רשת נזרק */
function post(model, body) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: HOST, method: "POST", path: `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      headers: { "x-goog-api-key": key, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
      agent: process.env.HTTPS_PROXY ? new HttpsProxyAgent(process.env.HTTPS_PROXY) : undefined,
      timeout: 15 * 60 * 1000,
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try { json = JSON.parse(raw); } catch { /* json נשאר null: הקורא רושם את זה כשגיאה עם הסטטוס */ }
        resolve({ status: res.statusCode, json });
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end(payload);
  });
}

/**
 * כמו callJson: ‏meta { role, arm, phase }, מחזיר { json, raw, record }, ניסיון חוזר אחד, וכל ניסיון נרשם (calls/*.json ו-calls.jsonl)
 * עם העלות שלו. זורק אם אחרי שני ניסיונות אין JSON תקין.
 */
export async function callGeminiJson({ outDir, meta, messages, answerTokens, model, thinkingLevel = "medium" }) {
  const callsDir = path.join(outDir, "calls");
  fs.mkdirSync(callsDir, { recursive: true });
  const maxOutputTokens = Math.min(answerTokens + THINKING_ALLOWANCE_TOKENS, MAX_OUTPUT_LIMIT);
  const body = geminiBody(messages, maxOutputTokens, thinkingLevel);
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}_${meta.role}_${meta.arm ?? "all"}_${meta.phase ?? ""}_a${attempt}`;
    const started = Date.now();
    let res = null, error = null;
    try { res = await post(model, body); } catch (e) { error = e?.message ?? String(e); }
    const ms = Date.now() - started;
    const d = res?.json;
    const cand = Array.isArray(d?.candidates) ? d.candidates[0] : null;
    // החשיבה מגיעה כ-parts עם thought: true; התשובה היא שאר ה-parts
    const content = Array.isArray(cand?.content?.parts) ? cand.content.parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("") : null;
    let json = null, parseError = null;
    if (content) { try { json = JSON.parse(content); } catch (e) { parseError = e.message; } }
    const u = d?.usageMetadata ?? null;
    if (!error && res && res.status !== 200) error = `${res.status} ${d?.error?.message ?? "no body"}`.slice(0, 500);
    const record = {
      id, ts: new Date().toISOString(), ...meta, attempt, model: d?.modelVersion ?? model, request_model: model, provider: "gemini",
      ms, prompt_tokens: u?.promptTokenCount ?? null, completion_tokens: u ? (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) : null,
      reasoning_tokens: u?.thoughtsTokenCount ?? null, cached_tokens: u?.cachedContentTokenCount ?? null, cache_write_tokens: null,
      cost_usd: u ? geminiCostUsd(model, u) : 0, finish_reason: cand?.finishReason ?? null,
      ok: !!json && !error, error: error ?? parseError ?? (content ? null : "empty content"), file: `calls/${id}.json`,
    };
    fs.writeFileSync(path.join(callsDir, `${id}.json`), JSON.stringify({ record, request: { model, generationConfig: body.generationConfig }, input: messages, output: content, usage: u }, null, 1));
    fs.appendFileSync(path.join(outDir, "calls.jsonl"), JSON.stringify(record) + "\n");
    console.log(`[gemini] ${model} ${meta.role}/${meta.arm ?? "-"}/${meta.phase ?? "-"} a${attempt}: ${ms}ms, in ${record.prompt_tokens} out ${record.completion_tokens} (thinking ${record.reasoning_tokens}), $${record.cost_usd?.toFixed(4)} ${record.error ?? "ok"}`);
    if (record.ok) return { json, raw: content, record };
    lastErr = record.error;
  }
  throw new Error(`gemini call failed twice: ${lastErr}`);
}
