"use client";

import { ChevronDown, Sparkles } from "lucide-react";
import { WORK_PROFILES, WORK_PROFILE_LABELS, type WorkProfile } from "@/lib/ai/work-profiles";

/**
 * תגית פרופיל העבודה (המפרט V2, "פרופילי עבודה"): תג קטן שמציג את הפרופיל הנוכחי, ולחיצה עליו פותחת בחירה. ברירת המחדל
 * "אוטומטי" — אז לא נשלחת הוראת פרופיל. הבחירה היא בחירה מקומית של הדף ונשלחת עם כל הודעה; היא לא נשמרת עם השיחה.
 * ‏<select> רגיל ולא תפריט מותאם: בטאבלט ובטלפון הוא פותח את הבורר של המערכת, והוא נגיש בלי עבודה נוספת. סגול, כי
 * הסגול שמור ל-AI (Mark_Design.md). בלי outline-none: הוא בשכבת utilities, שגוברת על טבעת המיקוד הגלובלית (‏:focus-visible
 * ב-app/globals.css, בשכבת base), ומשתמש מקלדת לא היה רואה שהבורר ממוקד.
 */
export function ProfileTag({ value, onChange, disabled }: { value: WorkProfile | null; onChange: (v: WorkProfile | null) => void; disabled?: boolean }) {
  return (
    <label className="mk-chip mk-chip-ai relative min-h-11 gap-1.5 pe-7 md:min-h-8">
      <Sparkles size={13} className="text-mk-ai" aria-hidden />
      <span className="sr-only">פרופיל עבודה</span>
      <select
        value={value ?? "auto"}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === "auto" ? null : (e.target.value as WorkProfile))}
        className="cursor-pointer appearance-none bg-transparent text-[12.5px] text-mk-ai-ink disabled:cursor-not-allowed"
      >
        <option value="auto">{WORK_PROFILE_LABELS.auto}</option>
        {WORK_PROFILES.map((p) => <option key={p} value={p}>{WORK_PROFILE_LABELS[p]}</option>)}
      </select>
      <ChevronDown size={13} className="pointer-events-none absolute inset-e-2.5 text-mk-ai" aria-hidden />
    </label>
  );
}
