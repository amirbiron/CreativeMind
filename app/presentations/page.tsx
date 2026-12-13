"use client";
import {Suspense,useEffect,useRef,useState} from "react";
import {useSearchParams} from "next/navigation";
import {FilePlus2, Save, Sparkles, Trash2, TriangleAlert} from "lucide-react";
import {AiWarnings, Loading, Notice, PageIntro, Spinner, StudioHeader, warningsFrom} from "@/components/ui";
import {useProposalPrefill} from "@/components/studio/useProposalPrefill";
import {BLOCK_LABELS, OutlineBlockFields} from "@/components/studio/OutlineBlockFields";
import {SlideStage} from "@/components/studio/SlideStage";
import {OUTLINE_LIMITS, deckFromColumns, isDeckOutline, withOutlineIds, type Block, type DeckOutline, type OutlineSlide} from "@/lib/studio/deck-outline";
import type {DeckDesign} from "@/lib/studio/design/types";
// מצגת שמורה כפי שהיא מגיעה מהשרת: הכותרת, השקופיות ו-outline (השדות של המצגת כולה) בעמודות נפרדות; העורך מרכיב מהן את המצגת
// (deckFromColumns) ובודק אותה כשהיא נפתחת (openSaved). revision — מונה השמירות; נשלח בחזרה בשמירה הבאה, כדי שעותק ישן לא ידרוס
// מצגת שנשמרה אחריו (save_presentation)
type Saved={id:string;title:string;slides:unknown;outline:unknown;design:unknown;project_id:string|null;revision:number};
// העיצוב השמור, אם יש (שלב 2ב): הדפדפן רק מחזיק אותו ושולח אותו בשמירה — השרת בודק ומנקה אותו שוב (validateStoredDesign)
const designOf=(v:unknown):DeckDesign|null=>typeof v==="object"&&v!==null&&(v as {v?:unknown}).v===1?v as DeckDesign:null;
// השלבים של היצירה (שלוש בקשות קצרות — החלטה של אמיר, 13.12.2026), לתצוגת ההתקדמות
const STEPS={content:"כותבים את התוכן",direction:"בוחרים כיוון אמנותי",design:"מעצבים את השקופיות"} as const;
type Step=keyof typeof STEPS;
/**
 * סטודיו המצגות, Presentation Studio V2 (docs/presentation-studio-v2.md). שלב 2א: התוכן במבנה החדש (DeckOutline — שקופיות של בלוקים),
 * מה-Architect, ועורך שמשנה את הטקסטים של כל בלוק. שלב 2ב: אחרי התוכן — הכיוון האמנותי והעיצוב, בשתי בקשות נוספות, והעיצוב נשמר
 * עם המצגת. שלב 3א: התצוגה של העיצוב — השקופית הנוכחית מעל העורך (SlideStage), עם הערות מהמדידה. הייצוא — בשלב 4 (החלטה של אמיר, 13.12.2026). הוספה של שקופיות, בלוקים ופריטים — בשלב 5, עם העיצוב מחדש של מה שנערך; ולכן גם "מצגת חדשה"
 * מנקה את העורך, והמצגת נוצרת ביצירה. מחיקת שקופית נשארת.
 */
