"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardList, RotateCcw, Save } from "lucide-react";
import { Notice, Spinner } from "@/components/ui";
import { charCount } from "@/lib/documents/limits";
import { BRIEF_FIELDS, BRIEF_LABELS, EMPTY_BRIEF, MAX_BRIEF_FIELD_CHARS, parseBrief, type ProjectBrief as Brief } from "@/lib/projects/brief";

/** תשובת השרת: בריף תקין וגרסה — או null. נבדק לפני שנכנס ל-state (U3), עם אותה בדיקה של השרת */
function storedFrom(data: unknown): { brief: Brief; version: number } | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as { brief?: unknown; version?: unknown };
  const parsed = parseBrief(d.brief);
  if (!parsed.ok || typeof d.version !== "number" || !Number.isInteger(d.version)) return null;
  return { brief: parsed.brief, version: d.version };
}

/**
 * בריף הפרויקט בעמוד הפרויקט (המפרט V2, "בריף הפרויקט"): שישה שדות שהעוזר מקבל בכל שיחה בפרויקט. סגור — שורה אחת עם
 * כמה שדות מולאו; פתוח — טופס. נטען בנתיב משלו (app/api/projects/[id]/brief), כדי שתקלה בבריף לא תעצור את השיחות.
 *
 * השמירה שולחת את כל השדות יחד עם הגרסה שנטענה. אם הבריף נשמר בינתיים בלשונית אחרת, השרת מסרב (409) — הטיוטה נשארת
 * בטופס, ואפשר לטעון את הגרסה העדכנית. הדף עוטף את הרכיב ב-key={projectId}, כך שמעבר לפרויקט אחר מתחיל מאפס.
 *
 * revision (שלב 6) — עולה כשהמשתמש אישר הצעה של העוזר לעדכן את הבריף. אז הבריף נטען מחדש — אלא אם יש בטופס שינויים שלא
 * נשמרו: אותם לא מוחקים בשקט. במקום זה מוצג אותו מצב של שמירה בלשונית אחרת (conflict), עם הכפתור שטוען את הגרסה העדכנית.
 * כמה טעינות יכולות להיות בדרך בבת אחת (הטעינה הראשונה, revision, טעינה מחדש ביד) — רק האחרונה נכנסת (loadSeq).
 */
