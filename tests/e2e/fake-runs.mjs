/*
 * הריצות של שלב 7 בשרת המדומה (tests/e2e/fake-backend.mjs): הטבלאות workflow_runs ו-workflow_steps, המצגות, והפונקציות
 * create_workflow_run, ‏claim_workflow_step, ‏mark_workflow_step_dispatched, ‏finish_workflow_step, ‏approve_workflow_step,
 * ‏cancel_workflow_run ו-retry_workflow_step — בזיכרון, עם אותם כללים של הפונקציות ב-supabase/schema.sql (הבעלות, ה-lease, התלויות,
 * הדילוג על סבב התיקון כשהביקורת עברה, והתוצר באותה פעולה של הסיום). הסמנטיקה עצמה נבדקת מול Postgres ב-tests/db/runs.sql.mjs;
 * כאן היא משוחזרת כדי שהנתיבים של Next ירוצו מקצה לקצה.
 */

/** שגיאה של פונקציה במסד — השרת המדומה מחזיר אותה כמו PostgREST (400 עם message) */
export class RpcError extends Error {}

const now = () => new Date().toISOString();
// כמו במסד (finish_workflow_step): outline נשמר רק כשהוא אובייקט, אחרת null
const objectOrNull = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
// השוואה כמו של jsonb במסד: בלי תלות בסדר המפתחות
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const sameJson = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const LEASE_MS = 5 * 60 * 1000;

