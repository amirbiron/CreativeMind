"use client";
import { OUTLINE_LIMITS, type Block } from "@/lib/studio/deck-outline";

/**
 * עריכת בלוק אחד של שקופית (Presentation Studio V2, שלב 2א): שדה לכל טקסט שהבלוק מכיל, לפי הסוג שלו. המבנה עצמו — סוג הבלוק,
 * מספר הנקודות, העמודות והשלבים — לא משתנה כאן: הוספה והסרה של בלוקים ופריטים שייכות לשלב 5, יחד עם העיצוב מחדש של השקופית
 * שנערכה (docs/presentation-studio-v2.md). התקרות מ-OUTLINE_LIMITS — אותן תקרות שהשרת בודק (isDeckOutline).
 *
 * שדה רשות שהתרוקן נשמר כחסר (undefined) ולא כמחרוזת ריקה: הבדיקה דוחה שדה רשות ריק, כמו שהיא דוחה אותו מהמודל.
 */

export const BLOCK_LABELS: Record<Block["type"], string> = {
  statement: "משפט", points: "נקודות", quote: "ציטוט", stat: "נתון", comparison: "השוואה", process: "תהליך", data: "נתונים לגרף",
};

const S = OUTLINE_LIMITS.shortChars;
const T = OUTLINE_LIMITS.textChars;

function Field({ label, value, max, multiline, onChange }: { label: string; value: string | undefined; max: number; multiline?: boolean; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mk-label">{label}</span>
      {multiline
        ? <textarea aria-label={label} dir="auto" maxLength={max} value={value ?? ""} onChange={(e) => onChange(e.target.value)} className="mk-input min-h-20" />
        : <input aria-label={label} dir="auto" maxLength={max} value={value ?? ""} onChange={(e) => onChange(e.target.value)} className="mk-input" />}
    </label>
  );
}

// שדה רשות: ריק ← undefined
const optional = (v: string) => (v === "" ? undefined : v);

/** ערך מספרי של נקודה בגרף: מתעדכן רק כשמה שהוקלד הוא מספר סופי (U3); בזמן ההקלדה (למשל "-" או שדה ריק) הערך הקודם נשאר */
function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="mk-label">{label}</span>
      <input aria-label={label} type="number" inputMode="decimal" defaultValue={value} dir="ltr"
        onChange={(e) => { const n = Number(e.target.value); if (e.target.value.trim() !== "" && Number.isFinite(n)) onChange(n); }} className="mk-input font-mono" />
    </label>
  );
}

/**
 * השדות של בלוק. n — מספר הבלוק בשקופית (מ-1) כשיש בה יותר מבלוק אחד, ו-0 כשיש בה בלוק אחד: אז התוויות בלי מספר. onChange מקבל בלוק חדש — העורך לא משנה את
 * הבלוק הקיים במקומו. NumberField לא מבוקר (defaultValue), ולכן ה-key שלו הוא מזהה הנקודה: במעבר לשקופית אחרת הוא נבנה מחדש
 */
