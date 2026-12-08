/*
 * טיפוסים לתוספי markdown-it שאין להם טיפוסים משלהם.
 *
 * החבילות @types/markdown-it-* תלויות ב-@types/markdown-it 14, ו-markdown-it 15 מגיע עם טיפוסים משלו ומבקש להסיר
 * את @types/markdown-it (CHANGELOG של 15.0.0, "Bundled TypeScript declarations"). לכן החתימות נכתבות כאן, לפי
 * הקוד של כל תוסף:
 * - markdown-it-container 4.0.0, index.mjs: `container_plugin (md, name, options)` עם `validate`, `render`, `marker`.
 * - markdown-it-footnote 4.0.0, index.mjs: `footnote_plugin (md)`.
 * - markdown-it-mark 4.0.0, index.mjs: `ins_plugin (md)`.
 * - markdown-it-emoji 3.1.0, index.mjs: ייצוא בשם `bare`, `light`, `full`.
 */

declare module "markdown-it-container" {
  import type { MarkdownIt, Token, Renderer, MarkdownItOptions, Env } from "markdown-it";
  export interface ContainerOptions {
    marker?: string;
    validate?: (params: string, markup: string) => boolean;
    render?: (tokens: Token[], idx: number, options: MarkdownItOptions, env: Env, self: Renderer) => string;
  }
  export default function container(md: MarkdownIt, name: string, options?: ContainerOptions): void;
}

declare module "markdown-it-footnote" {
  import type { MarkdownIt } from "markdown-it";
  export default function footnote(md: MarkdownIt): void;
}

declare module "markdown-it-mark" {
  import type { MarkdownIt } from "markdown-it";
  export default function mark(md: MarkdownIt): void;
}

declare module "markdown-it-emoji" {
  import type { MarkdownIt } from "markdown-it";
  type EmojiPlugin = (md: MarkdownIt, options?: Record<string, unknown>) => void;
  export const bare: EmojiPlugin;
  export const light: EmojiPlugin;
  export const full: EmojiPlugin;
}
