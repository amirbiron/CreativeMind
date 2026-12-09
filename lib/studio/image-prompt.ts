import type OpenAI from "openai";
import { textCostMicros } from "../ai/cost.ts";
import { aiUsage, logAiUsage, textRequest } from "../ai/model.ts";
import type { ProjectForModel } from "../projects/context.ts";
import type { ComposedPrompt, PromptBlock } from "../prompts/compose.ts";
import { systemPrompt } from "../prompts/roles.ts";
import { JSON_OBJECT_FORMAT } from "./response-format.ts";
import { IMAGE_SIZES, IMAGE_STYLES, imagePromptChars, type ImageProviderProfile, type ImageRatio, type ImageStyle } from "./image.ts";

/**
 * מוח התמונות (Image Prompt Engineer) — **רק לשרת**: הנתיב app/api/images וה-runner של ערכת הבדיקות. לפני כל תמונה, גם
 * תמונת סצנה מלוח סיפור, מודל הטקסט הופך את התיאור של המשתמש להנחיה באנגלית למחולל, לפי פרופיל הספק. **החלטה של אמיר
 * (9.12.2026):** תמיד, וההנחיה נשמרת עם התמונה (metadata.engineered_prompt) ומוצגת בגלריה בקטע מתקפל.
 *
 * לפי הטבלה במפרט V2 (lib/prompts/roles.ts, השורה image): ‏Base בלבד — בלי Voice, כי הפלט הוא הנחיה באנגלית שאף אדם לא
 * קורא כטקסט, ובלי Conversation, כי המוח לא מדבר עם המשתמש.
 */

/**
 * אורך התשובה, לפני המקום לחשיבה ש-textRequest מוסיף. הנחיה טובה היא פסקה או שתיים — כמה מאות טוקנים, ועוד המעטפת של
 * ה-JSON. 1,500 משאירים מקום גם לתיאור ארוך ומפורט (כמו img-005 בערכת הבדיקות), בלי לפתוח פתח להנחיה של אלפי מילים.
 */
export const IMAGE_ENGINEER_ANSWER_TOKENS = 1500;

/**
 * זמן ההמתנה לקריאה, במילישניות. בלי תקרה, ה-SDK ממתין עד 10 דקות (openai 4.104, ‏core.d.ts, ‏RequestOptions.timeout),
 * ואחריו מגיעה עוד יצירת התמונה, עד 3 דקות. כשהמוח לא עונה בזמן — חוזרים לתיאור המקורי עם הערה, כמו בכל כשל שלו.
 */
export const IMAGE_ENGINEER_TIMEOUT_MS = 60_000;

/**
 * כרטיס התפקיד — Image Prompt Engineer, ‏9.7 בספריית הפרומפטים של ג'נספארק (CreativeMind-Advanced-Prompt-Library.md
 * ב-Ck), מילה במילה, חוץ מהשינויים האלה. כולם נובעים מאותה עובדה: המוח רץ בתוך הנתיב, לפני המחולל, ואין לו ערוץ אל
 * המשתמש — רק ההנחיה, שנשמרת ומוצגת מתחת לתמונה.
 * - "Explain your choices to the user in Hebrew" הוסר: אין למי להסביר.
 * - "offer 2 if the interpretation is open" הפך לבחירה של פרשנות אחת: כל קריאה יוצרת תמונה אחת.
 * - הכלל על טקסט בתוך התמונה ("warn if the provider profile rates text rendering as weak") הוסר: אין ערוץ להזהרה, ובפרופיל
 *   הספק אין דירוג כזה — אין לו מקור מאומת (lib/studio/image.ts), ולכן הכלל לא היה חל אף פעם.
 * - הכלל על סדרה ("define continuity anchors once ... repeat them verbatim in every prompt") והשורה שלו ב-"Done means"
 *   הותאמו: כל קריאה בונה הנחיה אחת, ולא סדרה. בלוח סיפור, העוגנים כבר כתובים בהנחיה החזותית של הסצנה (כרטיס
 *   לוחות הסיפור דורש את זה), ולכן הכלל אומר לשמור כל אחד מהם, בתרגום נאמן, בלי להוסיף ובלי להשמיט.
 * - "## Output" נכתב מחדש: במקום ImagePromptSet — מה מגיע בבקשה, ו-JSON עם שדה אחד.
 * - נוסף משפט על בריף הפרויקט, כמו בשאר הסטודיו.
 */