export function ProjectBrief({ projectId, revision = 0 }: { projectId: string; revision?: number }) {
  const url = `/api/projects/${projectId}/brief`;
  const [saved, setSaved] = useState<Brief | null>(null);
  const [draft, setDraft] = useState<Brief>(EMPTY_BRIEF);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");

  // הטיוטה שונה מהבריף השמור — מסונכרן בכל רינדור (למטה), כדי שגם effect וגם load אחרי await יקראו את המצב העדכני
  const dirtyRef = useRef(false);
  // מספר רץ של הטעינות: רק התשובה של הטעינה האחרונה נכנסת. טעינה ראשונה שעוד בדרך כשהעוזר מעדכן את הבריף (revision), או
  // כשהמשתמש לוחץ "טעינת הגרסה העדכנית", יכולה לחזור אחרי הטעינה החדשה — עם בריף וגרסה ישנים — ובלי זה הייתה דורסת אותם.
  // שמירה מוצלחת מקדמת אותו גם כן: מה שהשמירה החזירה חדש מכל טעינה שהתחילה לפניה
  const loadSeq = useRef(0);

  /** בריף שהעוזר עדכן, והטופס מחזיק שינויים שלא נשמרו: לא מוחקים אותם בשקט — אותו מצב של שמירה בלשונית אחרת */
  function keepDraftOnAssistantUpdate() {
    setConflict(true);
    setNotice("");
    setError("העוזר עדכן את הבריף, והשינויים שבטופס עוד לא נשמרו. אפשר לטעון את הגרסה העדכנית (הטיוטה תוחלף).");
  }

  /**
   * טוען את הבריף מהשרת. onlyIfClean — בטעינה שהעוזר הפעיל (revision): אם המשתמש התחיל לערוך בזמן שהבקשה הייתה בדרך, התשובה
   * לא נכנסת — לא הטיוטה, לא הבריף השמור ולא הגרסה — ומוצג המצב של התנגשות. מחזיר אם הבריף הוחל
   */
  async function load(signal?: { cancelled: boolean }, opts: { onlyIfClean?: boolean } = {}): Promise<boolean> {
    const mine = ++loadSeq.current;
    setError("");
    const res = await fetch(url, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    // הדף ירד, או שהתחילה טעינה (או הסתיימה שמירה) אחרי זו — התשובה הזו כבר לא העדכנית, ולא נכנסת
    if (signal?.cancelled || mine !== loadSeq.current) return false;
    if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "טעינת הבריף נכשלה.");
    const stored = storedFrom(data);
    if (!stored) throw new Error("טעינת הבריף נכשלה.");
    if (opts.onlyIfClean && dirtyRef.current) {
      keepDraftOnAssistantUpdate();
      return false;
    }
    setSaved(stored.brief);
    setDraft(stored.brief);
    setVersion(stored.version);
    setConflict(false);
    return true;
  }

  useEffect(() => {
    const signal = { cancelled: false };
    load(signal).catch((e) => { if (!signal.cancelled) setError(e instanceof Error ? e.message : "טעינת הבריף נכשלה."); });
    return () => { signal.cancelled = true; };
    // load תלוי רק ב-url, שנגזר מ-projectId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // revision עלה: העוזר עדכן את הבריף. הטיוטה נבדקת דרך ref, כדי שה-effect ירוץ רק כשהגרסה עולה ולא בכל הקלדה — לפני
  // הבקשה, ושוב כשהתשובה חוזרת (onlyIfClean): המשתמש יכול להתחיל לערוך בזמן שהיא בדרך
  useEffect(() => {
    if (!revision) return;
    if (dirtyRef.current) {
      keepDraftOnAssistantUpdate();
      return;
    }
    const signal = { cancelled: false };
    load(signal, { onlyIfClean: true })
      .then((applied) => { if (applied && !signal.cancelled) setNotice("הבריף עודכן לפי ההצעה שאישרתם."); })
      .catch((e) => { if (!signal.cancelled) setError(e instanceof Error ? e.message : "טעינת הבריף נכשלה."); });
    return () => { signal.cancelled = true; };
    // load תלוי רק ב-url; הטריגר הוא revision בלבד
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);

  async function save() {
    // הטיוטה כפי שנשלחה: השדות פתוחים לעריכה בזמן השמירה, ומה שנכתב בינתיים לא נמחק כשהתשובה חוזרת
    const sent = draft;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief: sent, version }) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setConflict(true);
        throw new Error(typeof data.error === "string" ? data.error : "הבריף השתנה בלשונית אחרת.");
      }
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "שמירת הבריף נכשלה.");
      const stored = storedFrom(data);
      if (!stored) throw new Error("שמירת הבריף נכשלה.");
      // טעינה שהתחילה לפני שהשמירה הסתיימה מביאה בריף ישן ממה שנשמר עכשיו — היא לא תיכנס (load בודק את המספר)
      loadSeq.current += 1;
      setSaved(stored.brief);
      // הטיוטה מתחלפת בגרסה שנשמרה (אחרי trim בשרת) רק אם לא נערכה מאז השליחה; אחרת העריכות החדשות נשארות, והן
      // יישמרו בשמירה הבאה, מהגרסה החדשה
      setDraft((current) => (BRIEF_FIELDS.every((f) => current[f] === sent[f]) ? stored.brief : current));
      setVersion(stored.version);
      setNotice("הבריף נשמר. העוזר ישתמש בו מההודעה הבאה.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "שמירת הבריף נכשלה.");
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    setBusy(true);
    try {
      // טעינה שהוחלפה בטעינה חדשה יותר לא הוחלה — אז גם לא אומרים שנטענה
      if (await load()) setNotice("נטענה הגרסה העדכנית של הבריף.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "טעינת הבריף נכשלה.");
    } finally {
      setBusy(false);
    }
  }

  const filled = saved ? BRIEF_FIELDS.filter((f) => saved[f].trim()).length : 0;
  const dirty = saved !== null && BRIEF_FIELDS.some((f) => draft[f] !== saved[f]);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  // התקרה נספרת כמו בשרת (parseBrief): בתווים, אחרי trim. לא maxLength — הוא סופר יחידות UTF-16, ואמוג'י נספר בו כשניים,
  // כך שהוא היה חוסם קלט תקין. מעל התקרה — הודעה ליד השדה, והשמירה מושבתת (סירוב, לא חיתוך)
  const tooLong = BRIEF_FIELDS.filter((f) => charCount(draft[f].trim()) > MAX_BRIEF_FIELD_CHARS);

  return (
    <section className="mk-panel mb-6 p-4 md:p-5" aria-labelledby="brief-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] bg-mk-primary/10 text-mk-primary"><ClipboardList size={15} /></span>
          <div>
            <h2 id="brief-title" className="text-[14.5px] font-semibold text-mk-fg">בריף הפרויקט</h2>
            <p className="text-xs text-mk-muted-ink">{saved === null && !error ? "טוען..." : `${filled} מתוך ${BRIEF_FIELDS.length} שדות מולאו. העוזר מקבל אותם בכל שיחה בפרויקט.`}</p>
          </div>
        </div>
        <button type="button" disabled={saved === null} aria-expanded={open} aria-controls="brief-form" onClick={() => setOpen((o) => !o)} className="mk-btn mk-btn-secondary mk-btn-sm">
          {open ? "סגירה" : filled ? "עריכת הבריף" : "מילוי הבריף"}
        </button>
      </div>

      {error && <Notice tone="error" role="alert" className="mt-4">{error}</Notice>}
      {conflict && <button type="button" disabled={busy} onClick={reload} className="mk-btn mk-btn-ghost mk-btn-sm mt-2"><RotateCcw size={14} />טעינת הגרסה העדכנית (הטיוטה תוחלף)</button>}
      <div role="status">{notice && <Notice role="none" className="mt-4">{notice}</Notice>}</div>

      {open && saved !== null && (
        <form id="brief-form" className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="grid gap-4 md:grid-cols-2">
            {BRIEF_FIELDS.map((f) => (
              <label key={f} className="block">
                <span className="mk-label">{BRIEF_LABELS[f].label}</span>
                <textarea
                  dir="auto"
                  rows={2}
                  value={draft[f]}
                  onChange={(e) => { setDraft((d) => ({ ...d, [f]: e.target.value })); setNotice(""); }}
                  placeholder={`למשל: ${BRIEF_LABELS[f].example}`}
                  aria-invalid={tooLong.includes(f) || undefined}
                  aria-describedby={tooLong.includes(f) ? `brief-${f}-error` : undefined}
                  className="mk-input min-h-[46px]"
                />
                {tooLong.includes(f) && (
                  <span id={`brief-${f}-error`} className="mt-1 block text-xs text-mk-accent-ink">
                    {`ארוך מדי: ${charCount(draft[f].trim()).toLocaleString("he-IL")} תווים, ועד ${MAX_BRIEF_FIELD_CHARS.toLocaleString("he-IL")}.`}
                  </span>
                )}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={busy || !dirty || tooLong.length > 0} className="mk-btn mk-btn-primary">{busy ? <Spinner /> : <Save size={15} />}שמירת הבריף</button>
            {dirty && <button type="button" disabled={busy} onClick={() => { setDraft(saved); setError(""); setConflict(false); }} className="mk-btn mk-btn-ghost">ביטול השינויים</button>}
          </div>
        </form>
      )}
    </section>
  );
}
