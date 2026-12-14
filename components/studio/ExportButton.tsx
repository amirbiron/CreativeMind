"use client";
import {Download} from "lucide-react";
import {Spinner} from "@/components/ui";

export type ExportState="idle"|"running"|"done";
// הרוחב של הכפתור במצב הרגיל ובמצב ההצלחה — מספיק ל"ייצוא ל-PowerPoint" עם הסמל (נמדד: 198px מתוך 200)
const WIDTH="12.5rem";

/**
 * כפתור הייצוא ל-PowerPoint (Presentation Studio V2, שלב 4א), בהשראת loading-success של finesse (החלטה של אמיר, 14.12.2026), בשפה של
 * מערכת העיצוב שלנו: בזמן הייצוא הכפתור מתכווץ לעיגול עם הספינר שלנו, וכשהקובץ ירד הוא נפתח חזרה בצבע ההצלחה, עם וי שמצויר (mk-morph,
 * ‏mk-draw ב-app/globals.css, בעקומה ‏--ease-mk). הרוחב קבוע בכל מצב, כי מעבר של רוחב צריך ערכים מפורשים. הכלל הגלובלי של
 * prefers-reduced-motion מבטל את המעברים, והווי מופיע מצויר כבר. בזמן הייצוא ואחריו הכפתור לא מגיב (aria-disabled), בלי ההחלשה של
 * disabled — כמו במקור, כדי שהמצב יישאר קריא. הכפתור יושב בתוך מקום ברוחב המלא שלו, ומתכווץ בתוכו: בלי זה, סרגל הכלים שנשבר לשורות
 * היה קופץ בכל ייצוא (נמדד ברוחב 820px — השורה התאחדה בזמן הייצוא ונפרדה אחריו)
 */
export function ExportButton({state,disabled,onClick}:{state:ExportState;disabled:boolean;onClick:()=>void}){
 const label=state==="running"?"מייצאים את המצגת":state==="done"?"הקובץ ירד":"ייצוא ל-PowerPoint";
 const morphing=state!=="idle";
 return <span className="inline-flex justify-center" style={{width:WIDTH}}><button type="button" data-state={state} aria-label={label} aria-disabled={morphing||undefined} disabled={!morphing&&disabled}
  onClick={()=>{if(!morphing)onClick();}}
  className={"mk-btn mk-morph "+(state==="done"?"bg-mk-success text-white":"mk-btn-secondary")}
  style={{width:state==="running"?"2.75rem":WIDTH,borderRadius:state==="running"?"999px":"10px",paddingInline:state==="running"?0:undefined}}>
  {state==="idle"&&<><Download size={15} aria-hidden/>ייצוא ל-PowerPoint</>}
  {state==="running"&&<Spinner/>}
  {state==="done"&&<><svg viewBox="0 0 24 24" className="mk-draw h-4 w-4" fill="none" aria-hidden><path d="m5 12 5 5 9-11" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>הקובץ ירד</>}
 </button></span>;
}
