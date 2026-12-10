"use client";
import {Suspense,useEffect,useState} from "react";
import {Download, FilePlus2, ImageIcon, ImagePlus, Plus, Save, Sparkles, Trash2} from "lucide-react";
import {AiWarnings, Loading, Notice, PageIntro, Spinner, StudioHeader, catStyle, warningsFrom} from "@/components/ui";
import {useProposalPrefill} from "@/components/studio/useProposalPrefill";
import {DEFAULT_STORY_GENRE, STORY_GENRES, withSceneIds, type Scene, type Story, type StoryInput} from "@/lib/studio/storyboard";
// סיפור שמור כפי שהוא מגיע מהשרת — סיפורים מלפני D1 בלי מזהי סצנות; העורך מצמיד אותם כשהסיפור נפתח
type Saved=StoryInput&{id:string;project_id:string|null};
// scene_id — הסצנה שהתמונה נוצרה ממנה (D1/D3); תמונות שנוצרו לפני כן — בלי, ומחוברות לפי התיאור (prompt)
type Asset={id:string;url:string|null;metadata:{prompt?:string;scene_id?:string}};
// סצנה חדשה שנוצרת בעורך מקבלת מזהה כבר כאן (D1); השרת מקבל אותו בשמירה, כי הוא תקין
const blank=():Scene=>({id:crypto.randomUUID(),title:"סצנה חדשה",description:"",dialogue:"",visual:""});
const newStory=():Story=>({title:"סיפור חדש",characters:"",scenes:[blank()]});
function StoryboardsStudio(){
 const [story,setStory]=useState<Story>(newStory);
 const [idea,setIdea]=useState("");const [genre,setGenre]=useState<string>(DEFAULT_STORY_GENRE);const [count,setCount]=useState(6);const [id,setId]=useState("");const [projectId,setProjectId]=useState("");const [saved,setSaved]=useState<Saved[]>([]);const [projects,setProjects]=useState<{id:string;title:string}[]>([]);const [assets,setAssets]=useState<Asset[]>([]);const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
 // הערות מהבדיקות בשרת על לוח הסיפור שנוצר (lib/studio/checks.ts). מתאפסות כשהסצנות מוזזות, נוספות או מוסרות (מספרי
 // הסצנות בהערה כבר לא נכונים), או כשנטען סיפור אחר
 const [warnings,setWarnings]=useState<string[]>([]);
 // מה שנשלח למודל כהקשר כשהסיפור נוצר (D3) — נשלח בשמירה הראשונה אחרי היצירה ומתאפס אחריה, וגם כשנטען סיפור אחר או חדש
 const [manifest,setManifest]=useState<unknown>(null);
 // פתיחה מהצעה של העוזר (?proposal=): הרעיון, מספר הסצנות, הז׳אנר והפרויקט של השיחה נכנסים לטופס; "יצירה" נשארת לחיצה שלכם
 // prefilling — המילוי בדרך: השדות שהוא כותב אליהם, בחירת סיפור שמור והפרויקט נעולים עד שהוא מסתיים
 const prefilling=useProposalPrefill("storyboards",(p,project)=>{setIdea(p.idea);setCount(p.count);setGenre(p.genre);if(project)setProjectId(project);setMessage("הטופס מולא מההצעה של העוזר. בדקו את הפרטים ולחצו על יצירה.");},setMessage);
 async function request(body?:object){const res=await fetch("/api/storyboards",body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});const d=await res.json();if(!res.ok)throw Error(d.error);return d;}
 async function refresh(){setSaved((await request()).stories);}
 async function gallery(){const res=await fetch("/api/images");const d=await res.json();if(res.ok)setAssets(d.images);}
 useEffect(()=>{refresh().catch(e=>setMessage(e.message));void gallery().catch(()=>{});fetch("/api/projects").then(r=>r.json()).then(d=>setProjects(d.projects||[])).catch(()=>{});},[]);
 async function run(fn:()=>Promise<void>){setBusy(true);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"שגיאה");}finally{setBusy(false);}}
 function edit(i:number,k:Exclude<keyof Scene,"id">,v:string){setStory(s=>({...s,scenes:s.scenes.map((x,j)=>i===j?{...x,[k]:v}:x)}));}
 function move(i:number,d:number){setWarnings([]);setStory(s=>{const a=[...s.scenes];[a[i],a[i+d]]=[a[i+d],a[i]];return {...s,scenes:a};});}
 // תמונת סצנה: עם מזהה הסצנה, ומזהה הסיפור כשהוא כבר נשמר — כדי שהתמונה תישאר מחוברת לסצנה גם אחרי עריכה של התיאור (D3)
 async function image(s:Scene){const res=await fetch("/api/images",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:s.visual,style:"illustration",ratio:"landscape",projectId,source:{storyboardId:id||null,sceneId:s.id}})});const d=await res.json();if(!res.ok)throw Error(d.error);await gallery();setMessage(["התמונה נשמרה בגלריה.",...warningsFrom(d.warnings)].join(" "));}
 function exportStory(){const text="# "+story.title+"\n\n## דמויות\n"+story.characters+"\n\n"+story.scenes.map((s,i)=>"## "+(i+1)+". "+s.title+"\n\n"+s.description+"\n\n### דיאלוג\n"+s.dialogue+"\n\n### הנחיה חזותית\n"+s.visual).join("\n\n");const url=URL.createObjectURL(new Blob([text],{type:"text/markdown;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="storyboard.md";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <>
 <StudioHeader/>
 <main className="mx-auto max-w-6xl px-4 py-10 md:px-8 md:py-12">
 <PageIntro title="סטודיו הסיפורים" description="רעיון אחד, והעוזר בונה דמויות, סצנות ודיאלוגים שאפשר לערוך ולסדר."/>
 <form onSubmit={e=>{e.preventDefault();void run(async()=>{setWarnings([]);const d=await request({action:"generate",idea,genre,count,projectId});setStory(withSceneIds(d.story));setManifest(d.manifest??null);setWarnings(warningsFrom(d.warnings));setId("");});}} className="mk-panel space-y-4 p-4 md:p-5">
  <label className="block"><span className="mk-label">רעיון לסיפור או סרט</span><textarea required disabled={prefilling} maxLength={4000} value={idea} onChange={e=>setIdea(e.target.value)} placeholder="רעיון לסיפור או סרט" aria-label="רעיון" className="mk-input min-h-24"/></label>
  <div className="flex flex-wrap items-end gap-3">
   <label className="block"><span className="mk-label">ז׳אנר</span><select aria-label="ז׳אנר" disabled={prefilling} value={genre} onChange={e=>setGenre(e.target.value)} className="mk-input w-auto min-w-[150px]">{STORY_GENRES.map(g=><option key={g}>{g}</option>)}</select></label>
   <label className="block"><span className="mk-label">סצנות</span><input type="number" disabled={prefilling} min={3} max={12} value={count} onChange={e=>setCount(Number(e.target.value))} className="mk-input w-24 font-mono"/></label>
   <button disabled={busy||prefilling} className="mk-btn mk-btn-primary mk-sheen">{busy?<><Spinner/>רק רגע...</>:<><Sparkles size={16}/>יצירת לוח סיפור</>}</button>
  </div>
 </form>
 {prefilling&&<Notice className="mt-4">ממלאים את הטופס מההצעה של העוזר...</Notice>}
 {message&&<Notice className="mt-4">{message}</Notice>}
 <AiWarnings warnings={warnings} className="mt-4"/>

 <div className="mk-card my-5 flex flex-wrap items-center gap-2 p-3">
  <select aria-label="סיפורים שמורים" disabled={prefilling} value={id} onChange={e=>{const s=saved.find(x=>x.id===e.target.value);if(s){setWarnings([]);setManifest(null);setStory(withSceneIds({title:s.title,characters:s.characters,scenes:s.scenes}));setId(s.id);setProjectId(s.project_id||"");}}} className="mk-input w-auto min-w-[170px]"><option value="">סיפורים שמורים</option>{saved.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select>
  <button disabled={busy} onClick={()=>{setWarnings([]);setManifest(null);setId("");setStory(newStory());}} className="mk-btn mk-btn-ghost"><FilePlus2 size={15}/>חדש</button>
  <span className="mx-1 hidden h-6 w-px bg-mk-border sm:block" aria-hidden/>
  <select aria-label="פרויקט" disabled={prefilling} value={projectId} onChange={e=>setProjectId(e.target.value)} className="mk-input w-auto min-w-[150px]"><option value="">ללא פרויקט</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>
  <div className="ms-auto flex flex-wrap gap-2">
   <button disabled={!id||busy} onClick={()=>{if(confirm("למחוק את הסיפור?"))void run(async()=>{await request({action:"delete",id});setWarnings([]);setId("");setStory(newStory());await refresh();});}} className="mk-btn mk-btn-danger"><Trash2 size={15}/>מחיקה</button>
   <button onClick={exportStory} className="mk-btn mk-btn-secondary"><Download size={15}/>ייצוא Markdown</button>
   <button disabled={busy} onClick={()=>run(async()=>{const d=await request({action:"save",id,story,projectId,...(manifest?{manifest}:{})});setManifest(null);setId(d.story.id);await refresh();setMessage("הסיפור נשמר");})} className="mk-btn mk-btn-primary"><Save size={15}/>שמירה</button>
  </div>
 </div>

 <label className="mb-4 block"><span className="mk-label">שם הסיפור</span><input aria-label="שם הסיפור" maxLength={200} value={story.title} onChange={e=>setStory({...story,title:e.target.value})} className="mk-input text-xl md:text-xl"/></label>
 <label className="mb-6 block"><span className="mk-label">דמויות</span><textarea maxLength={8000} value={story.characters} onChange={e=>setStory({...story,characters:e.target.value})} className="mk-input min-h-24"/></label>

 <div className="grid gap-4 md:grid-cols-2">{story.scenes.map((s,i)=>{const a=sceneImage(assets,s);return <article key={s.id} className="mk-card space-y-3 p-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <strong className="flex items-center gap-2 font-normal text-[15px] text-mk-fg"><span className="flex h-7 min-w-7 items-center justify-center rounded-lg bg-mk-primary/10 px-1.5 font-mono text-xs text-mk-primary-ink">{i+1}</span>סצנה {i+1}</strong>
   <div className="-me-2 flex gap-0.5">
    <button disabled={i===0} onClick={()=>move(i,-1)} className="mk-btn mk-btn-ghost mk-btn-sm">הקדמה</button>
    <button disabled={i===story.scenes.length-1} onClick={()=>move(i,1)} className="mk-btn mk-btn-ghost mk-btn-sm">איחור</button>
    <button disabled={story.scenes.length===1} onClick={()=>{setWarnings([]);setStory({...story,scenes:story.scenes.filter((_,j)=>i!==j)});}} className="mk-btn mk-btn-danger mk-btn-sm">הסרה</button>
   </div>
  </div>
  {a?.url?<img src={a.url} alt={s.title} className="aspect-video w-full rounded-xl border border-mk-border bg-mk-panel object-contain"/>:<div className="mk-hatch flex aspect-video flex-col items-center justify-center gap-2 rounded-xl border border-mk-border text-sm text-mk-muted-ink" style={catStyle("clay")}><ImageIcon size={22} className="text-mk-cat-clay" aria-hidden/>תמונה לסצנה</div>}
  {(["title","description","dialogue","visual"] as const).map((k,j)=><label key={k} className="block"><span className="mk-label">{["כותרת","תיאור סצנה","דיאלוג","הנחיה חזותית"][j]}</span><textarea maxLength={4000} value={s[k]} onChange={e=>edit(i,k,e.target.value)} rows={k==="title"?1:3} className="mk-input"/></label>)}
  <button disabled={busy||!s.visual.trim()} onClick={()=>run(()=>image(s))} className="mk-btn mk-btn-secondary w-full"><ImagePlus size={15} className="text-mk-primary"/>יצירת תמונת סצנה</button>
 </article>})}</div>
 <button disabled={story.scenes.length>=24} onClick={()=>{setWarnings([]);setStory({...story,scenes:[...story.scenes,blank()]});}} className="mk-btn mk-btn-dashed my-5 w-full sm:w-auto"><Plus size={15}/>סצנה חדשה</button>
 </main>
 </>
}
/**
 * התמונה של סצנה: קודם לפי מזהה הסצנה (metadata.scene_id — נשאר נכון גם אחרי עריכה של התיאור החזותי), ואם אין — לפי התיאור, כמו
 * לפני D3, כדי שתמונות ישנות ימשיכו להופיע. כשיש כמה, הראשונה ברשימה (הגלריה ממוינת מהחדשה לישנה)
 */
function sceneImage(assets:Asset[],s:Scene):Asset|undefined{return assets.find(a=>a.metadata.scene_id===s.id)??assets.find(a=>a.metadata.prompt===s.visual);}
// useSearchParams (מילוי הטופס מהצעה של העוזר — components/studio/useProposalPrefill.ts) דורש Suspense בעמוד שנבנה מראש
export default function Storyboards(){
 return <Suspense fallback={<><StudioHeader/><main className="mx-auto max-w-7xl px-4 py-10 md:px-8"><Loading>טוען...</Loading></main></>}><StoryboardsStudio/></Suspense>;
}
