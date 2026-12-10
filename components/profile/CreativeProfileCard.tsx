"use client";

import { useEffect, useState } from "react";
import { RotateCcw, Save, Trash2 } from "lucide-react";
import { Notice, Spinner } from "@/components/ui";

/** אותה תקרה כמו בשרת (CREATIVE_PROFILE_MAX ב-lib/profile/creative.ts) */
const MAX = 2000;

/**
 * "הפרופיל היצירתי שלי" בהגדרות (פיצ'ר ההשראה): שדה טקסט חופשי אחד, אופציונלי, שהמודל מקבל כשמבקשים השראה.
 *
 * השמירה נשלחת עם הגרסה שהטופס נטען ממנה (baseVersion). אם הפרופיל נשמר בינתיים בלשונית אחרת, השרת מחזיר 409 ולא דורס:
 * הטקסט שהמשתמש כתב נשאר בטופס, ואפשר לטעון את הגרסה העדכנית בלחיצה — רק אם בוחרים בזה (U5). "מחיקה" מנקה את הטופס, והשמירה
 * מוחקת מהחשבון — כדי שלחיצה אחת לא תמחק טקסט בלי אפשרות לחזור.
 *
 * עד שהפרופיל נטען (version עדיין null) אין גרסה לשמור מולה, ולכן גם תיבת הטקסט נעולה — אחרת אפשר היה להקליד טקסט שאין דרך
 * לשמור. טעינה שנכשלה נשארת על המסך עם "נסו שוב" (loadError נפרד מ-message, שמתנקה בכל הקלדה).
 */
export function CreativeProfileCard() {
  const [text, setText] = useState("");
  const [version, setVersion] = useState<number | null>(null);
  const [busy, setBusy] = useState<"" | "load" | "save">("load");
  const [message, setMessage] = useState<{ tone: "neutral" | "error"; text: string } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [loadError, setLoadError] = useState("");
  const loaded = version !== null;

  async function load(cancelled: () => boolean = () => false) {
    setBusy("load");
    setLoadError("");
    try {
      const res = await fetch("/api/account/creative-profile", { cache: "no-store" });
      const data: unknown = await res.json().catch(() => null);
      if (cancelled()) return;
      const d = (typeof data === "object" && data !== null ? data : {}) as { text?: unknown; version?: unknown; error?: unknown };
      if (!res.ok || typeof d.text !== "string" || typeof d.version !== "number") throw new Error(typeof d.error === "string" ? d.error : "");
      setText(d.text);
      setVersion(d.version);
      setConflict(false);
      setMessage(null);
    } catch (e) {
      if (!cancelled()) setLoadError(e instanceof Error && e.message ? e.message : "טעינת הפרופיל היצירתי נכשלה.");
    } finally {
      if (!cancelled()) setBusy("");
    }
  }

  useEffect(() => {
    let cancelled = false;
    void load(() => cancelled);
    return () => { cancelled = true; };
  }, []);

  async function save() {
    if (version === null) return;
    setBusy("save");
    setMessage(null);
    try {
      const res = await fetch("/api/account/creative-profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, baseVersion: version }) });
      const data: unknown = await res.json().catch(() => null);
      const d = (typeof data === "object" && data !== null ? data : {}) as { text?: unknown; version?: unknown; error?: unknown };
      if (res.status === 409) {
        setConflict(true);
        setMessage({ tone: "error", text: typeof d.error === "string" ? d.error : "הפרופיל עודכן בינתיים בלשונית אחרת." });
        return;
      }
      // הצלחה רק כשהשרת החזיר את הגרסה החדשה (K11)
      if (!res.ok || typeof d.version !== "number" || typeof d.text !== "string") throw new Error(typeof d.error === "string" ? d.error : "");
      setVersion(d.version);
      setText(d.text);
      setConflict(false);
      setLoadError("");
      setMessage({ tone: "neutral", text: d.text ? "הפרופיל היצירתי נשמר." : "הפרופיל היצירתי נמחק." });
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error && e.message ? e.message : "השמירה נכשלה. נסו שוב." });
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="mk-card mt-5 space-y-3 p-5 md:p-6" aria-labelledby="creative-profile-title">
      <h2 id="creative-profile-title" className="text-[15px] text-mk-fg">הפרופיל היצירתי שלי</h2>
      <p className="text-sm leading-6 text-mk-muted-ink">«ספרו ל-CreativeMind קצת על עצמכם, כדי שיוכל להציע לכם רעיונות שמתאימים לכם באמת.»</p>
      <label className="block">
        <span className="mk-label">תחומי עניין, סגנונות שאתם אוהבים, מה כבר יצרתם ומה הייתם רוצים ליצור</span>
        <textarea dir="auto" aria-label="הפרופיל היצירתי" disabled={busy === "load" || !loaded} value={text} maxLength={MAX} onChange={(e) => { setText(e.target.value); setMessage(null); }}
          placeholder="למשל: מעצב מוצר, אוהב טיפוגרפיה ומוזיקה אלקטרונית, כותב בלוג על בישול, ותמיד רציתי לעשות קומיקס קצר." className="mk-input min-h-32"/>
      </label>
      <p className="mk-meta">{Array.from(text).length}/{MAX} · אופציונלי — ההשראה עובדת גם בלי</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy !== "" || !loaded} onClick={() => void save()} className="mk-btn mk-btn-primary">{busy === "save" ? <Spinner/> : <Save size={15}/>}שמירת הפרופיל</button>
        <button type="button" disabled={busy !== "" || !loaded || !text} onClick={() => { setText(""); setMessage({ tone: "neutral", text: "הטקסט נוקה מהטופס. השמירה תמחק אותו גם מהחשבון." }); }} className="mk-btn mk-btn-ghost"><Trash2 size={15}/>מחיקה</button>
        {conflict && <button type="button" disabled={busy !== ""} onClick={() => void load()} className="mk-btn mk-btn-secondary"><RotateCcw size={15}/>טעינת הגרסה העדכנית</button>}
        {loadError && !loaded && busy === "" && <button type="button" onClick={() => void load()} className="mk-btn mk-btn-secondary"><RotateCcw size={15}/>נסו שוב</button>}
      </div>
      {busy === "load" && <p className="flex items-center gap-2 text-sm text-mk-muted-ink"><Spinner/>טוען...</p>}
      <div role="status">
        {loadError && <Notice role="none" tone="error">{loadError}</Notice>}
        {message && <Notice role="none" tone={message.tone}>{message.text}</Notice>}
      </div>
    </section>
  );
}
