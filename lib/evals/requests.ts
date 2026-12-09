import { homeSystemPrompt, projectSystemPrompt } from "../ai/assistants.ts";
import { CHAT_ANSWER_TOKENS, chatTurnInput } from "../ai/chat.ts";
import { copilotContext } from "../ai/context.ts";
import { toolVersions, type ToolScope } from "../ai/tools/definitions.ts";
import { PLAYBOOK_BLOCKS } from "../prompts/playbooks.ts";
import { blockKey } from "../prompts/compose.ts";
import { fitHistory, readChatConfig } from "../ai/chat-config.ts";
import { DOCUMENT_ACTIONS, customInstruction, documentActionMessages, documentAnswerTokens, documentPromptVersions, unwrapFence } from "../documents/ai-actions.ts";
import { isDeck } from "../studio/presentation.ts";
import { PRESENTATION_ANSWER_TOKENS, PRESENTATION_SYSTEM, presentationMessages } from "../studio/presentation-prompt.ts";
import { JSON_OBJECT_FORMAT } from "../studio/response-format.ts";
import { isStory } from "../studio/storyboard.ts";
import { STORYBOARD_ANSWER_TOKENS, STORYBOARD_SYSTEM, storyboardMessages } from "../studio/storyboard-prompt.ts";
import { fallbackImagePrompt, imageGenerationBody, imageModel, imageProviderProfile } from "../studio/image.ts";
import { IMAGE_ENGINEER_ANSWER_TOKENS, IMAGE_ENGINEER_SYSTEM, imageEngineerMessages, parseEngineeredPrompt } from "../studio/image-prompt.ts";
import { projectForModel } from "../projects/context.ts";
import type { EvalOutput } from "./checks.ts";
import type { Fixture } from "./fixtures.ts";
import { VARIANTS, type VariantName } from "./variants.ts";

/**
 * הבקשה שכל מקרה שולח, ומה הנתיב היה עושה עם התשובה. הכול נבנה מאותן פונקציות שהנתיבים משתמשים בהן (lib/ai,
 * ‏lib/documents, ‏lib/studio), ולא מהעתק — כך ה-baseline מודד את הפרומפטים שרצים בפרודקשן. הבדיקה
 * tests/e2e/ai-routes.e2e.mjs שומרת שהנתיבים שולחים בדיוק את מה שהפונקציות האלה בונות.
 */

/**
 * תור של העוזרים — משלב 6 ב-Responses API (lib/ai/model.ts, ‏responsesRequest): הקלט הוא הוראות המערכת כהודעת developer
 * ראשונה, ואחריה ההקשר, ההיסטוריה וההודעה (chatTurnInput ב-lib/ai/chat.ts). ריצות מלפני שלב 6 שמרו את העוזרים כ-ChatRequest.
 */
export type ResponsesRequest = {
  kind: "responses";
  /** אורך התשובה לפני המקום לחשיבה — מה שמועבר ל-responsesRequest */
  answerTokens: number;
  input: { role: "developer" | "user" | "assistant"; content: string }[];
  /**
   * הכלים שנשלחים (שלב 6): של עמוד הבית או של פרויקט — אותם כלים שהנתיב שולח (copilotTools ב-lib/ai/tools/definitions.ts).
   * ‏null — בלי כלים. בריצות מלפני שלב 6 השדה חסר
   */
  tools?: ToolScope | null;
  promptVersions: string[];
};

export type ChatRequest = {
  kind: "chat";
  /** אורך התשובה לפני המקום לחשיבה — מה שמועבר ל-textRequest */
  answerTokens: number;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  responseFormat: typeof JSON_OBJECT_FORMAT | null;
  /** הבלוקים שהבקשה הורכבה מהם, "id@version" לפי הסדר (lib/prompts/compose.ts) — תמונת המצב של הגרסאות */
  promptVersions: string[];
};
/** בקשת תמונה של ריצה מלפני שלב 5 (בלי מוח): גוף הבקשה לספק. ריצות חדשות שומרות ChatRequest — הקריאה למוח */
export type ImageRequest = { kind: "image"; body: ReturnType<typeof imageGenerationBody>; promptVersions: string[] };
export type EvalRequest = ChatRequest | ResponsesRequest | ImageRequest;