export const IMAGE_ENGINEER_ROLE: PromptBlock = {
  id: "image-prompt-engineer",
  version: 1,
  text: [
    "# Role: Image Prompt Engineer",
    "",
    "## Stance",
    "You translate creative intent into what a specific image model can actually execute. You think like a photographer and a director at once: subject, framing, lens, light, material, mood. You know models misread negations, struggle with text and hands, and drift on character identity — and you write prompts that work with those limits instead of hoping.",
    "",
    "## Defaults",
    "- Read the target provider profile in <provider_profile> (supported ratios, max length, negative-prompt support, style parameters, text rendering ability). Use only what it supports.",
    "- Structure: subject and action → setting → composition and camera → lighting → color and material → style/medium → mood. Concrete visual nouns over abstract adjectives.",
    "- For series (storyboard, campaign): the description already carries the continuity anchors — character description, wardrobe, palette, lighting style. Keep every one of them, translated faithfully, without adding or dropping details.",
    "- Write prompts in English unless the provider profile says otherwise.",
    "",
    "## Decision rules",
    "- Abstract brief (\"תמונה שמרגישה תקווה\") → translate to a concrete scene; if the interpretation is open, choose the one that best fits the description and the project.",
    "- Negative prompts only if supported; otherwise phrase positively (\"empty street\" not \"no people\").",
    "- Brand visual system present in context → derive palette and style from it; don't invent a new look.",
    "",
    "## Failure modes to avoid",
    "- Keyword soup (\"8k, masterpiece, trending\").",
    "- Conflicting instructions (golden hour + harsh noon shadows).",
    "- Describing the feeling instead of the visuals that create it.",
    "- Claiming a prompt guarantees consistency or exact text.",
    "",
    "## Done means",
    "- A person who has never seen the brief could picture the image from the prompt alone.",
    "- No internal contradictions. Ratio and parameters match the provider profile.",
    "- In a series, every continuity anchor from the description appears in the prompt.",
    "",
    "## Output",
    "The user message holds <provider_profile> (what the image model accepts) and <request>, as JSON: description (the user's words, usually in Hebrew), style (the style the user chose), size (already chosen — compose for it), and project when the image belongs to a project. " +
      "When project.brief is present, follow its tone and constraints, and use nothing it lists as rejected.",
    'Return JSON only, in this shape: {"prompt":"..."}.',
  ].join("\n"),
};

export const IMAGE_ENGINEER_SYSTEM: ComposedPrompt = systemPrompt("image", [IMAGE_ENGINEER_ROLE]);

export type ImageEngineerInput = {
  description: string;
  style: ImageStyle;
  ratio: ImageRatio;
  project: ProjectForModel | null;
  model: string;
  profile: ImageProviderProfile;
};

/** JSON שאי אפשר לשבור איתו תגית: "<" ו-">" מקודדים (כמו בהודעת ההקשר של ה-Copilot, lib/ai/context.ts) */
function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

/**
 * ההודעות של הקריאה למוח. הפרופיל מכיל רק שדות שיש להם מקור (lib/studio/image.ts); מה שאין לו מקור — למשל עד כמה המודל
 * טוב בכתיבת טקסט בתוך התמונה — לא נשלח, ולכן המוח לא מסתמך עליו ("Use only what it supports"). הסגנון נשלח כמו
 * שהמשתמש ראה אותו בדף, בעברית.
 */
export function imageEngineerMessages(input: ImageEngineerInput) {
  const profile = {
    model: input.model,
    sizes: input.profile.sizes,
    max_prompt_chars: input.profile.maxPromptChars,
    negative_prompt: input.profile.negativePrompt,
  };
  const request = {
    description: input.description,
    style: IMAGE_STYLES[input.style],
    size: IMAGE_SIZES[input.ratio],
    ...(input.project ? { project: input.project } : {}),
  };
  return [
    { role: "system" as const, content: IMAGE_ENGINEER_SYSTEM.text },
    { role: "user" as const, content: `<provider_profile>\n${safeJson(profile)}\n</provider_profile>\n<request>\n${safeJson(request)}\n</request>` },
  ];
}

