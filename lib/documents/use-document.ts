"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AUTO_VERSION_IDLE_MS, MAX_CONTENT_CHARS, charCount, type VersionReason } from "./limits";

/**
 * מצב של מסמך פתוח בעורך: טעינה, שמירה אוטומטית, גרסאות והתנגשויות.
 *
 * **שמירה אוטומטית.** כמה שניות אחרי שההקלדה נעצרת, וגם כשהלשונית מוסתרת. השמירות עוברות בתור אחד, כך שבכל רגע יש
 * לכל היותר בקשה אחת בדרך, וכל בקשה נשלחת עם ה-revision שהשרת החזיר לקודמת. זה מסדר את הכותב היחיד; **בין לשוניות
 * ומכשירים** מגן השרת: save_document משווה את ה-revision תחת נעילת שורה, ושמירה מעותק ישן מקבלת 409 ולא דורסת.
 *
 * **התנגשות.** אחרי 409 השמירה האוטומטית נעצרת, והמשתמש בוחר: לשמור את העותק שלו (הטקסט שבשרת נשמר קודם כגרסה),
 * או לטעון את העדכני (העותק המקומי נשמר קודם כגרסה). בשתי הדרכים שום טקסט לא הולך לאיבוד.
 *
 * **גרסה אוטומטית.** אחרי 10 דקות בלי עריכה, וביציאה מהעורך (מעבר לעמוד אחר באפליקציה, או סגירת הלשונית — לא מעבר
 * בין לשוניות), נשמרת גרסה מסוג 'auto' — רק אם הייתה עריכה מאז הגרסה האוטומטית הקודמת. היא עוברת באותו תור: קודם נשמר
 * מה שממתין, ואז השרת מצלם את המסמך כפי שהוא שמור (checkpoint_document), רק כשהוא שונה מהגרסה האחרונה, ובלי לשנות את
 * revision. בסגירת לשונית זה במאמץ סביר: הדפדפן יכול לעצור בקשה שעוד לא יצאה.
 */

