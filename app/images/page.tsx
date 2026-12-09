"use client";
import {Suspense,useEffect,useState} from "react";
import Link from "next/link";
import {Download, ImageIcon, RefreshCw, Repeat, Sparkles} from "lucide-react";
import {IMAGE_RATIO_LABELS, IMAGE_STYLES} from "@/lib/studio/image";
import {AiWarnings, EmptyState, Loading, Notice, PageIntro, SectionTitle, Spinner, StudioHeader, catStyle, warningsFrom} from "@/components/ui";
import {useProposalPrefill} from "@/components/studio/useProposalPrefill";
// engineered_prompt: ההנחיה באנגלית שמוח התמונות בנה ושנשלחה למחולל (משלב 5; בתמונות ישנות, או כשהמוח נכשל, אין)
type Asset={id:string;url:string|null;file_name:string;metadata:{prompt?:string;style?:string;ratio?:string;engineered_prompt?:string};project_id:string|null};
type Project={id:string;title:string};
// אפשרויות הבחירה, משותפות לטופס ולתגים שעל כל תמונה בגלריה
// מ-lib/studio/image.ts — אותן רשימות של הנתיב ושל כרטיס האישור של ה-Copilot
const styles:Record<string,string>=IMAGE_STYLES;
const ratios:Record<string,string>=IMAGE_RATIO_LABELS;
function ImageStudioPage(){
 const [prompt,setPrompt]=useState("");const [style,setStyle]=useState("natural");const [ratio,setRatio]=useState("square");const [projectId,setProjectId]=useState("");const [projects,setProjects]=useState<Project[]>([]);const [images,setImages]=useState<Asset[]>([]);const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [loading,setLoading]=useState(true);
 // הערות על התמונה האחרונה שנוצרה — למשל כשההנחיה המשופרת לא נבנתה והתמונה נוצרה מהתיאור (app/api/images)
 const [warnings,setWarnings]=useState<string[]>([]);
 // פתיחה מהצעה של העוזר (?proposal=): התיאור, הסגנון, היחס והפרויקט של השיחה נכנסים לטופס; "יצירה" נשארת לחיצה שלכם
 const [notice,setNotice]=useState("");
 // prefilling — המילוי בדרך: השדות שהוא כותב אליהם ו"שימוש חוזר בהנחיה" נעולים עד שהוא מסתיים
 const prefilling=useProposalPrefill("images",(p,project)=>{setPrompt(p.description);setStyle(p.style);setRatio(p.ratio);if(project)setProjectId(project);setNotice("הטופס מולא מההצעה של העוזר. בדקו את הפרטים ולחצו על יצירה.");},setError);
 async function load(){const res=await fetch("/api/images",{cache:"no-store"});const d=await res.json();if(!res.ok)throw Error(d.error);setImages(d.images);}
 useEffect(()=>{load().catch(e=>setError(e.message)).finally(()=>setLoading(false));fetch("/api/projects").then(r=>r.json()).then(d=>setProjects(d.projects||[])).catch(()=>{});},[]);
 async function generate(){setBusy(true);setError("");setNotice("");setWarnings([]);try{const res=await fetch("/api/images",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt,style,ratio,projectId})});const d=await res.json();if(!res.ok)throw Error(d.error);setWarnings(warningsFrom(d.warnings));await load();}catch(e){setError(e instanceof Error?e.message:"שגיאה");}finally{setBusy(false);}}
 async function download(a:Asset){try{if(!a.url)return;const res=await fetch(a.url);if(!res.ok)throw Error();const url=URL.createObjectURL(await res.blob());const link=document.createElement("a");link.href=url;link.download=a.file_name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{setError("ההורדה נכשלה. רעננו את הגלריה ונסו שוב.");}}
 return <>
 <StudioHeader><Link href="/login" className="mk-btn mk-btn-ghost mk-btn-sm">כניסה לחשבון</Link></StudioHeader>
 <main className="mx-auto max-w-6xl px-4 py-10 md:px-8 md:py-12">
 <PageIntro title="סטודיו התמונות" description="הופכים דמיון לתמונה."/>
 <form onSubmit={e=>{e.preventDefault();void generate();}} className="mk-panel mb-10 space-y-4 p-4 md:p-5">
  <label className="block"><span className="mk-label">תיאור התמונה</span><textarea required disabled={prefilling} maxLength={4000} value={prompt} onChange={e=>setPrompt(e.target.value)} className="mk-input min-h-32" placeholder="תארו את התמונה שתרצו ליצור..."/></label>
  <div className="grid gap-4 sm:grid-cols-3">
   <label className="block"><span className="mk-label">סגנון</span><select disabled={prefilling} value={style} onChange={e=>setStyle(e.target.value)} className="mk-input">{Object.entries(styles).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
   <label className="block"><span className="mk-label">יחס תמונה</span><select disabled={prefilling} value={ratio} onChange={e=>setRatio(e.target.value)} className="mk-input">{Object.entries(ratios).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
   <label className="block"><span className="mk-label">שיוך לפרויקט</span><select disabled={prefilling} value={projectId} onChange={e=>setProjectId(e.target.value)} className="mk-input"><option value="">ללא פרויקט</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
  </div>
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-mk-border pt-4">
   <button disabled={busy||prefilling||!prompt.trim()} className="mk-btn mk-btn-primary mk-sheen">{busy?<><Spinner/>יוצרים תמונה...</>:<><Sparkles size={16}/>יצירת תמונה</>}</button>
   <p className="text-xs text-mk-muted-ink">עד 5 ניסיונות יצירה ביום לחשבון. יצירה עשויה להימשך מספר דקות.</p>
  </div>
 </form>
 {error&&<Notice tone="error" role="alert" className="mb-4">{error}</Notice>}
 {prefilling&&<Notice className="mb-4">ממלאים את הטופס מההצעה של העוזר...</Notice>}
 {notice&&<Notice className="mb-4">{notice}</Notice>}
 <AiWarnings warnings={warnings} className="mb-4"/>
 <div className="mb-5 flex items-end justify-between gap-3">
  <SectionTitle>גלריית היצירות שלי {!loading&&<span className="font-mono text-sm text-mk-muted-ink">({images.length})</span>}</SectionTitle>
  <button onClick={()=>load().catch(e=>setError(e.message))} className="mk-btn mk-btn-secondary mk-btn-sm"><RefreshCw size={14}/>רענון</button>
 </div>
 {loading?<Loading>טוען...</Loading>:!images.length?<EmptyState icon={<ImageIcon size={21}/>} title="אין עדיין תמונות" description="התמונות שתיצרו יישמרו כאן."/>:<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{images.map(a=><article key={a.id} className="mk-card mk-card-interactive mk-pop flex flex-col overflow-hidden">
  <div className="mk-hatch flex aspect-square items-center justify-center border-b border-mk-border" style={catStyle("sage")}>{a.url?<img src={a.url} alt={a.metadata.prompt||"יצירה"} className="h-full w-full object-contain"/>:<ImageIcon size={28} className="text-mk-muted" aria-hidden/>}</div>
  <div className="flex flex-1 flex-col p-4">
   <p dir="auto" className="line-clamp-3 break-words text-sm leading-6 text-mk-fg-body">{a.metadata.prompt}</p>
   {(a.metadata.style||a.metadata.ratio)&&<div className="mt-3 flex flex-wrap gap-1.5">{a.metadata.style&&<span className="mk-chip text-[11.5px] text-mk-muted-ink">{styles[a.metadata.style]||a.metadata.style}</span>}{a.metadata.ratio&&<span className="mk-chip text-[11.5px] text-mk-muted-ink">{ratios[a.metadata.ratio]||a.metadata.ratio}</span>}</div>}
   {a.metadata.engineered_prompt&&<details className="mt-3 text-xs"><summary className="cursor-pointer select-none text-mk-muted-ink hover:text-mk-fg">ההנחיה שנשלחה למחולל</summary><p dir="ltr" className="mk-unfold mt-2 whitespace-pre-wrap break-words rounded-lg border border-mk-border bg-mk-panel p-2.5 text-left font-mono text-[12px] leading-5 text-mk-fg-body">{a.metadata.engineered_prompt}</p></details>}
   <div className="-mx-2 mt-auto flex flex-wrap gap-1 pt-3">
    <button onClick={()=>download(a)} className="mk-btn mk-btn-ghost mk-btn-sm"><Download size={14}/>הורדה</button>
    <button disabled={prefilling} onClick={()=>{setPrompt(a.metadata.prompt||"");setStyle(a.metadata.style||"natural");setRatio(a.metadata.ratio||"square");setProjectId(a.project_id||"");window.scrollTo({top:0,behavior:"smooth"});}} className="mk-btn mk-btn-ghost mk-btn-sm"><Repeat size={14}/>שימוש חוזר בהנחיה</button>
   </div>
  </div>
 </article>)}</div>}
 </main>
 </>
}
// useSearchParams (מילוי הטופס מהצעה של העוזר — components/studio/useProposalPrefill.ts) דורש Suspense בעמוד שנבנה מראש
export default function ImageStudio(){
 return <Suspense fallback={<><StudioHeader/><main className="mx-auto max-w-7xl px-4 py-10 md:px-8"><Loading>טוען...</Loading></main></>}><ImageStudioPage/></Suspense>;
}
