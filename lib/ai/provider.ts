import type { AiRequest, AiResult } from "./types";

/**
 * שכבת ספק AI: רכיבי הממשק מדברים עם הממשק הזה,
 * ולא עם ספק חיצוני ישירות. כך ניתן להחליף ספק בעתיד.
 */
export interface AiProvider {
  generate(request: AiRequest): Promise<AiResult>;
}

export class OpenAiProvider implements AiProvider {
  async generate(request: AiRequest): Promise<AiResult> {
    const response = await fetch("/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: request.prompt, task: request.task, projectId: request.projectId }),
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "שגיאה ביצירת התוכן");

    return {
      id: crypto.randomUUID(),
      task: request.task,
      content: data.text,
      createdAt: new Date().toISOString(),
    };
  }
}
