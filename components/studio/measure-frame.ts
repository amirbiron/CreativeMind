import {reportFromMessage,type MeasureReport} from "@/lib/studio/design/measure-report";

/**
 * מדידה של מסמך בלי להציג אותו (Presentation Studio V2, שלב 3ב): המועמד של התיקון נמדד כאן, והעורך מחליט לפי הדוח אם לקבל כל שקופית
 * (החלטה 2). אותו iframe אטום כמו בתצוגה (SlideStage.tsx): srcdoc, ‏sandbox="allow-scripts" בלבד, וההודעה מתקבלת רק ממנו, מהמקור "null"
 * ועם ה-token של המסמך (reportFromMessage). המסגרת בגודל המקורי (1920 על 1080 לכל שקופית), שקופה ומתחת לעמוד — ולא מחוץ למסך: דפדפן
 * רשאי להשהות רינדור של iframe ממקור זר שמחוץ לשטח התצוגה, והמדידה צריכה פריסה מלאה.
 *
 * ערוץ כשל אחד (K11): הבטחה שנדחית — המדידה החזירה שגיאה, או שלא הגיע דוח תוך timeoutMs. בכל סיום — גם בכשל — המסגרת והמאזין מוסרים.
 */
export function measureDocument(document:string,token:string,slides:number,timeoutMs=30_000):Promise<MeasureReport>{
 return new Promise((resolve,reject)=>{
  const frame=window.document.createElement("iframe");
  frame.setAttribute("sandbox","allow-scripts");
  frame.setAttribute("aria-hidden","true");
  frame.setAttribute("title","מדידה");
  frame.tabIndex=-1;
  frame.width="1920";
  frame.height=String(1080*slides);
  frame.style.cssText="position:fixed;left:0;top:0;border:0;opacity:0;pointer-events:none;z-index:-1";
  const finish=()=>{window.removeEventListener("message",onMessage);window.clearTimeout(timer);frame.remove();};
  function onMessage(e:MessageEvent){
   if(e.source!==frame.contentWindow||e.origin!=="null")return;
   const report=reportFromMessage(e.data,token);
   if(report){finish();resolve(report);return;}
   const d=e.data as {type?:unknown;token?:unknown}|null;
   if(d&&d.type==="cm-error"&&d.token===token){finish();reject(new Error("המדידה נכשלה"));}
  }
  window.addEventListener("message",onMessage);
  const timer=window.setTimeout(()=>{finish();reject(new Error("המדידה לא הסתיימה בזמן"));},timeoutMs);
  frame.srcdoc=document;
  window.document.body.appendChild(frame);
 });
}
