/**
 * כל קריאה למודל עוברת כאן (בריף 0): נשמרת לדיסק עם הקלט, הפלט, הטוקנים, הזמן והעלות, ונרשמת שורה ב-calls.jsonl —
 * גם כשהקריאה נכשלה או החזירה JSON לא תקין. שום קריאה לא "נעלמת".
 *
 * הפרמטרים הועתקו (לא יובאו) מ-lib/ai/model.ts בפרודקשן: המודל gpt-6.2-sol (או OPENAI_TEXT_MODEL), ‏reasoning_effort
 * "medium", ‏max_completion_tokens = אורך התשובה + 25,000 לחשיבה, ומצב JSON (lib/studio/response-format.ts).
 * המחירים הועתקו מ-lib/ai/cost.ts (מחירון 9.12.2026, דולר למיליון טוקנים).
 *
 * המפתח: OPENAI_API_KEY מהסביבה או מקובץ .env מקומי (לא נכנס ל-git). בסביבת הענן של הסשן ה-proxy מזריק את המפתח
 * ל-api.openai.com, ולכן כשאין מפתח נשלח ערך דמה — ה-proxy מחליף אותו.
 * ה-SDK לא קורא HTTPS_PROXY בעצמו (נמדד: 401 כשהבקשה יצאה ישירות), ולכן httpAgent לפי ה-README של openai 4.104.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import { HttpsProxyAgent } from "https-proxy-agent";

export const TEXT_MODEL = process.env.OPENAI_TEXT_MODEL || "gpt-6.2-sol";
export const IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.6-sunburst";
const REASONING_ALLOWANCE_TOKENS = 25_000;

const TEXT_PRICES = {
  "gpt-6.2-sol": { input: 2.0, cached: 0.1, cacheWrite: 2.5, output: 10.0, longAbove: 272_000, long: { input: 4.0, cached: 0.2, cacheWrite: 5.0, output: 15.0 } },
};
const IMAGE_PRICES = { "gpt-image-2.6-sunburst": { textInput: 5.0, imageInput: 8.0, imageOutput: 30.0 } };

function loadEnvKey() {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  const p = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", ".env");
  if (!fs.existsSync(p)) return null;
  const m = fs.readFileSync(p, "utf8").match(/^OPENAI_API_KEY=(.+)$/m);
  return m ? m[1].trim() : null;
}

let client = null;
export function ai() {
  if (!client) {
    client = new OpenAI({
      apiKey: loadEnvKey() || "sk-proxy-injected-placeholder",
      httpAgent: process.env.HTTPS_PROXY ? new HttpsProxyAgent(process.env.HTTPS_PROXY) : undefined,
      timeout: 15 * 60 * 1000,
      maxRetries: 0, // ניסיון חוזר רק כאן, כדי שכל ניסיון יירשם
    });
  }
  return client;
}

/** העלות בדולרים, או null כשאין מחיר או שימוש. ‏cache_write_tokens מוחזר גם ב-chat.completions (נמדד 13.12.2026) */
export function textCostUsd(model, usage) {
  const price = TEXT_PRICES[model];
  if (!price || !usage || typeof usage.prompt_tokens !== "number" || typeof usage.completion_tokens !== "number") return null;
  const cached = usage.prompt_tokens_details?.cached_tokens ?? 0;
  const written = usage.prompt_tokens_details?.cache_write_tokens ?? 0;
  const plain = usage.prompt_tokens - cached - written;
  if (plain < 0) return null;
  const p = usage.prompt_tokens > price.longAbove ? price.long : price;
  return (plain * p.input + cached * p.cached + written * p.cacheWrite + usage.completion_tokens * p.output) / 1e6;
}

/** מחליף תמונות base64 בקלט בהפניה (sha256 + אורך), כדי שהקובץ השמור יהיה קריא. התמונות עצמן נשמרות בתיקיית הפלט */
function redactImages(messages) {
  return JSON.parse(JSON.stringify(messages), (k, v) => {
    if (typeof v === "string" && v.startsWith("data:image/")) {
      return `[image ${v.slice(5, v.indexOf(";"))} sha256=${crypto.createHash("sha256").update(v).digest("hex").slice(0, 16)} chars=${v.length}]`;
    }
    return v;
  });
}

/**
 * קריאת טקסט (JSON) אחת. ‏meta: { role, arm, phase }. מחזיר { json, raw, record }. זורק אם אחרי ניסיון חוזר אחד אין JSON
 * תקין — אבל כל ניסיון כבר נרשם עם העלות שלו.
 */