/**
 * הבקשה של מקרה. variant — ניסוי (lib/evals/variants.ts): מחליף את סט השכבות רק בערכות שלו; בשאר הערכות ה-runner לא
 * מריץ אותו בכלל, ולכן כאן הוא נדחה בערכה שאינה שלו, כדי שלא תיווצר בשקט בקשה של פרודקשן שמסומנת כניסוי.
 */
export function buildRequest(fixture: Fixture, variant: VariantName | null = null): EvalRequest {
  const input = fixture.input;
  if (variant && !(VARIANTS[variant].suites as readonly string[]).includes(input.suite)) {
    throw new Error(`הווריאנט ${variant} לא חל על הערכה ${input.suite}`);
  }
  switch (input.suite) {
    case "copilot": {
      const v = input.value;
      const layers = variant ? VARIANTS[variant].layers : undefined;
      const system = v.project ? projectSystemPrompt(v.profile, layers) : homeSystemPrompt(v.task ?? "chat", v.profile, layers);
      // אותה הודעת הקשר שהנתיבים שולחים (lib/ai/context.ts): הכלים שמחוברים (לפי עמוד הבית או פרויקט), צורת הפנייה,
      // והפרויקט עם הבריף. בלי recent_actions: למקרים אין הצעות קודמות בשיחה
      const scope: ToolScope = v.project ? "project" : "home";
      const context = copilotContext({ addressForm: v.addressForm, project: v.project, tools: scope });
      // אותה בחירת היסטוריה כמו במנוע (lib/ai/chat.ts): מהחדשה לישנה, לפי ההגדרות ממשתני הסביבה
      const config = readChatConfig(process.env);
      const history = fitHistory([...v.history].reverse(), config.historyMessages, config.historyMaxChars);
      return {
        kind: "responses", answerTokens: CHAT_ANSWER_TOKENS, input: chatTurnInput(system.text, context, history, v.message), tools: scope,
        // גם התיאורים של הכלים ושל ה-Playbooks הם בלוקים עם גרסה (lib/ai/tools/definitions.ts, ‏lib/prompts/playbooks.ts)
        promptVersions: [...system.versions, ...toolVersions(scope), ...PLAYBOOK_BLOCKS.map(blockKey)],
      };
    }
    case "presentation":
      return {
        kind: "chat", answerTokens: PRESENTATION_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: presentationMessages({ topic: input.value.topic, count: input.value.count, audience: input.value.audience, project: input.value.project && projectForModel(input.value.project, input.value.project.brief) }),
        promptVersions: PRESENTATION_SYSTEM.versions,
      };
    case "storyboard":
      return {
        kind: "chat", answerTokens: STORYBOARD_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: storyboardMessages({ idea: input.value.idea, count: input.value.count, genre: input.value.genre, project: input.value.project && projectForModel(input.value.project, input.value.project.brief) }),
        promptVersions: STORYBOARD_SYSTEM.versions,
      };
    case "document": {
      const v = input.value;
      const instruction = v.action === "custom" ? customInstruction(v.instruction ?? "") : DOCUMENT_ACTIONS[v.action];
      return {
        kind: "chat", answerTokens: documentAnswerTokens(v.action), responseFormat: null,
        messages: documentActionMessages({ instruction, text: v.text, title: v.title, before: v.before, after: v.after }),
        promptVersions: documentPromptVersions(v.action),
      };
    }
    case "image": {
      // משלב 5: הקריאה למוח התמונות, כמו בנתיב (lib/studio/image-prompt.ts). ההנחיה שהוא מחזיר נבדקת ב-routeOutcome
      const v = input.value;
      const model = imageModel();
      const profile = imageProviderProfile(model);
      if (!profile) throw new Error(`אין פרופיל ספק למודל ${model} (lib/studio/image.ts): הנתיב היה מדלג על המוח, ואין מה למדוד`);
      return {
        kind: "chat", answerTokens: IMAGE_ENGINEER_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: imageEngineerMessages({ description: v.prompt, style: v.style, ratio: v.ratio, project: v.project && projectForModel(v.project, v.project.brief), model, profile }),
        promptVersions: IMAGE_ENGINEER_SYSTEM.versions,
      };
    }
  }
}

/** כל המחרוזות שבתוך ערך JSON, לפי הסדר — הטקסט של מצגת או לוח סיפור, בשביל בדיקות של מחרוזות */
export function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsOf);
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(stringsOf);
  return [];
}

