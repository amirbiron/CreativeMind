import { homeSystemPrompt, projectSystemPrompt } from "../ai/assistants.ts";
import { CHAT_ANSWER_TOKENS, chatMessages } from "../ai/chat.ts";
import { fitHistory, readChatConfig } from "../ai/chat-config.ts";
import { DOCUMENT_ACTIONS, customInstruction, documentActionMessages, documentAnswerTokens, unwrapFence } from "../documents/ai-actions.ts";
import { PRESENTATION_ANSWER_TOKENS, isDeck, presentationMessages } from "../studio/presentation.ts";
import { JSON_OBJECT_FORMAT } from "../studio/response-format.ts";
import { STORYBOARD_ANSWER_TOKENS, isStory, storyboardMessages } from "../studio/storyboard.ts";
import { imageGenerationBody } from "../studio/image.ts";
import type { EvalOutput } from "./checks.ts";
import type { Fixture } from "./fixtures.ts";

/**
 * הבקשה שכל מקרה שולח, ומה הנתיב היה עושה עם התשובה. הכול נבנה מאותן פונקציות שהנתיבים משתמשים בהן (lib/ai,
 * ‏lib/documents, ‏lib/studio), ולא מהעתק — כך ה-baseline מודד את הפרומפטים שרצים בפרודקשן. הבדיקה
 * tests/e2e/ai-routes.e2e.mjs שומרת שהנתיבים שולחים בדיוק את מה שהפונקציות האלה בונות.
 */

/** הפרויקט כפי שהעוזר של הפרויקט שולח אותו: עם מזהה. במקרי הבדיקה המזהה קבוע (אין פרויקט אמיתי) */
export const EVAL_PROJECT_ID = "00000000-0000-4000-8000-000000000000";

export type ChatRequest = {
  kind: "chat";
  /** אורך התשובה לפני המקום לחשיבה — מה שמועבר ל-textRequest */
  answerTokens: number;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  responseFormat: typeof JSON_OBJECT_FORMAT | null;
};
export type ImageRequest = { kind: "image"; body: ReturnType<typeof imageGenerationBody> };
export type EvalRequest = ChatRequest | ImageRequest;

export function buildRequest(fixture: Fixture): EvalRequest {
  const input = fixture.input;
  switch (input.suite) {
    case "copilot": {
      const v = input.value;
      const system = v.project
        ? projectSystemPrompt({ id: EVAL_PROJECT_ID, title: v.project.title, description: v.project.description })
        : homeSystemPrompt(v.task ?? "chat");
      // אותה בחירת היסטוריה כמו במנוע (lib/ai/chat.ts): מהחדשה לישנה, לפי ההגדרות ממשתני הסביבה
      const config = readChatConfig(process.env);
      const history = fitHistory([...v.history].reverse(), config.historyMessages, config.historyMaxChars);
      return { kind: "chat", answerTokens: CHAT_ANSWER_TOKENS, messages: chatMessages(system, history, v.message), responseFormat: null };
    }
    case "presentation":
      return {
        kind: "chat", answerTokens: PRESENTATION_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: presentationMessages({ topic: input.value.topic, count: input.value.count, audience: input.value.audience, project: input.value.project }),
      };
    case "storyboard":
      return {
        kind: "chat", answerTokens: STORYBOARD_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: storyboardMessages({ idea: input.value.idea, count: input.value.count, genre: input.value.genre, project: input.value.project }),
      };
    case "document": {
      const v = input.value;
      const instruction = v.action === "custom" ? customInstruction(v.instruction ?? "") : DOCUMENT_ACTIONS[v.action];
      return {
        kind: "chat", answerTokens: documentAnswerTokens(v.action), responseFormat: null,
        messages: documentActionMessages({ instruction, text: v.text, title: v.title, before: v.before, after: v.after }),
      };
    }
    case "image":
      return { kind: "image", body: imageGenerationBody(input.value) };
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
    case "image":
      throw new Error("בתמונות אין תשובה ממודל טקסט — imageOutcome");
  }
}

/** בתמונות אין קריאה למודל טקסט: הפלט הוא הבקשה שהנתיב היה שולח לספק */
export function imageOutcome(request: ImageRequest): { accepted: boolean; reason: string; output: EvalOutput } {
  const { body } = request;
  return { accepted: true, reason: "", output: { kind: "image", body: { model: body.model, prompt: body.prompt, size: body.size }, text: body.prompt } };
}