export function createRunsStore({ userId, proposals, documents, assets }) {
  const runs = [];
  const steps = [];
  const presentations = [];
  const ownRun = (id) => runs.find((r) => r.id === id && r.user_id === userId);
  const stepsOf = (runId) => steps.filter((s) => s.run_id === runId);
  const done = (s) => s.status === "succeeded" || s.status === "skipped";

  const rpc = {
    create_workflow_run: ({ p_proposal_id, p_token, p_template, p_plan, p_steps, p_estimate, p_versions }) => {
      const prop = proposals.find((p) => p.id === p_proposal_id && p.user_id === userId);
      if (!prop || prop.tool !== "run_workflow" || prop.status !== "executing" || !prop.project_id || !p_token || prop.exec_token !== p_token) throw new RpcError("invalid run proposal");
      const existing = runs.find((r) => r.proposal_id === p_proposal_id);
      if (existing) return existing.id;
      if (!Array.isArray(p_steps) || p_steps.length < 1 || p_steps.length > 12) throw new RpcError("invalid steps");
      const run = {
        id: crypto.randomUUID(), user_id: userId, project_id: prop.project_id, conversation_id: prop.conversation_id, proposal_id: p_proposal_id,
        template: p_template, plan: p_plan, prompt_versions: p_versions ?? [], estimate_micros: Math.max(p_estimate ?? 0, 0),
        status: "queued", error_code: null, created_at: now(), updated_at: now(), finished_at: null,
      };
      runs.push(run);
      for (const st of p_steps) {
        steps.push({
          id: crypto.randomUUID(), run_id: run.id, seq: st.seq, key: st.key, kind: st.kind, depends_on: st.depends_on ?? [],
          condition: st.condition ?? null, requires_approval: st.requires_approval ?? false, input: st.input ?? {},
          status: "queued", output: null, approval: null, artifact_type: null, artifact_id: null, attempt: 0,
          lease_owner: null, lease_until: null, cost_micros: null, error_code: null, started_at: null, finished_at: null,
        });
      }
      return run.id;
    },

    claim_workflow_step: ({ p_run_id, p_lease_owner }) => {
      if (!p_lease_owner) return null;
      const run = ownRun(p_run_id);
      if (!run) return null;
      if (["succeeded", "failed", "cancelled", "awaiting_approval"].includes(run.status)) return { status: run.status };
      const list = stepsOf(run.id);
      for (const s of list) {
        if ((s.status === "running" || s.status === "dispatched") && Date.parse(s.lease_until) < Date.now()) {
          const unknown = s.status === "dispatched";
          const exhausted = !unknown && s.attempt >= 2;
          Object.assign(s, {
            status: unknown ? "outcome_unknown" : exhausted ? "failed" : "queued",
            error_code: unknown ? "outcome_unknown" : exhausted ? "timeout" : null,
            finished_at: unknown || exhausted ? now() : null, lease_owner: null, lease_until: null,
          });
        }
      }
      const broken = list.filter((s) => s.status === "failed" || s.status === "outcome_unknown").sort((a, b) => a.seq - b.seq)[0];
      if (broken) {
        Object.assign(run, { status: "failed", error_code: broken.error_code, updated_at: now(), finished_at: now() });
        return { status: "failed" };
      }
      if (list.some((s) => s.status === "running" || s.status === "dispatched")) return { status: "busy" };
      const next = list.filter((s) => s.status === "queued" && s.depends_on.every((d) => list.some((x) => x.key === d && done(x)))).sort((a, b) => a.seq - b.seq)[0];
      if (!next) {
        if (list.every(done)) {
          Object.assign(run, { status: "succeeded", updated_at: now(), finished_at: now() });
          return { status: "succeeded" };
        }
        return { status: "blocked" };
      }
      Object.assign(next, { status: "running", attempt: next.attempt + 1, lease_owner: p_lease_owner, lease_until: new Date(Date.now() + LEASE_MS).toISOString(), started_at: now(), error_code: null });
      Object.assign(run, { status: "running", updated_at: now() });
      return { status: "claimed", step: { id: next.id, key: next.key, kind: next.kind, input: next.input, attempt: next.attempt } };
    },

    mark_workflow_step_dispatched: ({ p_step_id, p_lease_owner }) => {
      const s = steps.find((x) => x.id === p_step_id && ownRun(x.run_id) && x.lease_owner === p_lease_owner && x.status === "running");
      if (!s) return false;
      Object.assign(s, { status: "dispatched", lease_until: new Date(Date.now() + LEASE_MS).toISOString() });
      return true;
    },

    finish_workflow_step: ({ p_step_id, p_lease_owner, p_ok, p_output, p_error_code, p_cost, p_artifact, p_skip_reason }) => {
      const s = steps.find((x) => x.id === p_step_id && ownRun(x.run_id) && x.lease_owner === p_lease_owner && (x.status === "running" || x.status === "dispatched"));
      if (!s) return false;
      const run = ownRun(s.run_id);
      if (p_cost !== null && p_cost !== undefined && p_cost < 0) throw new RpcError("invalid cost");
      if (p_ok) {
        let artId = null;
        let artType = p_artifact?.type ?? null;
        let skip = p_skip_reason || null;
        if (skip) artType = null;
        if (!skip && p_artifact) {
          if (artType === "document") {
            artId = crypto.randomUUID();
            documents.push({ id: artId, user_id: userId, project_id: run.project_id, title: p_artifact.title, content: p_artifact.content, revision: 1, updated_at: now() });
          } else if (artType === "presentation" && p_artifact.id) {
            // D6: עדכון מותנה, כמו במסד — רק אם המצגת עדיין זהה ל-base; אחרת השלב מדולג (deck_changed)
            if (!p_artifact.base || typeof p_artifact.base !== "object" || Array.isArray(p_artifact.base)) throw new RpcError("invalid artifact");
            const p = presentations.find((x) => x.id === p_artifact.id && x.user_id === userId && x.project_id === run.project_id);
            if (!p) throw new RpcError("presentation not found");
            if (p.title === p_artifact.base.title && sameJson(p.slides, p_artifact.base.slides)) {
              // מונה השמירות מתקדם כמו במסד (Presentation Studio V2, שלב 1): התיקון הוא שמירה
              Object.assign(p, { title: p_artifact.title, slides: p_artifact.slides, outline: objectOrNull(p_artifact.outline), revision: (p.revision ?? 1) + 1, updated_at: now() });
              artId = p.id;
            } else {
              skip = "deck_changed"; artType = null;
            }
          } else if (artType === "presentation") {
            artId = crypto.randomUUID();
            // ה-manifest (D3) — רק ביצירה, כמו במסד; העדכון (למעלה) לא נוגע בו
            const manifest = p_artifact.source_manifest && typeof p_artifact.source_manifest === "object" && !Array.isArray(p_artifact.source_manifest) ? p_artifact.source_manifest : null;
            presentations.push({ id: artId, user_id: userId, project_id: run.project_id, title: p_artifact.title, slides: p_artifact.slides, outline: objectOrNull(p_artifact.outline), theme: "light", source_manifest: manifest, revision: 1, updated_at: now() });
          } else if (artType === "asset") {
            if (!assets.some((a) => a.id === p_artifact.id && a.user_id === userId)) throw new RpcError("asset not found");
            artId = p_artifact.id;
          } else {
            throw new RpcError("invalid artifact");
          }
        }
        if (skip) {
          // שלב שדולג עם סיבה, ושאר סבב התיקון איתו — כמו במסד
          Object.assign(s, { status: "skipped", output: p_output, artifact_type: null, artifact_id: null, cost_micros: p_cost ?? null, error_code: skip.slice(0, 64), lease_owner: null, lease_until: null, finished_at: now() });
          for (const x of stepsOf(run.id)) if (x.condition === "review_revise" && x.status === "queued") Object.assign(x, { status: "skipped", error_code: skip.slice(0, 64), finished_at: now() });
        } else {
          Object.assign(s, {
            status: s.requires_approval ? "awaiting_approval" : "succeeded", output: p_output, artifact_type: artType, artifact_id: artId,
            cost_micros: p_cost ?? null, error_code: null, lease_owner: null, lease_until: null, finished_at: s.requires_approval ? null : now(),
          });
          if (s.kind === "review" && p_output?.verdict === "pass") {
            for (const x of stepsOf(run.id)) if (x.condition === "review_revise" && x.status === "queued") Object.assign(x, { status: "skipped", finished_at: now() });
          }
        }
        if (run.status !== "cancelled") {
          if (!skip && s.requires_approval) Object.assign(run, { status: "awaiting_approval", updated_at: now() });
          else if (stepsOf(run.id).every(done)) Object.assign(run, { status: "succeeded", updated_at: now(), finished_at: now() });
          else Object.assign(run, { status: "running", updated_at: now() });
        }
      } else {
        const code = (p_error_code || "internal").slice(0, 64);
        Object.assign(s, { status: "failed", output: p_output, error_code: code, cost_micros: p_cost ?? null, lease_owner: null, lease_until: null, finished_at: now() });
        if (run.status !== "cancelled") Object.assign(run, { status: "failed", error_code: code, updated_at: now(), finished_at: now() });
      }
      return true;
    },

    approve_workflow_step: ({ p_step_id, p_approval }) => {
      if (!p_approval || typeof p_approval !== "object" || Array.isArray(p_approval) || JSON.stringify(p_approval).length > 4000) return false;
      const s = steps.find((x) => x.id === p_step_id && ownRun(x.run_id) && x.status === "awaiting_approval");
      if (!s) return false;
      const run = ownRun(s.run_id);
      if (run.status !== "awaiting_approval") return false;
      Object.assign(s, { approval: p_approval, status: "succeeded", finished_at: now() });
      Object.assign(run, { status: "running", updated_at: now() });
      return true;
    },

    cancel_workflow_run: ({ p_run_id }) => {
      const run = ownRun(p_run_id);
      if (!run) return null;
      if (run.status === "succeeded" || run.status === "cancelled") return run.status;
      Object.assign(run, { status: "cancelled", updated_at: now(), finished_at: now() });
      for (const s of stepsOf(run.id)) if (s.status === "queued" || s.status === "awaiting_approval") Object.assign(s, { status: "cancelled", finished_at: now() });
      return "cancelled";
    },

    retry_workflow_step: ({ p_step_id }) => {
      const s = steps.find((x) => x.id === p_step_id && ownRun(x.run_id) && (x.status === "failed" || x.status === "outcome_unknown"));
      if (!s) return false;
      const run = ownRun(s.run_id);
      if (run.status !== "failed") return false;
      Object.assign(s, { status: "queued", error_code: null, attempt: 0, lease_owner: null, lease_until: null, started_at: null, finished_at: null });
      Object.assign(run, { status: "running", error_code: null, finished_at: null, updated_at: now() });
      return true;
    },
  };

  // הקריאה של הטבלאות — לפי ה-RLS: רק ריצות של המשתמש, ושלבים של ריצות שלו
  const tables = {
    workflow_runs: () => runs.filter((r) => r.user_id === userId),
    workflow_steps: () => steps.filter((s) => ownRun(s.run_id)),
    presentations: () => presentations.filter((p) => p.user_id === userId),
  };

  return { rpc, tables, runs, steps, presentations };
}
