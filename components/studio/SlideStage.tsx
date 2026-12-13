"use client";
import {useEffect,useRef,useState} from "react";
import type {DeckOutline} from "@/lib/studio/deck-outline";
import {defectsFromSlide,parseFindings,reportFromMessage,type DefectCheck,type MeasureReport} from "@/lib/studio/design/measure-report";
import type {DeckDesign,SlideFinding} from "@/lib/studio/design/types";

/**
 * התצוגה של העיצוב (Presentation Studio V2, שלב 3א): השקופית הנוכחית, ברוחב מלא מעל העורך, ומתחלפת עם השקופית שעורכים (החלטה של אמיר,
 * 13.12.2026). השרת מרכיב את המסמך (פעולה render, ‏lib/studio/design/assemble.ts), והוא מוצג ב-iframe אטום: srcdoc, ‏sandbox="allow-scripts"
 * בלי allow-same-origin — מקור "null", בלי גישה לעורך, לעוגיות או לרשת (ה-CSP של המסמך). כל השקופיות נטענות במסמך אחד בגודל המקורי
 * (1920 על 1080 כל אחת), והמסגרת מוקטנת ומוזזת כדי להראות אחת — כך המדידה רצה על כל המצגת, והיא לא תלויה בהקטנה (נמדד: אותו דוח
 * ב-100% וב-25%).
 *
 * המדידה רצה בתוך המסמך ושולחת דוח ב-postMessage. ההודעה מתקבלת רק אם היא מה-iframe הזה (source), מהמקור "null", בצורה הנכונה ועם ה-token
 * של המסמך המוצג (reportFromMessage) — הודעה של מסמך קודם, או מכל חלון אחר, נדחית. ההערות מתחת לשקופית: הממצאים של השרת והפגמים מהמדידה.
 * כשהמדידה מגיעה, הרכיב מדווח לעורך (onMeasured) עם המצגת והעיצוב שהמסמך נבנה מהם — והעורך מחליט אם להפעיל תיקון (שלב 3ב).
 *
 * התנועה לפי מערכת העיצוב (Mark_Design, פרק 7): מעבר בין שקופיות ב-250ms בעקומה ‏--ease-mk; הנקודות בהשראת pagination-dots של finesse —
 * הנקודה הפעילה נמתחת לגלולה; ושלד הטעינה בהשראת peel-skeleton — משטח עם mk-sheen. הכלל הגלובלי של prefers-reduced-motion
 * (app/globals.css) מבטל את כולן.
 */

const SLIDE_W=1920,SLIDE_H=1080;
// ההמתנה אחרי עריכה לפני הרכבה חדשה: ההרכבה הראשונה מיד, ואחריה רק כשהעריכה נרגעת
const RENDER_DELAY_MS=700;

// המסמך המוצג, והמצגת, העיצוב והפרויקט שהוא נבנה מהם (התמונות נחתמות לפי הפרויקט) — אלה שהמדידה שלו מתארת, גם אם בינתיים השתנה משהו
type Rendered={document:string;token:string;deck:DeckOutline;design:DeckDesign;projectId:string;findings:Record<string,SlideFinding[]>};
/** מה שהעורך מקבל כשהמדידה של מסמך מגיעה: המצגת, העיצוב והפרויקט שהמסמך נבנה מהם, הדוח, והממצאים של השרת על אותו מסמך */
export type Measured={deck:DeckOutline;design:DeckDesign;projectId:string;report:MeasureReport;findings:Record<string,SlideFinding[]>};
const LABELS:Record<SlideFinding["check"]|DefectCheck,string>={
 "not-designed":"לא עוצבה",
 stale:"הטקסט השתנה אחרי העיצוב, והשקופית מציגה את הנוסח הקודם",
 "content-missing":"חסר בה טקסט מהתוכן",
 "unknown-asset":"יש בה תמונה שלא נמצאה",
 chart:"יש בה גרף בלי נתונים",
 "chart-missing":"הנתונים שלה לא מוצגים בגרף",
 "chart-series":"הגרף מציג רק את הסדרה הראשונה",
 "chart-type":"הגרף מוצג בסוג אחר מזה שעוצב",
 "chart-highlight":"הגרף מדגיש נקודה שלא קיימת",
 overflow:"טקסט גולש",
 clipped:"טקסט נחתך",
 "out-of-bounds":"טקסט יוצא מהשקופית",
 contrast:"ניגודיות נמוכה",
 "font-not-loaded":"גופן שלא נטען",
 overlap:"טקסטים חופפים",
};