/**
 * מה הנתיב היה עושה עם תשובת המודל: האם התשובה הייתה מגיעה למשתמש (accepted), למה לא, ואיזה פלט הבדיקות בודקות.
 * לפי הקוד של כל נתיב:
 * - עוזרים (lib/ai/chat.ts): תשובה ריקה — שגיאה 502.
 * - עורך (app/api/documents/ai): תשובה ריקה — שגיאה; finish_reason "length" — 502 ("נקטעה באמצע"); אחרת unwrapFence.
 * - מצגות ולוחות סיפור: JSON.parse ואז isDeck / isStory; כל כשל — שגיאה 500.
 */
export function routeOutcome(fixture: Fixture, content: string, finishReason: string | null): { accepted: boolean; reason: string; output: EvalOutput } {
  const input = fixture.input;
  switch (input.suite) {
    case "copilot": {
      const output: EvalOutput = { kind: "text", text: content, profile: "chat" };
      return content.trim() ? { accepted: true, reason: "", output } : { accepted: false, reason: `תשובה ריקה (finish_reason=${finishReason ?? "-"}) — הנתיב מחזיר 502`, output };
    }
    case "document": {
      const text = content.trim() ? unwrapFence(content, input.value.text) : content;
      const output: EvalOutput = { kind: "text", text, profile: "document" };
      if (!content.trim()) return { accepted: false, reason: "תשובה ריקה — הנתיב מחזיר שגיאה", output };
      if (finishReason === "length") return { accepted: false, reason: "finish_reason=length — הנתיב מחזיר 502 (\"נקטעה באמצע\")", output };
      return { accepted: true, reason: "", output };
    }
    case "presentation":
    case "storyboard": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(content || "{}");
      } catch {
        // JSON לא תקין הוא תוצאה שהבדיקה מדווחת עליה (הנתיב מחזיר 500), ולא תקלה ב-runner
        return { accepted: false, reason: `JSON.parse נכשל${finishReason === "length" ? " (finish_reason=length)" : ""} — הנתיב מחזיר 500`, output: { kind: "json", raw: content, parsed: undefined, text: content } };
      }
      const output: EvalOutput = { kind: "json", raw: content, parsed, text: stringsOf(parsed).join("\n") };
      const valid = input.suite === "presentation" ? isDeck(parsed) : isStory(parsed);
      return valid ? { accepted: true, reason: "", output } : { accepted: false, reason: `לא עבר את ${input.suite === "presentation" ? "isDeck" : "isStory"} — הנתיב מחזיר 500`, output };
    }
    case "image": {
      // כמו בנתיב (app/api/images): הנחיה תקינה של המוח — נשלחת למחולל; אחרת התיאור המקורי ושורת הסגנון, עם הערה למשתמש.
      // החזרה לתיאור היא כשל של המוח, ולכן היא מסומנת כאן כלא מתקבלת, והבדיקות רצות על הבקשה שהייתה נשלחת בפועל
      const v = input.value;
      const profile = imageProviderProfile(imageModel());
      if (!profile) throw new Error("אין פרופיל ספק למודל התמונות");
      const engineered = parseEngineeredPrompt(content, finishReason, profile);
      const body = imageGenerationBody({ prompt: engineered.ok ? engineered.prompt : fallbackImagePrompt(v.prompt, v.style), ratio: v.ratio });
      const output: EvalOutput = { kind: "image", body: { model: body.model, prompt: body.prompt, size: body.size }, text: body.prompt };
      return engineered.ok
        ? { accepted: true, reason: "", output }
        : { accepted: false, reason: `ההנחיה של המוח לא התקבלה (${engineered.reason}) — הנתיב היה יוצר את התמונה מהתיאור המקורי, עם הערה`, output };
    }
  }
}

/**
 * תמונות לפני שלב 5, בלי מודל טקסט: הפלט הוא הבקשה שהנתיב היה שולח לספק. נשאר בשביל --recheck של ריצות ישנות (שבהן
 * request.kind הוא "image"); ריצה חדשה עוברת דרך המוח ו-routeOutcome.
 */
export function imageOutcome(request: ImageRequest): { accepted: boolean; reason: string; output: EvalOutput } {
  const { body } = request;
  return { accepted: true, reason: "", output: { kind: "image", body: { model: body.model, prompt: body.prompt, size: body.size }, text: body.prompt } };
}
