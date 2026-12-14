"use client";
import { Plus, X } from "lucide-react";
import { OUTLINE_LIMITS, type Block } from "@/lib/studio/deck-outline";
import { newColumn, newItem, newPoint, newSeries, newStep } from "@/lib/studio/outline-edit";

/**
 * עריכת בלוק אחד של שקופית (Presentation Studio V2, שלב 2א): שדה לכל טקסט שהבלוק מכיל, לפי הסוג שלו. משלב 5 — גם הוספה והסרה של
 * פריטים בכל רשימה (נקודות, עמודות ופריטים בהשוואה, שלבים, סדרות ונקודות בגרף), בגבולות של OUTLINE_LIMITS — אותם גבולות שהשרת בודק
 * (isDeckOutline): כפתור ההסרה רק מעל המינימום, וכפתור ההוספה רק מתחת לתקרה. פריט חדש — עם טקסט התחלתי (outline-edit.ts). סוג הבלוק
 * לא משתנה כאן; הוספה והסרה של בלוקים — בעורך.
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

const without = <T,>(list: T[], i: number) => list.filter((_, j) => j !== i);

/** הסרת פריט מרשימה — רק כשיש בה יותר מהמינימום */
function Remove({ label, show, onClick }: { label: string; show: boolean; onClick: () => void }) {
  if (!show) return null;
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="mk-btn mk-btn-ghost mk-btn-sm shrink-0 self-end"><X size={14} aria-hidden /></button>;
}
/** הוספת פריט לרשימה — רק כשהיא מתחת לתקרה */
function Add({ label, show, onClick }: { label: string; show: boolean; onClick: () => void }) {
  if (!show) return null;
  return <button type="button" onClick={onClick} className="mk-btn mk-btn-ghost mk-btn-sm"><Plus size={14} aria-hidden />{label}</button>;
}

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
        <div key={it.id} className="flex gap-2">
          <div className="min-w-0 flex-1"><Field label={`נקודה ${i + 1}${tag}`} value={it.text} max={T}
            onChange={(text) => onChange({ ...block, items: block.items.map((x, j) => (j === i ? { ...x, text } : x)) })} /></div>
          <Remove label={`הסרת נקודה ${i + 1}${tag}`} show={block.items.length > OUTLINE_LIMITS.points.min} onClick={() => onChange({ ...block, items: without(block.items, i) })} />
        </div>
      ))}
        <Add label={`הוספת נקודה${tag}`} show={block.items.length < OUTLINE_LIMITS.points.max} onClick={() => onChange({ ...block, items: [...block.items, newItem()] })} />
      </div>;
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
            <div className="flex gap-2">
              <div className="min-w-0 flex-1"><Field label={`עמודה ${c + 1}${tag}`} value={col.label} max={S}
                onChange={(label) => onChange({ ...block, columns: block.columns.map((x, j) => (j === c ? { ...x, label } : x)) })} /></div>
              <Remove label={`הסרת עמודה ${c + 1}${tag}`} show={block.columns.length > OUTLINE_LIMITS.comparisonColumns.min} onClick={() => onChange({ ...block, columns: without(block.columns, c) })} />
            </div>
            {col.items.map((it, i) => (
              <div key={it.id} className="flex gap-2">
                <div className="min-w-0 flex-1"><Field label={`עמודה ${c + 1}, פריט ${i + 1}${tag}`} value={it.text} max={T}
                  onChange={(text) => onChange({ ...block, columns: block.columns.map((x, j) => (j === c ? { ...x, items: x.items.map((y, k) => (k === i ? { ...y, text } : y)) } : x)) })} /></div>
                <Remove label={`הסרת פריט ${i + 1} מעמודה ${c + 1}${tag}`} show={col.items.length > OUTLINE_LIMITS.comparisonItems.min}
                  onClick={() => onChange({ ...block, columns: block.columns.map((x, j) => (j === c ? { ...x, items: without(x.items, i) } : x)) })} />
              </div>
            ))}
            <Add label={`הוספת פריט לעמודה ${c + 1}${tag}`} show={col.items.length < OUTLINE_LIMITS.comparisonItems.max}
              onClick={() => onChange({ ...block, columns: block.columns.map((x, j) => (j === c ? { ...x, items: [...x.items, newItem("פריט חדש")] } : x)) })} />
          </div>
        ))}</div>
        <Add label={`הוספת עמודה${tag}`} show={block.columns.length < OUTLINE_LIMITS.comparisonColumns.max} onClick={() => onChange({ ...block, columns: [...block.columns, newColumn()] })} />
        <Field label={`המסקנה (רשות)${tag}`} value={block.verdict} max={T} onChange={(v) => onChange({ ...block, verdict: optional(v) })} />
      </div>;
    case "process":
      return <div className="space-y-2">{block.steps.map((st, i) => (
        <div key={st.id} className="flex gap-2">
          <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
            <Field label={`שלב ${i + 1}${tag}`} value={st.label} max={S}
              onChange={(label) => onChange({ ...block, steps: block.steps.map((x, j) => (j === i ? { ...x, label } : x)) })} />
            <Field label={`פירוט שלב ${i + 1} (רשות)${tag}`} value={st.detail} max={T}
              onChange={(v) => onChange({ ...block, steps: block.steps.map((x, j) => (j === i ? { ...x, detail: optional(v) } : x)) })} />
          </div>
          <Remove label={`הסרת שלב ${i + 1}${tag}`} show={block.steps.length > OUTLINE_LIMITS.processSteps.min} onClick={() => onChange({ ...block, steps: without(block.steps, i) })} />
        </div>
      ))}
        <Add label={`הוספת שלב${tag}`} show={block.steps.length < OUTLINE_LIMITS.processSteps.max} onClick={() => onChange({ ...block, steps: [...block.steps, newStep()] })} />
      </div>;
    case "data":
      return <div className="space-y-3">
        <Field label={`יחידה${tag}`} value={block.unit} max={S} onChange={(unit) => onChange({ ...block, unit })} />
        {block.series.map((se, s) => (
          <div key={se.id} className="space-y-2 rounded-[10px] border border-mk-border p-2.5">
            <div className="flex gap-2">
              <div className="min-w-0 flex-1"><Field label={`סדרה ${s + 1}${tag}`} value={se.label} max={S}
                onChange={(label) => onChange({ ...block, series: block.series.map((x, j) => (j === s ? { ...x, label } : x)) })} /></div>
              <Remove label={`הסרת סדרה ${s + 1}${tag}`} show={block.series.length > OUTLINE_LIMITS.dataSeries.min} onClick={() => onChange({ ...block, series: without(block.series, s) })} />
            </div>
            {se.points.map((pt, i) => (
              <div key={pt.id} className="flex gap-2">
                <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_8rem] gap-2">
                  <Field label={`סדרה ${s + 1}, תווית ${i + 1}${tag}`} value={pt.label} max={S}
                    onChange={(label) => onChange({ ...block, series: block.series.map((x, j) => (j === s ? { ...x, points: x.points.map((y, k) => (k === i ? { ...y, label } : y)) } : x)) })} />
                  <NumberField key={pt.id} label={`סדרה ${s + 1}, ערך ${i + 1}${tag}`} value={pt.value}
                    onChange={(value) => onChange({ ...block, series: block.series.map((x, j) => (j === s ? { ...x, points: x.points.map((y, k) => (k === i ? { ...y, value } : y)) } : x)) })} />
                </div>
                <Remove label={`הסרת נקודה ${i + 1} מסדרה ${s + 1}${tag}`} show={se.points.length > OUTLINE_LIMITS.dataPoints.min}
                  onClick={() => onChange({ ...block, series: block.series.map((x, j) => (j === s ? { ...x, points: without(x.points, i) } : x)) })} />
              </div>
            ))}
            <Add label={`הוספת נקודה לסדרה ${s + 1}${tag}`} show={se.points.length < OUTLINE_LIMITS.dataPoints.max}
              onClick={() => onChange({ ...block, series: block.series.map((x, j) => (j === s ? { ...x, points: [...x.points, newPoint()] } : x)) })} />
          </div>
        ))}
        <Add label={`הוספת סדרה${tag}`} show={block.series.length < OUTLINE_LIMITS.dataSeries.max} onClick={() => onChange({ ...block, series: [...block.series, newSeries()] })} />
        <Field label={`מקור${tag}`} value={block.source} max={T} onChange={(source) => onChange({ ...block, source })} />
        <Field label={`המסקנה${tag}`} value={block.takeaway} max={T} onChange={(takeaway) => onChange({ ...block, takeaway })} />
      </div>;
  }
}