export function SlideStage({deck,design,projectId,index,onIndex,onMeasured}:{deck:DeckOutline;design:DeckDesign;projectId:string;index:number;onIndex:(i:number)=>void;onMeasured?:(m:Measured)=>void}){
 const [shown,setShown]=useState<Rendered|null>(null);
 const [report,setReport]=useState<MeasureReport|null>(null);
 const [failed,setFailed]=useState("");
 const [measureFailed,setMeasureFailed]=useState(false);
 const [attempt,setAttempt]=useState(0);
 const [width,setWidth]=useState(0);
 const frame=useRef<HTMLIFrameElement>(null);
 const box=useRef<HTMLDivElement>(null);
 // המסמך המוצג (ה-token שלו, והמצגת והעיצוב שהוא נבנה מהם) והפונקציה של העורך. ב-ref ולא ב-state: המאזין להודעות נרשם פעם אחת, לפני
 // שהמסמך הראשון נטען, ובודק תמיד מול הערך העדכני
 const shownRef=useRef<Rendered|null>(null);
 const onMeasuredRef=useRef(onMeasured);
 useEffect(()=>{onMeasuredRef.current=onMeasured;},[onMeasured]);
 const renderedOnce=useRef(false);

 // הרכבה: בכל שינוי של המצגת, העיצוב או הפרויקט. תשובה של בקשה שהתיישנה לא נכנסת (U2), והבקשה עצמה מבוטלת
 useEffect(()=>{
  let cancelled=false;const ctrl=new AbortController();
  const timer=setTimeout(async()=>{
   try{
    const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},signal:ctrl.signal,body:JSON.stringify({action:"render",deck,design,...(projectId?{projectId}:{})})});
    const d=await res.json().catch(()=>({}));
    if(cancelled)return;
    if(!res.ok||typeof d.document!=="string"||typeof d.token!=="string")throw Error(typeof d.error==="string"?d.error:"התצוגה לא נטענה. נסו שוב.");
    const next:Rendered={document:d.document,token:d.token,deck,design,projectId,findings:parseFindings(d.findings)};
    renderedOnce.current=true;shownRef.current=next;
    setReport(null);setMeasureFailed(false);setFailed("");
    setShown(next);
   }catch(e){
    // ביטול של בקשה שהתיישנה (AbortError) הוא לא כשל — יש כבר בקשה חדשה בדרך
    if(cancelled)return;
    setFailed(e instanceof Error?e.message:"התצוגה לא נטענה. נסו שוב.");
   }
  },renderedOnce.current?RENDER_DELAY_MS:0);
  return()=>{cancelled=true;ctrl.abort();clearTimeout(timer);};
 },[deck,design,projectId,attempt]);

 // הדוח מהמדידה בתוך ה-iframe
 useEffect(()=>{
  function onMessage(e:MessageEvent){
   const cur=shownRef.current;
   if(!cur||!frame.current||e.source!==frame.current.contentWindow||e.origin!=="null")return;
   const r=reportFromMessage(e.data,cur.token);
   if(r){setReport(r);onMeasuredRef.current?.({deck:cur.deck,design:cur.design,projectId:cur.projectId,report:r,findings:cur.findings});return;}
   const d=e.data as {type?:unknown;token?:unknown}|null;
   if(d&&d.type==="cm-error"&&d.token===cur.token)setMeasureFailed(true);
  }
  window.addEventListener("message",onMessage);
  return()=>window.removeEventListener("message",onMessage);
 },[]);

 // הרוחב של התיבה, להקטנה של המסגרת
 useEffect(()=>{
  const el=box.current;if(!el)return;
  const ro=new ResizeObserver(([entry])=>setWidth(entry.contentRect.width));
  ro.observe(el);
  return()=>ro.disconnect();
 },[]);

 const at=shown?Math.min(index,shown.deck.slides.length-1):0;
 const notes=deck.slides.flatMap((s,i)=>{
  const measured=report?.slides.find(x=>x.id===s.id);
  const checks=[...(shown?.findings[s.id]??[]).map(f=>f.check),...(measured?defectsFromSlide(measured).map(d=>d.check):[])];
  const labels=[...new Set(checks.map(c=>LABELS[c]))];
  return labels.length?[{i,id:s.id,text:labels.join(", ")}]:[];
 });

 return <div className="mk-card overflow-hidden" data-stage={report?"measured":shown?"measuring":"loading"}>
  <div ref={box} className="relative w-full overflow-hidden bg-mk-panel" style={{aspectRatio:"16 / 9"}}>
   {shown?<iframe ref={frame} title="תצוגת השקופית" sandbox="allow-scripts" srcDoc={shown.document} tabIndex={-1} width={SLIDE_W} height={SLIDE_H*shown.deck.slides.length}
     className="absolute left-0 top-0 max-w-none origin-top-left border-0 transition-transform duration-[250ms] ease-[var(--ease-mk)]"
     style={{transform:`scale(${width/SLIDE_W}) translateY(${-at*SLIDE_H}px)`}}/>
   :<div aria-hidden className="mk-sheen absolute inset-0 bg-mk-panel"/>}
   {!shown&&!failed&&<span className="sr-only">טוענים את התצוגה...</span>}
  </div>
  {deck.slides.length>1&&<div role="group" aria-label="מעבר בין שקופיות" className="flex flex-wrap justify-center gap-0.5 px-2">
   {deck.slides.map((s,i)=><button key={s.id} type="button" onClick={()=>onIndex(i)} aria-label={`שקופית ${i+1}`} aria-current={i===index?"true":undefined}
     className="no-coral-hover group grid h-11 min-w-7 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mk-primary">
     <span aria-hidden className={"block h-2 rounded-full transition-all duration-[250ms] ease-[var(--ease-mk)] "+(i===index?"w-6 bg-mk-primary":"w-2 bg-mk-border-3 group-hover:bg-mk-muted-ink")}/>
    </button>)}
  </div>}
  {(failed||measureFailed||notes.length>0)&&<div className="space-y-2 border-t border-mk-border p-3 text-sm">
   {failed&&<p role="alert" className="flex flex-wrap items-center gap-2 text-mk-accent-ink">{failed}<button type="button" onClick={()=>setAttempt(a=>a+1)} className="mk-btn mk-btn-secondary mk-btn-sm">נסו שוב</button></p>}
   {measureFailed&&<p className="text-mk-fg-body">לא הצלחנו לבדוק את השקופיות. התצוגה עצמה לא נפגעה.</p>}
   {notes.length>0&&<ul aria-label="הערות על השקופיות" className="space-y-1">{notes.map(n=><li key={n.id}>
    <button type="button" onClick={()=>onIndex(n.i)} className="no-coral-hover text-start text-mk-fg-body transition-colors hover:text-mk-primary-ink"><span className="font-semibold">שקופית {n.i+1}:</span> {n.text}</button>
   </li>)}</ul>}
  </div>}
 </div>;
}
