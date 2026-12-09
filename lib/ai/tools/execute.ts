import type { SupabaseClient } from "@supabase/supabase-js";
import { createDocument } from "../../documents/create.ts";
import { BRIEF_FIELDS, parseBrief } from "../../projects/brief.ts";
import { loadProjectBrief, saveProjectBrief } from "../../projects/brief-db.ts";
import { loadOwnedProject } from "../../projects/context.ts";
import { createImageAsset } from "../../studio/image-service.ts";
import type { ImageFailureCode } from "../../studio/image.ts";
import { PARSE, type ProposalTool, type StudioPrefill, type ToolArgs } from "./catalog.ts";
import { studioUrl } from "./proposals.ts";

/**
 * ביצוע הצעה שאושרה — אחרי claim_action_proposal, כלומר פעם אחת בלבד לכל הצעה. כל כלי עובר דרך שירות הדומיין שהסטודיו
 * או העמוד משתמשים בו (Copilot-Master-Specification, סעיף 6): יצירת מסמך (lib/documents/create.ts), שמירת הבריף עם השוואת
 * גרסה (lib/projects/brief-db.ts), ויצירת תמונה עם המכסות ומוח התמונות (lib/studio/image-service.ts). קוד שרת.
 *
 * ערוצי הכשל: כשל שיש לו משמעות למשתמש (מכסה, הבריף השתנה מאז ההצעה, הפרויקט כבר לא קיים) חוזר כ-ok: false עם קוד — ההודעה
 * בעברית לפי הקוד ב-catalog.ts (PROPOSAL_FAILURE_MESSAGES), כדי שהדפדפן יציג אותה גם אחרי טעינה מחדש; תקלה במסד או בספק נזרקת,
 * והנתיב מסמן את ההצעה כ-failed עם הקוד internal.
 */

export type ExecuteFailureCode = "invalid_args" | "project_missing" | "brief_changed" | ImageFailureCode;

export type ExecuteOutcome =
  | { ok: true; result: Record<string, unknown> }
  | { ok: false; errorCode: ExecuteFailureCode };

const fail = (errorCode: ExecuteFailureCode): ExecuteOutcome => ({ ok: false, errorCode });

export async function executeProposal(db: SupabaseClient, userId: string, proposal: {
  id: string; tool: ProposalTool; args: unknown; serverContext: Record<string, unknown>; projectId: string | null;
}): Promise<ExecuteOutcome> {
  // הפרמטרים נבדקים שוב לפני ביצוע: הם נשמרו אחרי בדיקה, אבל ביצוע לא נשען על בדיקה שקרתה בזמן אחר
  const parsed = PARSE[proposal.tool](proposal.args);
  if (!parsed.ok) return fail("invalid_args");

  switch (proposal.tool) {
    case "open_studio": {
      // הפתיחה עצמה קורית בדפדפן: הסטודיו טוען את הטופס לפי מזהה ההצעה. כאן רק נקבעת הכתובת
      const args = parsed.args as StudioPrefill;
      return { ok: true, result: { url: studioUrl(args.studio, proposal.id) } };
    }
    case "save_document": {
      const args = parsed.args as ToolArgs["save_document"];
      if (proposal.projectId && !(await loadOwnedProject(db, userId, proposal.projectId))) {
        return fail("project_missing");
      }
      const document = await createDocument(db, userId, { title: args.title, content: args.content, projectId: proposal.projectId });
      return { ok: true, result: { documentId: document.id, url: `/documents/${document.id}` } };
    }
    case "update_brief": {
      const args = parsed.args as ToolArgs["update_brief"];
      if (!proposal.projectId) return fail("project_missing");
      const stored = await loadProjectBrief(db, userId, proposal.projectId);
      if (!stored) return fail("project_missing");
      // הגרסה שהעוזר ראה כשהציע. אם הבריף השתנה מאז — לא ממזגים על בריף שהמשתמש לא ראה (U5: שמירה מיושנת לא דורסת)
      const base = proposal.serverContext.briefVersion;
      if (typeof base !== "number" || stored.version !== base) {
        return fail("brief_changed");
      }
      const merged = parseBrief({ ...stored.brief, ...args.fields });
      if (!merged.ok) return fail("invalid_args");
      const saved = await saveProjectBrief(db, proposal.projectId, base, merged.brief);
      if (saved.kind === "not_found") return fail("project_missing");
      if (saved.kind === "conflict") return fail("brief_changed");
      return { ok: true, result: { briefVersion: saved.version, fields: BRIEF_FIELDS.filter((f) => f in args.fields) } };
    }
    case "generate_image": {
      const args = parsed.args as ToolArgs["generate_image"];
      const project = proposal.projectId ? await loadOwnedProject(db, userId, proposal.projectId) : null;
      if (proposal.projectId && !project) return fail("project_missing");
      const created = await createImageAsset(db, userId, { description: args.description, style: args.style, ratio: args.ratio, project }, "proposal generate_image");
      if (!created.ok) return fail(created.code);
      return { ok: true, result: { assetId: created.assetId, url: "/images", warnings: created.warnings } };
    }
  }
}