function PresentationsStudio(){
 const [topic,setTopic]=useState("");const [audience,setAudience]=useState("");const [count,setCount]=useState(6);const [deck,setDeck]=useState<DeckOutline|null>(null);const [index,setIndex]=useState(0);const [saved,setSaved]=useState<Saved[]>([]);const [id,setId]=useState("");const [projectId,setProjectId]=useState("");const [projects,setProjects]=useState<{id:string;title:string}[]>([]);const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
 // הערות מהבדיקות בשרת על המצגת שנוצרה (lib/studio/checks.ts). מתאפסות כשמספר השקופיות משתנה או כשנטענת מצגת אחרת
 const [warnings,setWarnings]=useState<string[]>([]);
 // מה שנשלח למודל כהקשר כשהמצגת נוצרה (D3) — נשלח בשמירה הראשונה אחרי היצירה, ומתאפס אחריה: עדכון בלי יצירה חדשה לא נוגע בו.
 // מתאפס גם כשנטענת מצגת אחרת או חדשה, כדי שלא יישמר עם מצגת שלא נוצרה ממנו
 const [manifest,setManifest]=useState<unknown>(null);
 // מונה השמירות של המצגת הפתוחה (null — מצגת שעוד לא נשמרה), והמונה העדכני שהשרת החזיר ב-409: כל עוד הוא לא null מוצגת ההתנגשות,
 // והמשתמש בוחר בין טעינת השמורה לבין שמירת העותק שלו בכל זאת. בלי היסטוריית גרסאות למצגות, באחת מהן עותק אחד נמחק
 const [revision,setRevision]=useState<number|null>(null);const [conflict,setConflict]=useState<number|null>(null);
 // העיצוב של המצגת הפתוחה (null — עוד לא עוצבה), והשלב של היצירה שרץ עכשיו (null — אף אחד)
 const [design,setDesign]=useState<DeckDesign|null>(null);const [step,setStep]=useState<Step|null>(null);
 // פתיחה מהצעה של העוזר (?proposal=): הנושא, מספר השקופיות, הקהל והפרויקט של השיחה נכנסים לטופס; "יצירה" נשארת לחיצה שלכם
 // prefilling — המילוי בדרך: השדות שהוא כותב אליהם, בחירת מצגת שמורה והפרויקט נעולים עד שהוא מסתיים
 const prefilling=useProposalPrefill("presentations",(p,project)=>{setTopic(p.topic);setCount(p.count);setAudience(p.audience);if(project)setProjectId(project);setMessage("הטופס מולא מההצעה של העוזר. בדקו את הפרטים ולחצו על יצירה.");},setMessage);
 // פתיחה של מצגת שמורה מקישור (?id= — מעמוד הריצה, שלב 7): אחרי שהרשימה נטענה, פעם אחת לכל מזהה. מצגת שלא ברשימה (לא של המשתמש,
 // או ישנה מ-100 האחרונות) — הודעה, בלי לפתוח כלום
 const openId=useSearchParams().get("id");const opened=useRef<string|null>(null);const [listLoaded,setListLoaded]=useState(false);
 useEffect(()=>{if(!openId||!listLoaded||opened.current===openId)return;opened.current=openId;const s=saved.find(x=>x.id===openId);if(s)openSaved(s);else setMessage("המצגת מהקישור לא נמצאה ברשימת המצגות השמורות.");},[openId,listLoaded,saved]);
 const slide=deck?.slides[index]??null;
 async function refresh():Promise<Saved[]>{const res=await fetch("/api/presentations");const d=await res.json();if(!res.ok)throw Error(d.error);setSaved(d.presentations);setListLoaded(true);return d.presentations;}
 // מצגת שמורה שלא עוברת את הבדיקה (למשל מצגת במבנה הקודם, בלי outline) לא נפתחת — העורך עובד רק עם המבנה החדש
 function openSaved(s:Saved){const d=deckFromColumns(s);if(!isDeckOutline(d)){setMessage("את המצגת הזו אי אפשר לפתוח: היא לא במבנה של הסטודיו החדש.");return;}setWarnings([]);setManifest(null);setConflict(null);setDeck(withOutlineIds(d));setDesign(designOf(s.design));setProjectId(s.project_id||"");setId(s.id);setRevision(s.revision);setIndex(0);}
 // שמירה. מצגת קיימת נשלחת עם מונה השמירות שהעורך מחזיק; 409 — היא נשמרה במקום אחר (לשונית, מכשיר או ריצה) אחרי שנפתחה כאן.
 // base — רק ב"שמירת העותק שלי בכל זאת": המונה העדכני מה-409, כך שהשמירה עוברת. אם שוב נשמרה בינתיים — שוב 409.
 // לפני השליחה — אותה בדיקה שהשרת עושה, כדי שהמשתמש יידע מה לתקן במקום לקבל "מצגת לא תקינה"
 async function save(base?:number){if(!deck)return;if(!isDeckOutline(deck)){setMessage("יש בשקופית שדה ריק או ארוך מדי. מלאו או קצרו אותו, ואז שמרו.");return;}
  const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"save",id,deck,projectId,...(design?{design}:{}),...(id?{baseRevision:base??revision}:{}),...(manifest?{manifest}:{})})});const d=await res.json();
  if(res.status===409&&d.code==="conflict"&&Number.isInteger(d.revision)){setConflict(d.revision);return;}
  if(!res.ok)throw Error(d.error);
  setConflict(null);setManifest(null);setId(d.presentation.id);setRevision(Number.isInteger(d.presentation.revision)?d.presentation.revision:null);await refresh();setMessage("המצגת נשמרה");}
 // "טעינת הגרסה השמורה" אחרי התנגשות: השינויים שכאן נמחקים, והעורך מקבל את מה שבמסד (כולל המונה העדכני)
 async function loadSaved(){const list=await refresh();const s=list.find(x=>x.id===id);if(!s){setConflict(null);setMessage("המצגת לא נמצאה ברשימת המצגות השמורות.");return;}openSaved(s);setMessage("נטענה הגרסה השמורה");}
 function clear(){setWarnings([]);setManifest(null);setId("");setRevision(null);setConflict(null);setDeck(null);setDesign(null);setIndex(0);}
 // הכיוון והעיצוב של מצגת (הבקשה השנייה והשלישית). d — המצגת כפי שהיא עכשיו, כפרמטר ולא מה-state, כדי שהעיצוב ייבנה על התוכן שנשלח.
 // כשל באחת מהן לא מוחק את התוכן: ההודעה מוצגת, וכפתור "עיצוב" מנסה שוב
 async function designDeck(d:DeckOutline){try{setStep("direction");const r1=await request({action:"direction",deck:d,audience,projectId});setStep("design");const r2=await request({action:"design",deck:d,direction:r1.direction,audience,projectId});setDesign(designOf(r2.design));setWarnings(w=>[...w,...warningsFrom(r1.warnings),...warningsFrom(r2.warnings)]);}finally{setStep(null);}}
 useEffect(()=>{refresh().catch(e=>setMessage(e.message));fetch("/api/projects").then(r=>r.json()).then(d=>setProjects(d.projects||[])).catch(()=>{});},[]);
 async function run(fn:()=>Promise<void>){setBusy(true);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"שגיאה");}finally{setBusy(false);}}
 async function request(body:object){const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const d=await res.json();if(!res.ok)throw Error(d.error);return d;}
 function editSlide(patch:Partial<OutlineSlide>){setDeck(d=>d&&{...d,slides:d.slides.map((s,i)=>i===index?{...s,...patch}:s)});}
 function editBlock(b:number,block:Block){setDeck(d=>d&&{...d,slides:d.slides.map((s,i)=>i===index?{...s,blocks:s.blocks.map((x,j)=>j===b?block:x)}:s)});}
 return <>
 <StudioHeader/>
 <main className="mx-auto max-w-7xl px-4 py-10 md:px-8 md:py-12">
 <PageIntro title="סטודיו המצגות" description="נושא וקהל יעד, והעוזר בונה מצגת שאפשר לערוך."/>
 <form onSubmit={e=>{e.preventDefault();void run(async()=>{setWarnings([]);setDesign(null);setStep("content");let made:DeckOutline;try{const d=await request({action:"generate",topic,audience,count,projectId});if(!isDeckOutline(d.deck))throw Error("המצגת שהתקבלה לא תקינה. נסו שוב.");made=withOutlineIds(d.deck);setDeck(made);setManifest(d.manifest??null);setWarnings(warningsFrom(d.warnings));setIndex(0);setId("");setRevision(null);setConflict(null);}finally{setStep(null);}await designDeck(made);});}} className="mk-panel space-y-4 p-4 md:p-5">
  <label className="block"><span className="mk-label">נושא המצגת</span><textarea required disabled={prefilling} maxLength={3000} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="נושא המצגת" aria-label="נושא המצגת" className="mk-input min-h-24"/></label>
  <div className="flex flex-wrap items-end gap-3">
   <label className="block min-w-[200px] flex-1"><span className="mk-label">קהל יעד</span><input disabled={prefilling} value={audience} onChange={e=>setAudience(e.target.value)} placeholder="קהל יעד" aria-label="קהל יעד" className="mk-input"/></label>
   <label className="block"><span className="mk-label">שקופיות</span><input type="number" disabled={prefilling} min={3} max={12} value={count} onChange={e=>setCount(Number(e.target.value))} className="mk-input w-24 font-mono"/></label>
   <button disabled={busy||prefilling} className="mk-btn mk-btn-primary mk-sheen">{busy?<><Spinner/>רק רגע...</>:<><Sparkles size={16}/>יצירה באמצעות AI</>}</button>
  </div>
 </form>
 {prefilling&&<Notice className="mt-4">ממלאים את הטופס מההצעה של העוזר...</Notice>}
 {step&&<ol aria-label="שלבי היצירה" className="mk-card mt-4 space-y-1 p-3 text-sm">{(Object.keys(STEPS) as Step[]).map((k,i,all)=>{const at=all.indexOf(step);const state=i<at?"done":i===at?"now":"next";return <li key={k} data-state={state} aria-current={state==="now"?"step":undefined} className={"flex items-center gap-2 "+(state==="next"?"text-mk-muted-ink":"text-mk-fg")}>{state==="now"?<Spinner/>:<span aria-hidden className="inline-block w-4 text-center">{state==="done"?"✓":"·"}</span>}{STEPS[k]}</li>;})}</ol>}
 {message&&<Notice className="mt-4">{message}</Notice>}
 {conflict!==null&&<div role="alert" className="mk-pop mt-4 rounded-xl border border-mk-accent/30 bg-mk-accent/10 p-4">
  <p className="flex items-center gap-2 text-sm font-semibold text-mk-accent-ink"><TriangleAlert size={16} aria-hidden/>המצגת נשמרה במקום אחר אחרי שנפתחה כאן — בלשונית אחרת, במכשיר אחר או בריצה</p>
  <p className="mt-1 text-sm text-mk-fg-body">כדי שאף שינוי לא יידרס בשקט, השמירה נעצרה. טעינת הגרסה השמורה מוחקת את השינויים שכאן; שמירת העותק שלכם מוחקת את מה שנשמר במקום האחר.</p>
  <div className="mt-3 flex flex-wrap gap-2">
   <button type="button" disabled={busy} onClick={()=>run(loadSaved)} className="mk-btn mk-btn-secondary mk-btn-sm">טעינת הגרסה השמורה</button>
   <button type="button" disabled={busy} onClick={()=>run(()=>save(conflict))} className="mk-btn mk-btn-primary mk-btn-sm">שמירת העותק שלי בכל זאת</button>
  </div>
 </div>}
 <AiWarnings warnings={warnings} className="mt-4"/>

 <div className="mk-card my-5 flex flex-wrap items-center gap-2 p-3">
  <select aria-label="מצגות שמורות" disabled={prefilling} value={id} onChange={e=>{const s=saved.find(x=>x.id===e.target.value);if(s)openSaved(s);}} className="mk-input w-auto min-w-[170px]"><option value="">מצגות שמורות</option>{saved.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select>
  <button disabled={busy} onClick={clear} className="mk-btn mk-btn-ghost"><FilePlus2 size={15}/>מצגת חדשה</button>
  <span className="mx-1 hidden h-6 w-px bg-mk-border sm:block" aria-hidden/>
  <select aria-label="פרויקט" disabled={prefilling} value={projectId} onChange={e=>setProjectId(e.target.value)} className="mk-input w-auto min-w-[150px]"><option value="">ללא פרויקט</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>
  <div className="ms-auto flex flex-wrap gap-2">
   {deck&&!design&&<button disabled={busy} onClick={()=>run(()=>designDeck(deck))} className="mk-btn mk-btn-secondary"><Sparkles size={15}/>עיצוב</button>}
   <button disabled={busy||!deck} onClick={()=>run(()=>save())} className="mk-btn mk-btn-primary"><Save size={15}/>שמירה</button>
  </div>
 </div>

 {!deck||!slide?<Notice>כתבו נושא ולחצו על יצירה, או פתחו מצגת שמורה.</Notice>:<>
 <label className="mb-4 block"><span className="mk-label">שם המצגת</span><input aria-label="שם המצגת" dir="auto" maxLength={OUTLINE_LIMITS.shortChars} value={deck.title} onChange={e=>setDeck({...deck,title:e.target.value})} className="mk-input text-lg md:text-lg"/></label>
 <div className="grid gap-4 lg:grid-cols-[210px_minmax(0,1fr)]">
  <aside className="mk-panel h-fit space-y-1.5 p-2.5">
   {deck.slides.map((s,i)=><button key={s.id} onClick={()=>setIndex(i)} aria-current={i===index?"true":undefined} className={"flex min-h-11 w-full items-start gap-2.5 rounded-[10px] px-3 py-2.5 text-start text-sm transition-colors "+(i===index?"bg-mk-card text-mk-fg shadow-[var(--shadow-mk-card),0_0_0_1px_var(--color-mk-border)]":"text-mk-fg-body hover:bg-mk-hover")}><span className={"mt-0.5 font-mono text-[11px] "+(i===index?"text-mk-primary":"text-mk-muted-ink")}>{String(i+1).padStart(2,"0")}</span><span dir="auto" className="min-w-0 break-words">{s.title}</span></button>)}
  </aside>
  <div className="min-w-0 space-y-4">
  {design&&<section aria-label="תצוגת העיצוב" className="mk-pop">
   <h2 className="mb-2 flex items-center justify-between gap-2 text-[15px] text-mk-fg">העיצוב: {design.direction.name_he}<span className="mk-meta">{Object.keys(design.slides).length} מתוך {deck.slides.length} שקופיות עוצבו</span></h2>
   <SlideStage deck={deck} design={design} projectId={projectId} index={index} onIndex={setIndex}/>
  </section>}
  <section className="mk-card space-y-4 p-4 md:p-5">
   <h2 className="flex items-center justify-between gap-2 text-[15px] text-mk-fg">עריכת שקופית <span className="mk-meta">{index+1} / {deck.slides.length}</span></h2>
   <label className="block"><span className="mk-label">כותרת</span><input aria-label="כותרת" dir="auto" maxLength={OUTLINE_LIMITS.shortChars} value={slide.title} onChange={e=>editSlide({title:e.target.value})} className="mk-input"/></label>
   {slide.blocks.map((b,j)=><fieldset key={b.id} className="space-y-2 rounded-xl border border-mk-border p-3"><legend className="px-1 text-xs font-semibold text-mk-muted-ink">{BLOCK_LABELS[b.type]}</legend><OutlineBlockFields block={b} n={slide.blocks.length>1?j+1:0} onChange={nb=>editBlock(j,nb)}/></fieldset>)}
   <label className="block"><span className="mk-label">הערות מרצה</span><textarea aria-label="הערות מרצה" dir="auto" maxLength={OUTLINE_LIMITS.notesChars} value={slide.notes} onChange={e=>editSlide({notes:e.target.value})} placeholder="הערות מרצה" className="mk-input min-h-24"/></label>
   <button disabled={deck.slides.length===1} onClick={()=>{setWarnings([]);setIndex(Math.max(0,index-1));setDeck({...deck,slides:deck.slides.filter((_,i)=>i!==index)});}} className="mk-btn mk-btn-danger mk-btn-sm -ms-2"><Trash2 size={14}/>הסרת שקופית</button>
  </section>
  </div>
 </div>
 </>}
 </main>
 </>
}
// useSearchParams (מילוי הטופס מהצעה של העוזר — components/studio/useProposalPrefill.ts) דורש Suspense בעמוד שנבנה מראש
export default function Presentations(){
 return <Suspense fallback={<><StudioHeader/><main className="mx-auto max-w-7xl px-4 py-10 md:px-8"><Loading>טוען...</Loading></main></>}><PresentationsStudio/></Suspense>;
}
