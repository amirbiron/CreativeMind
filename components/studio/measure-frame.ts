import {reportFromMessage,type MeasureReport} from "@/lib/studio/design/measure-report";
import {DESIGN_FONTS} from "@/lib/studio/design/fonts";
import type {ExportResult,FontSlot} from "@/lib/studio/design/export-page";

/**
 * מסמך שרץ בלי שמציגים אותו — המדידה של המועמד בתיקון (שלב 3ב) והייצוא ל-PowerPoint (שלב 4א). אותו iframe אטום כמו בתצוגה
 * (SlideStage.tsx): srcdoc, ‏sandbox="allow-scripts" בלבד, וההודעה מתקבלת רק מהמסגרת הזו ומהמקור "null"; מה שבתוכה נבדק ב-accept, מול
 * ה-token של המסמך. המסגרת בגודל המקורי (1920 על 1080 לכל שקופית), שקופה ומתחת לעמוד — ולא מחוץ למסך: דפדפן רשאי להשהות רינדור של
 * iframe ממקור זר שמחוץ לשטח התצוגה, והמדידה והייצוא צריכים פריסה מלאה.
 *
 * ערוץ כשל אחד (K11): הבטחה שנדחית — המסמך דיווח על שגיאה, או שלא הגיעה תשובה תוך timeoutMs. בכל סיום — גם בכשל — המסגרת והמאזין
 * מוסרים.
 */
function runHidden<T>(document:string,slides:number,title:string,timeoutMs:number,timeoutMessage:string,accept:(data:unknown)=>T|Error|null):Promise<T>{
 return new Promise((resolve,reject)=>{
  const frame=window.document.createElement("iframe");
  frame.setAttribute("sandbox","allow-scripts");
  frame.setAttribute("aria-hidden","true");
  frame.setAttribute("title",title);
  frame.tabIndex=-1;
  frame.width="1920";
  frame.height=String(1080*slides);
  frame.style.cssText="position:fixed;left:0;top:0;border:0;opacity:0;pointer-events:none;z-index:-1";
  const finish=()=>{window.removeEventListener("message",onMessage);window.clearTimeout(timer);frame.remove();};
  function onMessage(e:MessageEvent){
   if(e.source!==frame.contentWindow||e.origin!=="null")return;
   const out=accept(e.data);
   if(out===null)return;
   finish();
   if(out instanceof Error)reject(out);else resolve(out);
  }
  window.addEventListener("message",onMessage);
  const timer=window.setTimeout(()=>{finish();reject(new Error(timeoutMessage));},timeoutMs);
  frame.srcdoc=document;
  window.document.body.appendChild(frame);
 });
}

const isMessage=(d:unknown,type:string,token:string)=>typeof d==="object"&&d!==null&&(d as {type?:unknown}).type===type&&(d as {token?:unknown}).token===token;

/** המדידה של מסמך (המועמד של התיקון), והעורך מחליט לפי הדוח אם לקבל כל שקופית (החלטה 2) */
export function measureDocument(document:string,token:string,slides:number,timeoutMs=30_000):Promise<MeasureReport>{
 return runHidden(document,slides,"מדידה",timeoutMs,"המדידה לא הסתיימה בזמן",(d)=>reportFromMessage(d,token)??(isMessage(d,"cm-error",token)?new Error("המדידה נכשלה"):null));
}

/**
 * התקרה של קובץ שחוזר מהייצוא — סירוב ולא חיתוך (U3). הקובץ הכבד ביותר שנמדד: 27.3MB (מצגת בית הקפה בניסוי, עם שבעה צילומים כ-PNG
 * לפני הקטנת המשקל של 4ב), ועם שוליים רחבים
 */
export const MAX_PPTX_BYTES=100*1024*1024;

const FAMILIES=new Set(DESIGN_FONTS.map((f)=>f.family));
/** המקומות של הגופנים שחזרו מהמסמך: מערך של {name, bold}, כל משפחה מהרשימה הסגורה (fonts.ts) וכל מקום פעם אחת — ולכן לכל היותר שני מקומות לכל משפחה. אחרת null */
function fontSlots(v:unknown):FontSlot[]|null{
 if(!Array.isArray(v)||v.length>2*FAMILIES.size)return null;
 const seen=new Set<string>();
 for(const f of v){
  if(typeof f!=="object"||f===null)return null;
  const {name,bold}=f as {name?:unknown;bold?:unknown};
  if(typeof name!=="string"||!FAMILIES.has(name)||typeof bold!=="boolean"||seen.has(`${name}/${bold}`))return null;
  seen.add(`${name}/${bold}`);
 }
 return (v as FontSlot[]).map(({name,bold})=>({name,bold}));
}

/** הייצוא ל-PowerPoint (export-page.ts): הקובץ, כפי שהספרייה בנתה אותו — לפני הבדיקה של הגופנים ותיקון הכיוון (finishPptx ב-pptx-post.ts) — והמקומות של הגופנים שביקשנו */
export function exportDocument(document:string,token:string,slides:number,timeoutMs=120_000):Promise<ExportResult>{
 return runHidden(document,slides,"ייצוא",timeoutMs,"הייצוא לא הסתיים בזמן",(d)=>{
  // הפירוט מהספרייה (ההודעה של החריגה בתוך המסמך) נשמר ב-cause, לקונסולה של העורך — לא למשתמש
  if(isMessage(d,"cm-pptx-error",token))return new Error("הייצוא נכשל",{cause:(d as {message?:unknown}).message});
  if(!isMessage(d,"cm-pptx",token))return null;
  const {data,fonts}=d as {data?:unknown;fonts?:unknown};
  const slots=fontSlots(fonts);
  return data instanceof ArrayBuffer&&data.byteLength>0&&data.byteLength<=MAX_PPTX_BYTES&&slots?{data,fonts:slots}:new Error("הקובץ שחזר מהייצוא לא תקין");
 });
}