export async function callJson({ outDir, meta, messages, answerTokens }) {
  const callsDir = path.join(outDir, "calls");
  fs.mkdirSync(callsDir, { recursive: true });
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}_${meta.role}_${meta.arm ?? "all"}_${meta.phase ?? ""}_a${attempt}`;
    const started = Date.now();
    const request = { model: TEXT_MODEL, reasoning_effort: "medium", max_completion_tokens: answerTokens + REASONING_ALLOWANCE_TOKENS, response_format: { type: "json_object" } };
    let completion = null, error = null;
    try {
      completion = await ai().chat.completions.create({ ...request, messages });
    } catch (e) {
      error = `${e?.status ?? ""} ${e?.message ?? String(e)}`.trim();
    }
    const ms = Date.now() - started;
    const content = completion?.choices?.[0]?.message?.content ?? null;
    let json = null, parseError = null;
    if (content) {
      try { json = JSON.parse(content); } catch (e) { parseError = e.message; }
    }
    const usage = completion?.usage ?? null;
    const record = {
      id, ts: new Date().toISOString(), ...meta, attempt, model: completion?.model ?? TEXT_MODEL, request_model: TEXT_MODEL,
      ms, prompt_tokens: usage?.prompt_tokens ?? null, completion_tokens: usage?.completion_tokens ?? null,
      reasoning_tokens: usage?.completion_tokens_details?.reasoning_tokens ?? null,
      cached_tokens: usage?.prompt_tokens_details?.cached_tokens ?? null,
      cache_write_tokens: usage?.prompt_tokens_details?.cache_write_tokens ?? null,
      cost_usd: completion ? textCostUsd(completion.model, usage) : 0,
      finish_reason: completion?.choices?.[0]?.finish_reason ?? null,
      ok: !!json, error: error ?? parseError ?? (content ? null : "empty content"),
      file: `calls/${id}.json`,
    };
    fs.writeFileSync(path.join(callsDir, `${id}.json`), JSON.stringify({ record, request, input: redactImages(messages), output: content, usage }, null, 1));
    fs.appendFileSync(path.join(outDir, "calls.jsonl"), JSON.stringify(record) + "\n");
    console.log(`[llm] ${meta.role}/${meta.arm ?? "-"}/${meta.phase ?? "-"} a${attempt}: ${ms}ms, in ${record.prompt_tokens} out ${record.completion_tokens} (reasoning ${record.reasoning_tokens}), $${record.cost_usd?.toFixed(4)} ${record.error ?? "ok"}`);
    if (json) return { json, raw: content, record };
    lastErr = record.error;
  }
  throw new Error(`model call failed twice: ${lastErr}`);
}

/** יצירת תמונה אחת, באותו גוף בקשה כמו בפרודקשן (lib/studio/image.ts, imageGenerationBody), ונרשמת באותו יומן */
export async function callImage({ outDir, meta, prompt, size = "1536x1024" }) {
  const callsDir = path.join(outDir, "calls");
  fs.mkdirSync(callsDir, { recursive: true });
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}_${meta.role}_${meta.slot}`;
  const body = { model: IMAGE_MODEL, prompt, size, n: 1, quality: "medium" };
  const started = Date.now();
  let res = null, error = null;
  try {
    res = await ai().post("/images/generations", { body });
  } catch (e) {
    error = `${e?.status ?? ""} ${e?.message ?? String(e)}`.trim();
  }
  const ms = Date.now() - started;
  const u = res?.usage;
  const price = IMAGE_PRICES[IMAGE_MODEL];
  const textIn = u?.input_tokens_details?.text_tokens ?? u?.input_tokens ?? 0;
  const imgIn = u?.input_tokens_details?.image_tokens ?? 0;
  const cost = u && price ? (textIn * price.textInput + imgIn * price.imageInput + (u.output_tokens ?? 0) * price.imageOutput) / 1e6 : null;
  const b64 = res?.data?.[0]?.b64_json ?? null;
  const record = { id, ts: new Date().toISOString(), ...meta, model: IMAGE_MODEL, ms, prompt_tokens: u?.input_tokens ?? null, completion_tokens: u?.output_tokens ?? null, cost_usd: cost, ok: !!b64, error: error ?? (b64 ? null : "no image"), file: `calls/${id}.json` };
  fs.writeFileSync(path.join(callsDir, `${id}.json`), JSON.stringify({ record, request: body, usage: u ?? null }, null, 1));
  fs.appendFileSync(path.join(outDir, "calls.jsonl"), JSON.stringify(record) + "\n");
  console.log(`[img] ${meta.slot}: ${ms}ms $${cost?.toFixed(4)} ${record.error ?? "ok"}`);
  if (!b64) throw new Error(`image generation failed: ${record.error}`);
  return { png: Buffer.from(b64, "base64"), record };
}
