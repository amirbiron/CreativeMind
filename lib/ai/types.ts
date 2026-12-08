export type AiTask = "chat" | "writing" | "ideas" | "image" | "presentation";

export interface AiRequest {
  task: AiTask;
  prompt: string;
  projectId?: string;
}

export interface AiResult {
  id: string;
  task: AiTask;
  content: string;
  createdAt: string;
}
