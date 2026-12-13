/*
 * פיצ'ר ההשראה בשרת המדומה (tests/e2e/fake-backend.mjs): הפרופיל היצירתי (save_creative_profile), הטבלה ideas, הפונקציה
 * save_inspiration_turn, ותשובת ההשראה של המודל המדומה. אותם כללים של המסד (supabase/schema.sql), בזיכרון: הפרויקט נגזר
 * מהשיחה, בדיוק 3 רעיונות או שגיאה, שם השיחה רק בתור הראשון, ועדכון רק של feedback ו-saved_at.
 */
import { CREATIVE_PROFILE_MAX } from "../../lib/profile/creative.ts";
import { RpcError } from "./fake-runs.mjs";

export const PROJECT_CONVERSATION_ID = "77777777-7777-4777-8777-777777777777";
// הודעה (הרגע) שמכילה את זה — המודל המדומה מחזיר שני רעיונות בלבד; את זה — רעיון עם שם ארוך מהתקרה
export const BROKEN_INSPIRATION = "השראה-שבורה";
export const LONG_INSPIRATION = "השראה-ארוכה";

const INSPIRATION_SYSTEM = "אתה שותף יצירה בתוך CreativeMind";

export function isInspirationRequest(body) {
  return body?.response_format?.type === "json_object" && String(body.messages?.[0]?.content ?? "").includes(INSPIRATION_SYSTEM);
}

export function createInspirationStore({ userId, projectId, homeConversationId, messages, nextSeq }) {
  const ideas = [];
  const profile = { text: "", version: 0 };
  // profileColumns: false — כמו בייצור כשהקוד עלה לפני השינויים במסד: קריאה של עמודות הפרופיל היצירתי נכשלת (400, ‏42703)
  const schema = { profileColumns: true };
  // השיחות שההשראה מכירה, והפרויקט של כל אחת — save_inspiration_turn גוזר ממנה את הפרויקט, כמו הפונקציה במסד
  const conversations = new Map([[homeConversationId, null], [PROJECT_CONVERSATION_ID, projectId]]);
  const titled = new Set();
  let calls = 0;
  let clock = 0;

  const view = (r) => ({
    id: r.id, message_id: r.message_id, position: r.position, title: r.title, pitch: r.pitch, why_you: r.why_you, first_step: r.first_step,
    adds: r.adds, requires: r.requires, domain: r.domain, medium: r.medium, emotion: r.emotion, question: r.question, feedback: r.feedback, saved_at: r.saved_at,
  });

  const rpc = {
    save_creative_profile: ({ p_base_version, p_text }) => {
      if (p_base_version !== profile.version) return { conflict: true, version: profile.version };
      if ([...String(p_text)].length > CREATIVE_PROFILE_MAX) throw new RpcError("new row for relation \"profiles\" violates check constraint \"profiles_creative_profile_length\"");
      profile.text = p_text;
      profile.version += 1;
      return { conflict: false, version: profile.version };
    },
    save_inspiration_turn: ({ p_conversation_id, p_prompt, p_answer, p_model, p_title, p_question, p_ideas }) => {
      if (!conversations.has(p_conversation_id)) return null;
      if (!Array.isArray(p_ideas) || p_ideas.length !== 3) throw new RpcError("invalid ideas");
      const at = new Date(Date.UTC(2026, 11, 10, 0, 0, ++clock)).toISOString();
      const q = { id: crypto.randomUUID(), conversation_id: p_conversation_id, role: "user", content: p_prompt, created_at: at, seq: nextSeq() };
      const a = { id: crypto.randomUUID(), conversation_id: p_conversation_id, role: "assistant", content: p_answer, model: p_model, created_at: at, seq: nextSeq() };
      messages.push(q, a);
      if (!titled.has(p_conversation_id) && p_title) titled.add(p_conversation_id);
      const rows = p_ideas.map((v, i) => ({
        id: crypto.randomUUID(), user_id: userId, project_id: conversations.get(p_conversation_id), conversation_id: p_conversation_id, message_id: a.id,
        position: i + 1, title: v.title, pitch: v.pitch, why_you: v.why_you, first_step: v.first_step, adds: v.adds ?? null, requires: v.requires ?? null,
        domain: v.tags?.domain, medium: v.tags?.medium, emotion: v.tags?.emotion, question: p_question, feedback: null, saved_at: null, created_at: at,
      }));
      ideas.push(...rows);
      const msg = (m) => ({ id: m.id, role: m.role, content: m.content, created_at: m.created_at });
      return { messages: [msg(q), msg(a)], ideas: rows.map(view) };
    },
  };

  /** תשובת המודל המדומה: שלושה רעיונות שונים בכל קריאה (המונה בשם), ובמצב פרויקט גם adds ו-requires */
  function completion(body) {
    calls += 1;
    const system = String(body.messages?.[0]?.content ?? "");
    const context = String(body.messages?.[1]?.content ?? "");
    const project = system.includes("מצב: עמוד פרויקט");
    const idea = (n) => ({
      title: `רעיון ${calls}-${n}`, pitch: `מה נוצר ברעיון ${n}.`, why_you: "כי זה מתחבר למה שסיפרת.", first_step: "לפתוח מסמך ולכתוב שלוש שורות.",
      ...(project ? { adds: "זווית חדשה לפרויקט", requires: "שעה של עבודה" } : {}),
      tags: { domain: `עולם ${calls}-${n}`, medium: `מדיה ${n}`, emotion: `רגש ${n}` },
    });
    let ideasOut = [idea(1), idea(2), idea(3)];
    if (context.includes(BROKEN_INSPIRATION)) ideasOut = ideasOut.slice(0, 2);
    if (context.includes(LONG_INSPIRATION)) ideasOut[0] = { ...ideasOut[0], title: "א".repeat(81) };
    return JSON.stringify({ ideas: ideasOut, question: "איזה מהם מתחשק?" });
  }

  return { ideas, profile, schema, rpc, completion, view, conversations, calls: () => calls };
}