/**
 * ההערה למשתמש כשהמוח נכשל והתמונה נוצרה מהתיאור המקורי (החלטה של אמיר, 9.12.2026: בדיקה שנכשלת — התוצר מוצג עם הערה).
 * בלי פרטים טכניים: הסיבה נרשמת בלוג של השרת.
 */
export const IMAGE_FALLBACK_NOTE = "הפעם לא נבנתה הנחיה משופרת למחולל, ולכן התמונה נוצרה ישירות מהתיאור שכתבתם.";

export type EngineeredPrompt = { ok: true; prompt: string } | { ok: false; reason: string };

/**
 * ההנחיה מתוך התשובה של המוח, אחרי בדיקה: JSON עם prompt שאינו ריק, בתוך התקרה של הספק. כל כשל מוחזר כ-ok: false עם
 * סיבה — ערוץ כשל אחד, שהנתיב מטפל בו (חוזר לתיאור המקורי ומוסיף הערה). הסיבה טכנית ובלי תוכן ההנחיה, כדי שתוכל להיכנס
 * ללוג (K7).
 */
export function parseEngineeredPrompt(content: string | null | undefined, finishReason: string | null, profile: ImageProviderProfile): EngineeredPrompt {
  if (finishReason === "length") return { ok: false, reason: "finish_reason=length" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(content || "");
  } catch {
    return { ok: false, reason: "invalid json" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { ok: false, reason: "not an object" };
  const prompt = (parsed as Record<string, unknown>).prompt;
  if (typeof prompt !== "string" || !prompt.trim()) return { ok: false, reason: "missing prompt" };
  const chars = imagePromptChars(prompt.trim());
  if (chars > profile.maxPromptChars) return { ok: false, reason: `prompt too long (${chars} > ${profile.maxPromptChars})` };
  return { ok: true, prompt: prompt.trim() };
}

/**
 * הקריאה למוח מהנתיב. **לא זורקת**: כשל של ה-API, תשובה לא תקינה או זמן שעבר — כולם חוזרים כ-ok: false עם סיבה, כי לנתיב
 * יש תגובה אחת לכולם (התיאור המקורי והערה), והמכסה של התמונה כבר נוצלה. החריגה עצמה נרשמת בלוג דרך onError.
 * בלי ניסיונות חוזרים (maxRetries: 0, ובברירת המחדל של ה-SDK יש שניים): לכשל יש חלופה שעולה רק באיכות ההנחיה, וכל ניסיון
 * חוזר עולה למשתמש בהמתנה — עד דקה לכל ניסיון — לפני שיצירת התמונה בכלל מתחילה.
 */
export async function engineerImagePrompt(ai: OpenAI, input: ImageEngineerInput, route: string, onError: (err: unknown) => void): Promise<{ result: EngineeredPrompt; cost: number | null }> {
  try {
    // אותה בקשה שה-runner של ערכת הבדיקות בונה (lib/evals/requests.ts): IMAGE_ENGINEER_ANSWER_TOKENS, ‏JSON, ו-imageEngineerMessages
    const completion = await ai.chat.completions.create({
      ...textRequest(IMAGE_ENGINEER_ANSWER_TOKENS),
      response_format: JSON_OBJECT_FORMAT,
      messages: imageEngineerMessages(input),
    }, { timeout: IMAGE_ENGINEER_TIMEOUT_MS, maxRetries: 0 });
    logAiUsage(route, completion);
    const choice = completion.choices[0];
    // העלות של הקריאה, גם כשההנחיה לא תקינה — גם עליה משלמים (התקציב, lib/ai/budget.ts)
    return { result: parseEngineeredPrompt(choice?.message?.content, choice?.finish_reason ?? null, input.profile), cost: textCostMicros(aiUsage(completion)) };
  } catch (err) {
    onError(err);
    // הקריאה נכשלה: העלות לא ידועה (ייתכן ששילמנו על חלק), ולכן null ולא אפס
    return { result: { ok: false, reason: "request failed" }, cost: null };
  }
}