export type DocumentData = {
  id: string;
  title: string;
  content: string;
  project_id: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

export type VersionRow = { id: string; title: string; reason: VersionReason; created_at: string };

export type SaveStatus = "saved" | "dirty" | "saving" | "error" | "too_long" | "conflict";

type SaveOptions = { versionReason?: Extract<VersionReason, "manual" | "before_ai">; snapshotReason?: "before_overwrite"; baseRevision?: number };

const AUTOSAVE_DELAY_MS = 1200;
const RETRY_DELAYS_MS = [5_000, 10_000, 20_000, 60_000];

async function json(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function errorText(data: Record<string, unknown>, fallback: string) {
  return typeof data.error === "string" ? data.error : fallback;
}

export function useDocument(id: string) {
  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "unauthorized" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [title, setTitleState] = useState("");
  const [content, setContentState] = useState("");
  const [projectId, setProjectIdState] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [saveError, setSaveError] = useState("");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [versions, setVersions] = useState<VersionRow[]>([]);

  // הערכים העדכניים, לתור השמירה — שרץ מחוץ למחזור הרינדור
  const titleRef = useRef("");
  const contentRef = useRef("");
  const saved = useRef({ title: "", content: "", revision: 0 });
  const conflictRevision = useRef<number | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<number | null>(null);
  const failures = useRef(0);
  // גרסה אוטומטית: מונה עריכות, והמונה כפי שהיה בגרסה האוטומטית האחרונה שהצליחה
  const edits = useRef(0);
  const checkpointedEdits = useRef(0);
  const idleTimer = useRef<number | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // נשען רק על refs, ולכן יציב לאורך כל חיי הרכיב
  const isDirty = useCallback(() =>
    (titleRef.current.trim() || saved.current.title) !== saved.current.title || contentRef.current !== saved.current.content, []);

  // התור נקרא מתוך טיימר; ה-ref מחזיק את הגרסה האחרונה של enqueue, כדי שהטיימר לא ייקשר לסגירה ישנה
  const enqueueRef = useRef<(opts?: SaveOptions) => Promise<boolean>>(() => Promise.resolve(false));
  const schedule = useCallback((delay: number) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void enqueueRef.current();
    }, delay);
  }, []);

  const refreshVersions = useCallback(async () => {
    const res = await fetch(`/api/documents/${id}/versions`, { cache: "no-store" });
    const data = await json(res);
    if (res.ok && alive.current) setVersions((data.versions as VersionRow[]) ?? []);
  }, [id]);

  const adopt = useCallback((doc: Pick<DocumentData, "title" | "content" | "revision" | "updated_at">) => {
    saved.current = { title: doc.title, content: doc.content, revision: doc.revision };
    titleRef.current = doc.title;
    contentRef.current = doc.content;
    setTitleState(doc.title);
    setContentState(doc.content);
    setSavedAt(doc.updated_at);
    conflictRevision.current = null;
    setStatus("saved");
    setSaveError("");
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/documents/${id}`, { cache: "no-store" });
        const data = await json(res);
        if (cancelled) return;
        if (res.status === 404) return setPhase("missing");
        if (res.status === 401) return setPhase("unauthorized");
        if (!res.ok) throw new Error(errorText(data, "טעינת המסמך נכשלה."));
        const doc = data.document as DocumentData;
        adopt(doc);
        setProjectIdState(doc.project_id);
        setPhase("ready");
        void refreshVersions();
      } catch (e) {
        if (cancelled) return;
        setLoadError(e instanceof Error ? e.message : "טעינת המסמך נכשלה.");
        setPhase("error");
      }
    })();
    return () => { cancelled = true; };
  }, [id, adopt, refreshVersions]);

  // שמירה אחת. רצה רק מתוך התור, ולכן אין שתי שמירות במקביל.
  const doSave = useCallback(async (opts: SaveOptions): Promise<boolean> => {
    if (conflictRevision.current !== null && opts.snapshotReason !== "before_overwrite") return false;
    const sentTitle = titleRef.current.trim() || saved.current.title;
    const sentContent = contentRef.current;
    if (!opts.versionReason && !opts.snapshotReason && sentTitle === saved.current.title && sentContent === saved.current.content) {
      if (alive.current) setStatus("saved");
      return true;
    }
    if (charCount(sentContent) > MAX_CONTENT_CHARS) {
      if (alive.current) setStatus("too_long");
      return false;
    }
    if (alive.current) setStatus("saving");
    try {
      const res = await fetch(`/api/documents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          baseRevision: opts.baseRevision ?? saved.current.revision,
          title: sentTitle,
          content: sentContent,
          versionReason: opts.versionReason,
          snapshotReason: opts.snapshotReason,
        }),
      });
      const data = await json(res);
      if (res.status === 409) {
        conflictRevision.current = Number(data.revision);
        if (alive.current) setStatus("conflict");
        return false;
      }
      if (res.status === 413) {
        if (alive.current) { setStatus("too_long"); setSaveError(errorText(data, "המסמך ארוך מדי לשמירה.")); }
        return false;
      }
      if (!res.ok) throw new Error(errorText(data, "השמירה נכשלה."));
      saved.current = { title: sentTitle, content: sentContent, revision: Number(data.revision) };
      conflictRevision.current = null;
      failures.current = 0;
      if (!alive.current) return true;
      setSavedAt(String(data.updated_at));
      setSaveError("");
      if (opts.versionReason || opts.snapshotReason) void refreshVersions();
      // שינויים שהוקלדו בזמן שהבקשה הייתה בדרך — עוד שמירה
      if (isDirty()) {
        setStatus("dirty");
        schedule(AUTOSAVE_DELAY_MS);
      } else {
        setStatus("saved");
      }
      return true;
    } catch (e) {
      if (!alive.current) return false;
      setStatus("error");
      setSaveError(e instanceof Error ? e.message : "השמירה נכשלה.");
      const delay = RETRY_DELAYS_MS[Math.min(failures.current, RETRY_DELAYS_MS.length - 1)];
      failures.current++;
      schedule(delay);
      return false;
    }
  }, [id, refreshVersions, schedule, isDirty]);

  const enqueue = useCallback((opts: SaveOptions = {}): Promise<boolean> => {
    const run = queue.current.then(() => doSave(opts));
    // התור ממשיך גם אחרי כשל: run עצמו לא נדחה (doSave תופסת), אבל זה מבטיח את זה גם לשינויים עתידיים
    queue.current = run.catch(() => false);
    return run;
  }, [doSave]);
  useEffect(() => { enqueueRef.current = enqueue; }, [enqueue]);

  /**
   * גרסה אוטומטית: באותו תור — קודם שמירה של מה שממתין, ואז צילום בשרת. לא נשלחת כשאין עריכה מאז הקודמת, בזמן התנגשות,
   * או כשהשמירה לא הצליחה (המסמך ארוך מדי, תקלה). כשל בצילום לא מוצג למשתמש: זו רשת ביטחון ולא פעולה שלו, והעריכה הבאה
   * תנסה שוב (המונה לא מתקדם) — אבל הוא נרשם בקונסול, כדי שיהיה לו זכר.
   */
  const checkpoint = useCallback((): Promise<boolean> => {
    const at = edits.current;
    if (at === checkpointedEdits.current || conflictRevision.current !== null) return Promise.resolve(false);
    const run = queue.current.then(() => doSave({})).then(async (savedOk) => {
      if (!savedOk || conflictRevision.current !== null) return false;
      const res = await fetch(`/api/documents/${id}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "checkpoint" }),
      });
      const data = await json(res);
      if (!res.ok) {
        console.warn(`[documents] גרסה אוטומטית נכשלה (${res.status})`);
        return false;
      }
      checkpointedEdits.current = Math.max(checkpointedEdits.current, at);
      if (data.created === true && alive.current) void refreshVersions();
      return true;
    });
    queue.current = run.catch((e) => { console.warn("[documents] גרסה אוטומטית נכשלה", e); return false; });
    return run.catch(() => false);
  }, [id, doSave, refreshVersions]);
  const checkpointRef = useRef(checkpoint);
  useEffect(() => { checkpointRef.current = checkpoint; }, [checkpoint]);

  // כל עריכה מתחילה מחדש את 10 הדקות. השעון קורא דרך ה-ref, כדי לא להיקשר לסגירה ישנה
  const noteEdit = useCallback(() => {
    edits.current++;
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => {
      idleTimer.current = null;
      void checkpointRef.current();
    }, AUTO_VERSION_IDLE_MS);
  }, []);

  const setTitle = useCallback((value: string) => {
    titleRef.current = value;
    setTitleState(value);
    noteEdit();
    if (conflictRevision.current !== null) return;
    setStatus(isDirty() ? "dirty" : "saved");
    schedule(AUTOSAVE_DELAY_MS);
  }, [isDirty, schedule, noteEdit]);

  const setContent = useCallback((value: string) => {
    contentRef.current = value;
    setContentState(value);
    noteEdit();
    if (conflictRevision.current !== null) return;
    setStatus(charCount(value) > MAX_CONTENT_CHARS ? "too_long" : isDirty() ? "dirty" : "saved");
    schedule(AUTOSAVE_DELAY_MS);
  }, [isDirty, schedule, noteEdit]);

  /** שמירה עכשיו, אחרי מה שכבר בתור. עם versionReason נשמרת גם גרסה של הטקסט. */
  const save = useCallback((versionReason?: "manual" | "before_ai") => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    return enqueue({ versionReason });
  }, [enqueue]);

  // לשונית שמוסתרת או נסגרת: שומרים עכשיו, ומזהירים לפני יציאה עם שינויים שלא נשמרו
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden" && isDirty()) void save(); };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty() || conflictRevision.current !== null) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    // יציאה מהעורך בסגירת הלשונית או במעבר לאתר אחר — גרסה אוטומטית (לא בהסתרה: מעבר בין לשוניות הוא לא יציאה)
    const onPageHide = () => { void checkpointRef.current(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", onPageHide);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [save, isDirty]);

  // יציאה מהעורך בתוך האפליקציה (מעבר לעמוד אחר): גרסה אוטומטית, והשעון של 10 הדקות נעצר
  useEffect(() => () => {
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    void checkpointRef.current();
  }, []);

  /** אחרי 409: לשמור את העותק המקומי (הטקסט שבשרת נשמר קודם כגרסה), או לטעון את העדכני (המקומי נשמר כגרסה). */
  const resolveConflict = useCallback(async (choice: "mine" | "theirs"): Promise<boolean> => {
    const base = conflictRevision.current;
    if (base === null) return true;
    if (choice === "mine") {
      return enqueue({ snapshotReason: "before_overwrite", baseRevision: base });
    }
    try {
      const snap = await fetch(`/api/documents/${id}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "snapshot", title: titleRef.current.trim() || saved.current.title, content: contentRef.current }),
      });
      if (!snap.ok) throw new Error(errorText(await json(snap), "שמירת העותק המקומי נכשלה."));
      const res = await fetch(`/api/documents/${id}`, { cache: "no-store" });
      const data = await json(res);
      if (!res.ok) throw new Error(errorText(data, "טעינת המסמך נכשלה."));
      if (!alive.current) return true;
      const doc = data.document as DocumentData;
      adopt(doc);
      setProjectIdState(doc.project_id);
      void refreshVersions();
      return true;
    } catch (e) {
      if (alive.current) setSaveError(e instanceof Error ? e.message : "הפעולה נכשלה.");
      return false;
    }
  }, [id, enqueue, adopt, refreshVersions]);

  const loadVersion = useCallback(async (versionId: string) => {
    const res = await fetch(`/api/documents/${id}/versions?versionId=${encodeURIComponent(versionId)}`, { cache: "no-store" });
    const data = await json(res);
    if (!res.ok) throw new Error(errorText(data, "טעינת הגרסה נכשלה."));
    return data.version as VersionRow & { content: string };
  }, [id]);

  /** שחזור גרסה: קודם שומרים מה שבתור, ואז השרת שומר את הטקסט הנוכחי כגרסה ומחליף אותו בגרסה — באותה טרנזקציה. */
  const restore = useCallback(async (versionId: string): Promise<string | null> => {
    await save();
    if (conflictRevision.current !== null) return "המסמך עודכן במקום אחר. פתרו את ההתנגשות לפני שחזור.";
    const run = queue.current.then(async () => {
      const res = await fetch(`/api/documents/${id}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "restore",
          versionId,
          baseRevision: saved.current.revision,
          title: titleRef.current.trim() || saved.current.title,
          content: contentRef.current,
        }),
      });
      const data = await json(res);
      if (res.status === 409) {
        conflictRevision.current = Number(data.revision);
        if (alive.current) setStatus("conflict");
        return "המסמך עודכן במקום אחר. פתרו את ההתנגשות לפני שחזור.";
      }
      if (!res.ok) return errorText(data, "שחזור הגרסה נכשל.");
      if (alive.current) {
        adopt({ title: String(data.title), content: String(data.content), revision: Number(data.revision), updated_at: String(data.updated_at) });
        void refreshVersions();
      }
      return null;
    });
    queue.current = run.catch(() => null);
    return run.catch(() => "שחזור הגרסה נכשל.");
  }, [id, save, adopt, refreshVersions]);

  const setProject = useCallback(async (next: string | null): Promise<string | null> => {
    const res = await fetch(`/api/documents/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "project", projectId: next }),
    });
    const data = await json(res);
    if (!res.ok) return errorText(data, "שינוי הפרויקט נכשל.");
    if (alive.current) setProjectIdState((data.projectId as string | null) ?? null);
    return null;
  }, [id]);

  return {
    phase, loadError, title, content, projectId, status, saveError, savedAt, versions,
    setTitle, setContent, setProject, save, resolveConflict, loadVersion, restore, refreshVersions,
  };
}