export function OutlineBlockFields({ block, n, onChange }: { block: Block; n: number; onChange: (b: Block) => void }) {
  const tag = n > 0 ? ` (${n})` : "";
  switch (block.type) {
    case "statement":
      return <Field label={`משפט${tag}`} value={block.text} max={T} multiline onChange={(text) => onChange({ ...block, text })} />;
    case "points":
      return <div className="space-y-2">{block.items.map((it, i) => (
        <Field key={it.id} label={`נקודה ${i + 1}${tag}`} value={it.text} max={T}
          onChange={(text) => onChange({ ...block, items: block.items.map((x, j) => (j === i ? { ...x, text } : x)) })} />
      ))}</div>;
    case "quote":
      return <div className="space-y-2">
        <Field label={`ציטוט${tag}`} value={block.text} max={T} multiline onChange={(text) => onChange({ ...block, text })} />
        <Field label={`מי אמר${tag}`} value={block.attribution} max={S} onChange={(attribution) => onChange({ ...block, attribution })} />
      </div>;
    case "stat":
      return <div className="grid gap-2 sm:grid-cols-2">
        <Field label={`המספר${tag}`} value={block.value} max={S} onChange={(value) => onChange({ ...block, value })} />
        <Field label={`מה הוא מודד${tag}`} value={block.label} max={S} onChange={(label) => onChange({ ...block, label })} />
        <Field label={`הקשר (רשות)${tag}`} value={block.context} max={T} onChange={(v) => onChange({ ...block, context: optional(v) })} />
        <Field label={`מקור${tag}`} value={block.source} max={T} onChange={(source) => onChange({ ...block, source })} />
      </div>;
    case "comparison":
      return <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">{block.columns.map((col, c) => (
          <div key={col.id} className="space-y-2 rounded-[10px] border border-mk-border p-2.5">
            <Field label={`עמודה ${c + 1}${tag}`} value={col.label} max={S}
              onChange={(label) => onChange({ ...block, columns: block.columns.map((x, j) => (j === c ? { ...x, label } : x)) })} />
            {col.items.map((it, i) => (
              <Field key={it.id} label={`עמודה ${c + 1}, פריט ${i + 1}${tag}`} value={it.text} max={T}
                onChange={(text) => onChange({ ...block, columns: block.columns.map((x, j) => (j === c ? { ...x, items: x.items.map((y, k) => (k === i ? { ...y, text } : y)) } : x)) })} />
            ))}
          </div>
        ))}</div>
        <Field label={`המסקנה (רשות)${tag}`} value={block.verdict} max={T} onChange={(v) => onChange({ ...block, verdict: optional(v) })} />
      </div>;
    case "process":
      return <div className="space-y-2">{block.steps.map((st, i) => (
        <div key={st.id} className="grid gap-2 sm:grid-cols-2">
          <Field label={`שלב ${i + 1}${tag}`} value={st.label} max={S}
            onChange={(label) => onChange({ ...block, steps: block.steps.map((x, j) => (j === i ? { ...x, label } : x)) })} />
          <Field label={`פירוט שלב ${i + 1} (רשות)${tag}`} value={st.detail} max={T}
            onChange={(v) => onChange({ ...block, steps: block.steps.map((x, j) => (j === i ? { ...x, detail: optional(v) } : x)) })} />
        </div>
      ))}</div>;
    case "data":
      return <div className="space-y-3">
        <Field label={`יחידה${tag}`} value={block.unit} max={S} onChange={(unit) => onChange({ ...block, unit })} />
        {block.series.map((se, s) => (
          <div key={se.id} className="space-y-2 rounded-[10px] border border-mk-border p-2.5">
            <Field label={`סדרה ${s + 1}${tag}`} value={se.label} max={S}
              onChange={(label) => onChange({ ...block, series: block.series.map((x, j) => (j === s ? { ...x, label } : x)) })} />
            {se.points.map((pt, i) => (
              <div key={pt.id} className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
                <Field label={`סדרה ${s + 1}, תווית ${i + 1}${tag}`} value={pt.label} max={S}
                  onChange={(label) => onChange({ ...block, series: block.series.map((x, j) => (j === s ? { ...x, points: x.points.map((y, k) => (k === i ? { ...y, label } : y)) } : x)) })} />
                <NumberField key={pt.id} label={`סדרה ${s + 1}, ערך ${i + 1}${tag}`} value={pt.value}
                  onChange={(value) => onChange({ ...block, series: block.series.map((x, j) => (j === s ? { ...x, points: x.points.map((y, k) => (k === i ? { ...y, value } : y)) } : x)) })} />
              </div>
            ))}
          </div>
        ))}
        <Field label={`מקור${tag}`} value={block.source} max={T} onChange={(source) => onChange({ ...block, source })} />
        <Field label={`המסקנה${tag}`} value={block.takeaway} max={T} onChange={(takeaway) => onChange({ ...block, takeaway })} />
      </div>;
  }
}
