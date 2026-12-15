import { homeSystemPrompt, projectSystemPrompt } from "../ai/assistants.ts";
import { CHAT_ANSWER_TOKENS, chatTurnInput } from "../ai/chat.ts";
import { copilotContext } from "../ai/context.ts";
import { toolVersions, type ToolScope } from "../ai/tools/definitions.ts";
import { fitHistory, readChatConfig } from "../ai/chat-config.ts";
import { DOCUMENT_ACTIONS, customInstruction, documentActionMessages, documentAnswerTokens, documentPromptVersions, unwrapFence } from "../documents/ai-actions.ts";
import { isDeckOutline, withOutlineIds, type DeckOutline, type DeckOutlineInput } from "../studio/deck-outline.ts";
import { ART_DIRECTOR_ANSWER_TOKENS, ART_DIRECTOR_SYSTEM, artDirectorMessages } from "../studio/design/art-director-prompt.ts";
import { buildDesign, buildFixCandidate, fixPreviousSlides, validateStoredDesign } from "../studio/design/design.ts";
import { directionHash, validateDirection } from "../studio/design/direction.ts";
import { slideContentHash } from "../studio/deck-outline-hash.ts";
import type { DeckDesign, FixIssue } from "../studio/design/types.ts";
import { fontListForModel } from "../studio/design/fonts.ts";
import { SLIDE_DESIGNER_ANSWER_TOKENS, SLIDE_DESIGNER_SYSTEM, slideDesignerFixMessages, slideDesignerMessages } from "../studio/design/slide-designer-prompt.ts";
import { PRESENTATION_ANSWER_TOKENS, PRESENTATION_SYSTEM, presentationMessages } from "../studio/presentation-prompt.ts";
import { JSON_OBJECT_FORMAT } from "../studio/response-format.ts";
import { isStory } from "../studio/storyboard.ts";
import { STORYBOARD_ANSWER_TOKENS, STORYBOARD_SYSTEM, storyboardMessages } from "../studio/storyboard-prompt.ts";
import { fallbackImagePrompt, imageGenerationBody, imageModel, imageProviderProfile } from "../studio/image.ts";
import { IMAGE_ENGINEER_ANSWER_TOKENS, IMAGE_ENGINEER_SYSTEM, imageEngineerMessages, parseEngineeredPrompt } from "../studio/image-prompt.ts";
import { projectForModel } from "../projects/context.ts";
import { DIRECTOR_ANSWER_TOKENS, DIRECTOR_SYSTEM, directorMessages, parseDirectorReply, type DirectorDocument } from "../runs/director-prompt.ts";
import { REVIEW_ANSWER_TOKENS, REVIEWER_SYSTEM, parseReview, reviewerMessages } from "../runs/reviewer-prompt.ts";
import { NAMES_SYSTEM, WRITER_ANSWER_TOKENS, namesMessages, parseNames } from "../runs/writer-prompt.ts";
import { deckWarnings } from "../studio/checks.ts";
import { INSPIRATION_ANSWER_TOKENS, inspirationSystemPrompt } from "../inspiration/prompt.ts";
import { inspirationMessages } from "../inspiration/service.ts";
import { inspirationPromptText, parseInspiration } from "../inspiration/ideas.ts";
import type { EvalOutput } from "./checks.ts";
import type { Fixture, SlideDesignerInput } from "./fixtures.ts";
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
      // הפרויקט עם הבריף, וב"בוא נתחיל" — הרעיון שנבחר. בלי recent_actions: למקרים אין הצעות קודמות בשיחה
      const scope: ToolScope = v.project ? "project" : "home";
      const context = copilotContext({ addressForm: v.addressForm, project: v.project, tools: scope, chosenIdea: v.chosenIdea ?? null });
      // אותה בחירת היסטוריה כמו במנוע (lib/ai/chat.ts): מהחדשה לישנה, לפי ההגדרות ממשתני הסביבה
      const config = readChatConfig(process.env);
      const history = fitHistory([...v.history].reverse(), config.historyMessages, config.historyMaxChars);
      return {
        kind: "responses", answerTokens: CHAT_ANSWER_TOKENS, input: chatTurnInput(system.text, context, history, v.message), tools: scope,
        // גם התיאורים של הכלים הם בלוקים עם גרסה (lib/ai/tools/definitions.ts). ה-Playbooks לא כאן: הטקסט שלהם נשלח רק כשהמודל
        // קורא ל-use_playbook, וה-runner מוסיף את הגרסה של מה שנשלח בפועל (scripts/eval-run.ts, ‏callResponses)
        promptVersions: [...system.versions, ...toolVersions(scope)],
      };
    }
    case "presentation": {
      const v = input.value;
      return {
        kind: "chat", answerTokens: PRESENTATION_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        // source_document ו-revise — כמו שלב המצגת ושלב התיקון בריצה (generatePresentation ב-lib/studio/presentation-service.ts)
        messages: presentationMessages({
          topic: v.topic, count: v.count, audience: v.audience, project: v.project && projectForModel(v.project, v.project.brief),
          ...(v.source_document ? { source_document: v.source_document } : {}),
          ...(v.revise ? { revise: v.revise } : {}),
        }),
        promptVersions: PRESENTATION_SYSTEM.versions,
      };
    }
    case "director": {
      // אותה בקשה של runDirector (lib/runs/director.ts): הפרויקט עם הבריף, והמסמכים — שם ומזהה (נגזר מהמיקום, documentId)
      const v = input.value;
      return {
        kind: "chat", answerTokens: DIRECTOR_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: directorMessages({ goal: v.goal, project: projectForModel(v.project, v.project.brief), documents: directorDocuments(v.documents) }),
        promptVersions: DIRECTOR_SYSTEM.versions,
      };
    }
    case "writer": {
      // אותה בקשה של שלב השמות (namesStep ב-lib/runs/execute.ts)
      const v = input.value;
      return {
        kind: "chat", answerTokens: WRITER_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: namesMessages({ goal: v.goal, brief: v.brief, count: v.count, acceptance: v.acceptance, project: { title: v.projectTitle } }),
        promptVersions: NAMES_SYSTEM.versions,
      };
    }
    case "inspiration": {
      // אותה בקשה של runInspirationTurn (lib/inspiration/service.ts): הוראות המערכת לפי המצב, הודעת הנתונים, והודעת המשתמש
      const v = input.value;
      const prompt = inspirationPromptText({ moment: v.moment.trim(), moreLikeTitle: v.liked?.title ?? null });
      return {
        kind: "chat", answerTokens: INSPIRATION_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: inspirationMessages(v.mode, {
          addressForm: v.addressForm, profile: v.profile,
          project: v.project ? { ...projectForModel(v.project, v.project.brief), recent_items: v.recentItems } : null,
          alreadySuggested: v.alreadySuggested, moment: v.moment, direction: v.direction, liked: v.liked, notInterested: v.notInterested,
        }, prompt),
        promptVersions: inspirationSystemPrompt(v.mode).versions,
      };
    }
    case "reviewer": {
      // אותה בקשה של שלב הביקורת (reviewStep ב-lib/runs/execute.ts), כולל הבדיקות בקוד על המצגת
      const v = input.value;
      return {
        kind: "chat", answerTokens: REVIEW_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: reviewerMessages({ goal: v.goal, task: v.task, acceptance: v.acceptance, brief: v.brief, deck: v.deck, checks: deckWarnings(v.deck, v.count) }),
        promptVersions: REVIEWER_SYSTEM.versions,
      };
    }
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
    case "art-director": {
      // אותה בקשה של generateDirection (lib/studio/design/design-service.ts): המצגת, הקהל, הפרויקט עם הבריף, הנכסים והגופנים
      const v = input.value;
      return {
        kind: "chat", answerTokens: ART_DIRECTOR_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: artDirectorMessages({ deck: v.deck, audience: v.audience, project: v.project && projectForModel(v.project, v.project.brief), assets: v.assets, fonts: fontListForModel() }),
        promptVersions: ART_DIRECTOR_SYSTEM.versions,
      };
    }
    case "slide-designer": {
      // אותה בקשה של generateDesign: הכיוון (אחרי validateDirection, כמו בנתיב), המצגת עם המזהים, הקהל והנכסים. במצב תיקון — של
      // fixDesign: העיצוב הקודם אחרי validateStoredDesign, הגרסה הקודמת של השקופיות שסומנו (fixPreviousSlides) והבעיות
      const v = input.value;
      const deck = designDeck(v.deck);
      const fix = v.fix && fixContext(v, deck);
      return {
        kind: "chat", answerTokens: SLIDE_DESIGNER_ANSWER_TOKENS, responseFormat: JSON_OBJECT_FORMAT,
        messages: fix
          ? slideDesignerFixMessages({ direction: fix.design.direction, deck, audience: v.audience, assets: v.assets, previous: { css: fix.design.css, slides: fixPreviousSlides(fix.design, fix.issues) }, issues: fix.issues })
          : slideDesignerMessages({ direction: v.direction, deck, audience: v.audience, assets: v.assets }),
        promptVersions: SLIDE_DESIGNER_SYSTEM.versions,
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

/** המסמכים של מקרה ל-Director: המזהה נגזר מהמיקום (UUID קבוע), כדי שהבקשה תהיה זהה בין ריצות והתשובה תיבדק מול אותם מזהים */
export function directorDocuments(titles: readonly string[]): DirectorDocument[] {
  return titles.map((title, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, title }));
}

/**
 * המצגת של מקרה ל-Slide Designer, עם מזהים — כמו withOutlineIds בנתיב, אבל המזהים נגזרים מהמיקום (UUID קבוע, כמו directorDocuments):
 * הבקשה זהה בין ריצות, והתשובה נבדקת מול אותם מזהים (buildDesign ב-routeOutcome ובבדיקות)
 */
export function designDeck(deck: DeckOutlineInput): DeckOutline {
  let n = 0;
  return withOutlineIds(deck, () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);
}

/**
 * מקרה במצב תיקון (שלב 3ב) ← מה שהנתיב מחזיק כשהוא קורא למעצב: העיצוב הקודם — הכיוון, הגליון והשקופיות שבמקרה, עם טביעת האצבע של
 * התוכן — אחרי validateStoredDesign כמו בנתיב, והבעיות עם המזהים של המצגת (designDeck). עיצוב שלא עובר את הבדיקה — שגיאה במקרה עצמו
 */
export function fixContext(v: SlideDesignerInput, deck: DeckOutline): { design: DeckDesign; issues: FixIssue[] } {
  if (!v.fix) throw new Error("המקרה אינו במצב תיקון");
  const ids = deck.slides.map((s) => s.id);
  const raw = {
    v: 1, direction: v.direction, direction_hash: directionHash(v.direction), css: v.fix.css,
    slides: Object.fromEntries(v.fix.slides.map((s) => [ids[s.slide - 1], { html: s.html, css: s.css, content_hash: slideContentHash(deck.slides[s.slide - 1]), ...(s.intent_he ? { intent_he: s.intent_he } : {}) }])),
  };
  const design = validateStoredDesign(raw, ids);
  if (!design) throw new Error("העיצוב הקודם במקרה לא עובר את validateStoredDesign");
  return { design, issues: v.fix.issues.map((i) => ({ slide_id: ids[i.slide - 1], checks: i.checks })) };
}

/** כל המחרוזות שבתוך ערך JSON, לפי הסדר — הטקסט של מצגת או לוח סיפור, בשביל בדיקות של מחרוזות */
/**
 * מה שהקהל רואה במצגת (DeckOutline v2): כל המחרוזות, חוץ מההנחיה החזותית של כל שקופית — היא הוראה ל-Art Director ול-Slide Designer
 * ("density — on-screen word budget", למשל "עד 16 מילים"), לא תוכן שמוצג. כך הבדיקות על הטקסט — מספרים שלא בקלט, ביטויים
 * אסורים — בודקות את התוכן ולא את ההוראות למעצב. בהערכה הראשונה של presentation@4 ‏(evals/runs/2026-12-13-stage2a-architect)
 * ‏no_new_numbers נכשל בשני מקרים רק על תקציב המילים שבהנחיה
 */
export function audienceStrings(deck: unknown): string[] {
  const strip = (v: unknown): unknown => (Array.isArray(v) ? v.map(strip)
    : typeof v === "object" && v !== null ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "visual_brief").map(([k, x]) => [k, strip(x)])) : v);
  return stringsOf(strip(deck));
}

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
 * - מצגות ולוחות סיפור: JSON.parse ואז isDeckOutline / isStory. בלוחות סיפור כל כשל — שגיאה 500. במצגות הנתיב מנסה שוב פעם אחת
 *   (generatePresentation), וערכת הבדיקות מודדת את הניסיון הראשון — מה שהכרטיס מחזיר בלי עזרה.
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
      const output: EvalOutput = { kind: "json", raw: content, parsed, text: (input.suite === "presentation" ? audienceStrings(parsed) : stringsOf(parsed)).join("\n") };
      if (input.suite === "presentation") {
        return isDeckOutline(parsed) ? { accepted: true, reason: "", output } : { accepted: false, reason: "לא עבר את isDeckOutline בניסיון הראשון — הנתיב מנסה שוב פעם אחת עם רשימת הבעיות", output };
      }
      return isStory(parsed) ? { accepted: true, reason: "", output } : { accepted: false, reason: "לא עבר את isStory — הנתיב מחזיר 500", output };
    }
    case "director": {
      // כמו runDirector + execute.ts: תשובה שלא עוברת parseDirectorReply היא plan_invalid בכרטיס. blocked ו-no_template מגיעים למשתמש
      const v = input.value;
      const reply = parseDirectorReply(content, finishReason, { goal: v.goal, documents: directorDocuments(v.documents) });
      const output: EvalOutput = { kind: "json", raw: content, parsed: reply, text: stringsOf(reply).join("\n") };
      return reply.status === "invalid"
        ? { accepted: false, reason: `התוכנית לא עברה בדיקה (${reply.error}) — הכרטיס מציג plan_invalid`, output }
        : { accepted: true, reason: "", output };
    }
    case "writer": {
      const reply = parseNames(content, finishReason);
      const output: EvalOutput = { kind: "json", raw: content, parsed: reply, text: reply.ok ? reply.names.map((n) => [n.name, n.method, n.why, n.risk].join("\n")).join("\n") : content };
      return reply.ok ? { accepted: true, reason: "", output } : { accepted: false, reason: `השמות לא עברו בדיקה (${reply.reason}) — השלב נכשל עם invalid_output`, output };
    }
    case "inspiration": {
      // כמו runInspirationTurn: תשובה שלא עוברת parseInspiration — 502 ("לא הצלחנו להציע רעיונות"), ושום דבר לא נשמר
      const reply = parseInspiration(content, finishReason, input.value.mode);
      const output: EvalOutput = { kind: "json", raw: content, parsed: reply, text: reply.ok ? stringsOf(reply).join("\n") : content };
      return reply.ok ? { accepted: true, reason: "", output } : { accepted: false, reason: `הרעיונות לא עברו בדיקה (${reply.reason}) — הנתיב מחזיר 502`, output };
    }
    case "reviewer": {
      const reply = parseReview(content, finishReason);
      const output: EvalOutput = { kind: "json", raw: content, parsed: reply, text: reply.ok ? stringsOf(reply.report).join("\n") : content };
      return reply.ok ? { accepted: true, reason: "", output } : { accepted: false, reason: `הביקורת לא עברה בדיקה (${reply.reason}) — השלב נכשל עם invalid_output`, output };
    }
    case "art-director": {
      // כמו generateDirection: JSON.parse ואז validateDirection; כשל — זריקה, והנתיב מחזיר 500. הפלט שנבדק — הכיוון אחרי הבדיקה
      const parsed = parseOrNull(content);
      if (parsed === undefined) return { accepted: false, reason: `JSON.parse נכשל${finishReason === "length" ? " (finish_reason=length)" : ""} — הנתיב מחזיר 500`, output: { kind: "json", raw: content, parsed: undefined, text: content } };
      const checked = validateDirection(parsed);
      if (!checked.ok) return { accepted: false, reason: `הכיוון לא עבר את validateDirection (${checked.problems.slice(0, 3).join("; ")}) — הנתיב מחזיר 500`, output: { kind: "json", raw: content, parsed, text: stringsOf(parsed).join("\n") } };
      return { accepted: true, reason: "", output: { kind: "json", raw: content, parsed: checked.direction, text: stringsOf(checked.direction).join("\n") } };
    }
    case "slide-designer": {
      // כמו generateDesign: JSON.parse ואז buildDesign (ניקוי, הצמדה לשקופית, טביעות אצבע). פלט שאינו { css, slides } — זריקה, 500.
      // עיצוב שחסרות בו שקופיות מגיע למשתמש עם הערה — הוא מתקבל, והבדיקות (all_slides_designed) תופסות את החוסר
      const parsed = parseOrNull(content);
      if (parsed === undefined) return { accepted: false, reason: `JSON.parse נכשל${finishReason === "length" ? " (finish_reason=length)" : ""} — הנתיב מחזיר 500`, output: { kind: "json", raw: content, parsed: undefined, text: content } };
      if (input.value.fix) return fixOutcome(input.value, parsed, content);
      let built: ReturnType<typeof buildDesign>;
      try {
        built = buildDesign(parsed, designDeck(input.value.deck), input.value.direction);
      } catch {
        // buildDesign זורקת רק על צורה שגויה (lib/studio/design/design.ts) — זו תוצאה שהבדיקה מדווחת עליה, לא תקלה ב-runner
        return { accepted: false, reason: "העיצוב לא בצורה { css, slides } — הנתיב מחזיר 500", output: { kind: "json", raw: content, parsed, text: content } };
      }
      const output: EvalOutput = { kind: "json", raw: content, parsed: built, text: Object.values(built.design.slides).map((s) => s.intent_he ?? "").join("\n") };
      return { accepted: true, reason: "", output };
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

// JSON.parse שמחזיר undefined על JSON לא תקין: הכשל הוא תוצאה של המקרה, ומדווח בו (routeOutcome), ולא חריגה ב-runner
/**
 * מצב תיקון (שלב 3ב), כמו fixDesign: buildFixCandidate על העיצוב הקודם — רק השקופיות שסומנו מוחלפות, אחרי ניקוי. פלט שאינו { slides } —
 * זריקה, 500. הפלט שנבדק — רק השקופיות שהוחלפו (בדיקות התוכן, הניקוי והתמונות רצות על הגרסה החדשה), ולצידן מה שחזר ומה שסומן
 * (fix_only_flagged). הקבלה שקופית אחרי שקופית בעורך נשענת על מדידה בדפדפן, שאין כאן — זה מה שההערכה לא בודקת
 */
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function fixOutcome(v: SlideDesignerInput, parsed: unknown, content: string): { accepted: boolean; reason: string; output: EvalOutput } {
  const deck = designDeck(v.deck);
  const fix = fixContext(v, deck);
  const flagged = fix.issues.map((i) => i.slide_id);
  let built: ReturnType<typeof buildFixCandidate>;
  try {
    built = buildFixCandidate(parsed, deck, fix.design, flagged);
  } catch {
    // buildFixCandidate זורקת רק על צורה שגויה — תוצאה שהבדיקה מדווחת עליה, לא תקלה ב-runner
    return { accepted: false, reason: "התיקון לא בצורה { slides } — הנתיב מחזיר 500", output: { kind: "json", raw: content, parsed, text: content } };
  }
  const returned = isRecord(parsed) && Array.isArray(parsed.slides) ? parsed.slides.map((s: unknown) => (isRecord(s) && typeof s.id === "string" ? s.id : "")) : [];
  const slides = Object.fromEntries(built.replaced.map((id) => [id, built.design.slides[id]]));
  const output: EvalOutput = { kind: "json", raw: content, parsed: { design: { slides }, missing: [], removed: built.removed, replaced: built.replaced, returned, flagged },
    text: Object.values(slides).map((s) => s.intent_he ?? "").join("\n") };
  return { accepted: true, reason: "", output };
}

function parseOrNull(content: string): unknown {
  try {
    return JSON.parse(content || "{}");
  } catch {
    return undefined;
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
