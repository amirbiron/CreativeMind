"use client";
import {Suspense,useEffect,useRef,useState} from "react";
import {useSearchParams} from "next/navigation";
import {Download, FilePlus2, Plus, Save, Sparkles, Trash2, TriangleAlert} from "lucide-react";
import {AiWarnings, Loading, Notice, PageIntro, Spinner, StudioHeader, warningsFrom} from "@/components/ui";
import {useProposalPrefill} from "@/components/studio/useProposalPrefill";
import {MAX_BULLETS_PER_SLIDE, bulletsFromText, withSlideIds, type Deck, type DeckInput, type Slide} from "@/lib/studio/presentation";
// מצגת שמורה כפי שהיא מגיעה מהשרת — מצגות מלפני D1 בלי מזהי שקופיות; העורך מצמיד אותם כשהיא נפתחת (openSaved).
// revision — מונה השמירות; נשלח בחזרה בשמירה הבאה, כדי שעותק ישן לא ידרוס מצגת שנשמרה אחריו (save_presentation)
type Saved=DeckInput&{id:string;theme:string;project_id:string|null;revision:number};
// שקופית חדשה שנוצרת בעורך מקבלת מזהה כבר כאן (D1); השרת מקבל אותו בשמירה, כי הוא תקין
const newSlide=(title:string):Slide=>({id:crypto.randomUUID(),title,bullets:[],notes:""});
const newDeck=():Deck=>({title:"מצגת חדשה",slides:[newSlide("שקופית ראשונה")]});
const themes:Record<string,{bg:string;fg:string;accent:string}>={light:{bg:"FFFFFF",fg:"171717",accent:"737373"},dark:{bg:"171717",fg:"FFFFFF",accent:"BBBBBB"},warm:{bg:"F7F2E9",fg:"40352D",accent:"987653"}};
function PresentationsStudio(){
 const [topic,setTopic]=useState("");const [audience,setAudience]=useState("");const [count,setCount]=useState(6);const [deck,setDeck]=useState<Deck>(newDeck);const [index,setIndex]=useState(0);const [theme,setTheme]=useState("light");const [saved,setSaved]=useState<Saved[]>([]);const [id,setId]=useState("");const [projectId,setProjectId]=useState("");const [projects,setProjects]=useState<{id:string;title:string}[]>([]);const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
 // הערות מהבדיקות בשרת על המצגת שנוצרה (lib/studio/checks.ts). מתאפסות כשמספר השקופיות משתנה או כשנטענת מצגת אחרת
 const [warnings,setWarnings]=useState<string[]>([]);
 // מה שנשלח למודל כהקשר כשהמצגת נוצרה (D3) — נשלח בשמירה הראשונה אחרי היצירה, ומתאפס אחריה: עדכון בלי יצירה חדשה לא נוגע בו.
 // מתאפס גם כשנטענת מצגת אחרת או חדשה, כדי שלא יישמר עם מצגת שלא נוצרה ממנו
 const [manifest,setManifest]=useState<unknown>(null);
 // מונה השמירות של המצגת הפתוחה (null — מצגת שעוד לא נשמרה), והמונה העדכני שהשרת החזיר ב-409: כל עוד הוא לא null מוצגת ההתנגשות,
 // והמשתמש בוחר בין טעינת השמורה לבין שמירת העותק שלו בכל זאת. בלי היסטוריית גרסאות למצגות, באחת מהן עותק אחד נמחק
 const [revision,setRevision]=useState<number|null>(null);const [conflict,setConflict]=useState<number|null>(null);
 // פתיחה מהצעה של העוזר (?proposal=): הנושא, מספר השקופיות, הקהל והפרויקט של השיחה נכנסים לטופס; "יצירה" נשארת לחיצה שלכם
 // prefilling — המילוי בדרך: השדות שהוא כותב אליהם, בחירת מצגת שמורה והפרויקט נעולים עד שהוא מסתיים
 const prefilling=useProposalPrefill("presentations",(p,project)=>{setTopic(p.topic);setCount(p.count);setAudience(p.audience);if(project)setProjectId(project);setMessage("הטופס מולא מההצעה של העוזר. בדקו את הפרטים ולחצו על יצירה.");},setMessage);
 // פתיחה של מצגת שמורה מקישור (?id= — מעמוד הריצה, שלב 7): אחרי שהרשימה נטענה, פעם אחת לכל מזהה. מצגת שלא ברשימה (לא של המשתמש,
 // או ישנה מ-100 האחרונות) — הודעה, בלי לפתוח כלום
 const openId=useSearchParams().get("id");const opened=useRef<string|null>(null);const [listLoaded,setListLoaded]=useState(false);
 useEffect(()=>{if(!openId||!listLoaded||opened.current===openId)return;opened.current=openId;const s=saved.find(x=>x.id===openId);if(s)openSaved(s);else setMessage("המצגת מהקישור לא נמצאה ברשימת המצגות השמורות.");},[openId,listLoaded,saved]);
 const slide=deck.slides[index];const colors=themes[theme]||themes.light;
 async function refresh():Promise<Saved[]>{const res=await fetch("/api/presentations");const d=await res.json();if(!res.ok)throw Error(d.error);setSaved(d.presentations);setListLoaded(true);return d.presentations;}
 function openSaved(s:Saved){setWarnings([]);setManifest(null);setConflict(null);setDeck(withSlideIds({title:s.title,slides:s.slides}));setTheme(s.theme);setProjectId(s.project_id||"");setId(s.id);setRevision(s.revision);setIndex(0);}
 // שמירה. מצגת קיימת נשלחת עם מונה השמירות שהעורך מחזיק; 409 — היא נשמרה במקום אחר (לשונית, מכשיר או ריצה) אחרי שנפתחה כאן.
 // base — רק ב"שמירת העותק שלי בכל זאת": המונה העדכני מה-409, כך שהשמירה עוברת. אם שוב נשמרה בינתיים — שוב 409
 async function save(base?:number){const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"save",id,deck,theme,projectId,...(id?{baseRevision:base??revision}:{}),...(manifest?{manifest}:{})})});const d=await res.json();
  if(res.status===409&&d.code==="conflict"&&Number.isInteger(d.revision)){setConflict(d.revision);return;}
  if(!res.ok)throw Error(d.error);
  setConflict(null);setManifest(null);setId(d.presentation.id);setRevision(Number.isInteger(d.presentation.revision)?d.presentation.revision:null);await refresh();setMessage("המצגת נשמרה");}
 // "טעינת הגרסה השמורה" אחרי התנגשות: השינויים שכאן נמחקים, והעורך מקבל את מה שבמסד (כולל המונה העדכני)
 async function loadSaved(){const list=await refresh();const s=list.find(x=>x.id===id);if(!s){setConflict(null);setMessage("המצגת לא נמצאה ברשימת המצגות השמורות.");return;}openSaved(s);setMessage("נטענה הגרסה השמורה");}
 useEffect(()=>{refresh().catch(e=>setMessage(e.message));fetch("/api/projects").then(r=>r.json()).then(d=>setProjects(d.projects||[])).catch(()=>{});},[]);
 async function run(fn:()=>Promise<void>){setBusy(true);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"שגיאה");}finally{setBusy(false);}}
 async function request(body:object){const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const d=await res.json();if(!res.ok)throw Error(d.error);return d;}
 function edit(patch:Partial<Slide>){setDeck(d=>({...d,slides:d.slides.map((s,i)=>i===index?{...s,...patch}:s)}));}
 async function exportDeck(){const {default:PptxGenJS}=await import("pptxgenjs");const pptx=new PptxGenJS();pptx.layout="LAYOUT_WIDE";pptx.author="CreativeMind AI";pptx.title=deck.title;for(const s of deck.slides){const page=pptx.addSlide();page.background={color:colors.bg};page.addText(s.title,{x:0.7,y:0.5,w:11.9,h:1.2,fontFace:"Arial",fontSize:30,bold:true,color:colors.fg,align:"right",rtlMode:true,fit:"shrink"});page.addText(s.bullets.map(b=>"• "+b).join("\n"),{x:0.8,y:1.9,w:11.7,h:4.8,fontFace:"Arial",fontSize:23,color:colors.fg,align:"right",rtlMode:true,breakLine:false,fit:"shrink",valign:"top"});if(s.notes)page.addNotes(s.notes);}await pptx.writeFile({fileName:"CreativeMind.pptx"});}
 return <>
 <StudioHeader/>
 <main className="mx-auto max-w-7xl px-4 py-10 md:px-8 md:py-12">
 <PageIntro title="סטודיו המצגות" description="נושא וקהל יעד, והעוזר בונה שלד של מצגת שאפשר לערוך ולייצא."/>
 <form onSubmit={e=>{e.preventDefault();void run(async()=>{setWarnings([]);const d=await request({action:"generate",topic,audience,count,projectId});setDeck(withSlideIds(d.deck));setManifest(d.manifest??null);setWarnings(warningsFrom(d.warnings));setIndex(0);setId("");setRevision(null);setConflict(null);});}} className="mk-panel space-y-4 p-4 md:p-5">
  <label className="block"><span className="mk-label">נושא המצגת</span><textarea required disabled={prefilling} maxLength={3000} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="נושא המצגת" aria-label="נושא המצגת" className="mk-input min-h-24"/></label>
  <div className="flex flex-wrap items-end gap-3">
   <label className="block min-w-[200px] flex-1"><span className="mk-label">קהל יעד</span><input disabled={prefilling} value={audience} onChange={e=>setAudience(e.target.value)} placeholder="קהל יעד" aria-label="קהל יעד" className="mk-input"/></label>
   <label className="block"><span className="mk-label">שקופיות</span><input type="number" disabled={prefilling} min={3} max={12} value={count} onChange={e=>setCount(Number(e.target.value))} className="mk-input w-24 font-mono"/></label>
   <button disabled={busy||prefilling} className="mk-btn mk-btn-primary mk-sheen">{busy?<><Spinner/>רק רגע...</>:<><Sparkles size={16}/>יצירה באמצעות AI</>}</button>
  </div>
 </form>
 {prefilling&&<Notice className="mt-4">ממלאים את הטופס מההצעה של העוזר...</Notice>}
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
  <button disabled={busy} onClick={()=>{setWarnings([]);setManifest(null);setId("");setRevision(null);setConflict(null);setDeck(newDeck());setIndex(0);}} className="mk-btn mk-btn-ghost"><FilePlus2 size={15}/>מצגת חדשה</button>
  <span className="mx-1 hidden h-6 w-px bg-mk-border sm:block" aria-hidden/>
  <select aria-label="פרויקט" disabled={prefilling} value={projectId} onChange={e=>setProjectId(e.target.value)} className="mk-input w-auto min-w-[150px]"><option value="">ללא פרויקט</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>
  <select aria-label="ערכת עיצוב" value={theme} onChange={e=>setTheme(e.target.value)} className="mk-input w-auto min-w-[110px]"><option value="light">בהיר</option><option value="dark">כהה</option><option value="warm">חם</option></select>
  <div className="ms-auto flex flex-wrap gap-2">
   <button disabled={busy} onClick={()=>run(exportDeck)} className="mk-btn mk-btn-secondary"><Download size={15}/>ייצוא PowerPoint</button>
   <button disabled={busy} onClick={()=>run(()=>save())} className="mk-btn mk-btn-primary"><Save size={15}/>שמירה</button>
  </div>
 </div>

 <label className="mb-4 block"><span className="mk-label">שם המצגת</span><input aria-label="שם המצגת" maxLength={200} value={deck.title} onChange={e=>setDeck({...deck,title:e.target.value})} className="mk-input text-lg md:text-lg"/></label>
 <div className="grid gap-4 lg:grid-cols-[210px_minmax(0,1fr)_minmax(0,1fr)]">
  <aside className="mk-panel h-fit space-y-1.5 p-2.5">
   {deck.slides.map((s,i)=><button key={s.id} onClick={()=>setIndex(i)} aria-current={i===index?"true":undefined} className={"flex min-h-11 w-full items-start gap-2.5 rounded-[10px] px-3 py-2.5 text-start text-sm transition-colors "+(i===index?"bg-mk-card text-mk-fg shadow-[var(--shadow-mk-card),0_0_0_1px_var(--color-mk-border)]":"text-mk-fg-body hover:bg-mk-hover")}><span className={"mt-0.5 font-mono text-[11px] "+(i===index?"text-mk-primary":"text-mk-muted-ink")}>{String(i+1).padStart(2,"0")}</span><span dir="auto" className="min-w-0 break-words">{s.title}</span></button>)}
   <button disabled={deck.slides.length>=30} onClick={()=>{setWarnings([]);setIndex(deck.slides.length);setDeck({...deck,slides:[...deck.slides,newSlide("שקופית חדשה")]});}} className="mk-btn mk-btn-dashed w-full"><Plus size={15}/>שקופית</button>
  </aside>
  <section className="mk-card space-y-4 p-4 md:p-5">
   <h2 className="flex items-center justify-between gap-2 text-[15px] text-mk-fg">עריכת שקופית <span className="mk-meta">{index+1} / {deck.slides.length}</span></h2>
   <label className="block"><span className="mk-label">כותרת</span><input aria-label="כותרת" maxLength={200} value={slide.title} onChange={e=>edit({title:e.target.value})} className="mk-input"/></label>
   <label className="block"><span className="mk-label">נקודות (נקודה בכל שורה, עד {MAX_BULLETS_PER_SLIDE})</span><textarea aria-label="נקודות" value={slide.bullets.join("\n")} onChange={e=>edit({bullets:bulletsFromText(e.target.value)})} placeholder="נקודה בכל שורה" className="mk-input min-h-40"/></label>
   <label className="block"><span className="mk-label">הערות מרצה</span><textarea aria-label="הערות מרצה" maxLength={3000} value={slide.notes} onChange={e=>edit({notes:e.target.value})} placeholder="הערות מרצה" className="mk-input min-h-24"/></label>
   <button disabled={deck.slides.length===1} onClick={()=>{setWarnings([]);setIndex(Math.max(0,index-1));setDeck({...deck,slides:deck.slides.filter((_,i)=>i!==index)});}} className="mk-btn mk-btn-danger mk-btn-sm -ms-2"><Trash2 size={14}/>הסרת שקופית</button>
  </section>
  <section className="min-w-0">
   <h2 className="mb-3 text-[15px] text-mk-fg">תצוגה מקדימה</h2>
   <div style={{background:"#"+colors.bg,color:"#"+colors.fg}} className="aspect-video overflow-auto rounded-xl border border-mk-border p-6 shadow-mk-hover"><h3 className="mb-4 text-xl font-bold">{slide.title}</h3><ul className="list-disc space-y-2 ps-5">{slide.bullets.map((b,i)=><li key={i}>{b}</li>)}</ul></div>
  </section>
 </div>
 </main>
 </>
}
// useSearchParams (מילוי הטופס מהצעה של העוזר — components/studio/useProposalPrefill.ts) דורש Suspense בעמוד שנבנה מראש
export default function Presentations(){
 return <Suspense fallback={<><StudioHeader/><main className="mx-auto max-w-7xl px-4 py-10 md:px-8"><Loading>טוען...</Loading></main></>}><PresentationsStudio/></Suspense>;
}
