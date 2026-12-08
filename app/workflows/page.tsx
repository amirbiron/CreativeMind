"use client";
import {useEffect,useState,useRef} from "react";
import {Check, Download, Play, Plus, Save, Square, Workflow} from "lucide-react";
import {AiHeading, Notice, PageIntro, Spinner, StudioHeader} from "@/components/ui";
const agents:Record<string,string>={planner:"תכנון",writer:"כתיבה",designer:"עיצוב חזותי",reviewer:"ביקורת ושיפור"};
type Saved={id:string;title:string;goal:string;steps:string[]};
type Result={agent:string;output:string};
export default function Workflows(){
 const [title,setTitle]=useState("תהליך יצירה חדש");const [goal,setGoal]=useState("");const [steps,setSteps]=useState(["planner","writer","reviewer"]);const [saved,setSaved]=useState<Saved[]>([]);const [results,setResults]=useState<Result[]>([]);const [busy,setBusy]=useState(false);const [active,setActive]=useState(-1);const [message,setMessage]=useState("");const stop=useRef(false);
 async function request(body?:object){const res=await fetch("/api/workflows",body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});const d=await res.json();if(!res.ok)throw Error(d.error);return d;}
 async function refresh(){setSaved((await request()).workflows);}
 useEffect(()=>{refresh().catch(e=>setMessage(e.message));},[]);
 async function run(){setBusy(true);setResults([]);setMessage("");stop.current=false;let previous="";try{for(let i=0;i<steps.length;i++){if(stop.current)break;setActive(i);const d=await request({action:"step",agent:steps[i],goal,previous:previous.slice(-24000)});previous+="\n"+agents[steps[i]]+":\n"+d.output;setResults(x=>[...x,{agent:steps[i],output:d.output}]);}setMessage(stop.current?"התהליך נעצר":"התהליך הסתיים");}catch(e){setMessage(e instanceof Error?e.message:"שגיאה");}finally{setActive(-1);setBusy(false);}}
 async function save(){setBusy(true);try{await request({action:"save",title,goal,steps});await refresh();setMessage("התבנית נשמרה");}catch(e){setMessage(e instanceof Error?e.message:"שגיאה");}finally{setBusy(false);}}
 function download(){const text="# "+title+"\n\n"+results.map(x=>"## "+agents[x.agent]+"\n"+x.output).join("\n\n");const u=URL.createObjectURL(new Blob([text],{type:"text/markdown;charset=utf-8"}));const a=document.createElement("a");a.href=u;a.download="workflow.md";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 return <>
 <StudioHeader/>
 <main className="mx-auto max-w-5xl px-4 py-10 md:px-8 md:py-12">
 <PageIntro title="סוכני יצירה ותהליכי עבודה" description="בנו רצף סוכנים שעובדים יחד על מטרה אחת."/>
 <fieldset disabled={busy} className="mk-panel space-y-4 p-4 md:p-5">
  <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
   <label className="block"><span className="mk-label">תבניות שמורות</span><select aria-label="תבניות שמורות" defaultValue="" onChange={e=>{const s=saved.find(x=>x.id===e.target.value);if(s){setTitle(s.title);setGoal(s.goal);setSteps(s.steps);setResults([]);}}} className="mk-input"><option value="">תבניות שמורות</option>{saved.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
   <label className="block"><span className="mk-label">שם התהליך</span><input aria-label="שם התהליך" maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} className="mk-input"/></label>
  </div>
  <label className="block"><span className="mk-label">מטרת התהליך</span><textarea aria-label="מטרת התהליך" maxLength={6000} value={goal} onChange={e=>setGoal(e.target.value)} placeholder="מה תרצו ליצור?" className="mk-input min-h-28"/></label>
  <div>
   <span className="mk-label">שלבי התהליך</span>
   <ol className="space-y-2">{steps.map((s,i)=><li key={i} className="mk-card flex flex-wrap items-center gap-2 p-2.5">
    <span className="flex h-8 min-w-8 items-center justify-center rounded-lg bg-mk-primary/10 px-1.5 font-mono text-xs text-mk-primary-ink">{i+1}</span>
    <select aria-label={"סוכן "+(i+1)} value={s} onChange={e=>setSteps(x=>x.map((a,j)=>j===i?e.target.value:a))} className="mk-input w-auto min-w-[170px] flex-1 sm:flex-none">{Object.entries(agents).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
    <div className="ms-auto flex gap-0.5">
     <button disabled={i===0} onClick={()=>setSteps(x=>{const a=[...x];[a[i-1],a[i]]=[a[i],a[i-1]];return a;})} className="mk-btn mk-btn-ghost mk-btn-sm">הקדמה</button>
     <button disabled={steps.length===1} onClick={()=>setSteps(x=>x.filter((_,j)=>j!==i))} className="mk-btn mk-btn-danger mk-btn-sm">הסרה</button>
    </div>
   </li>)}</ol>
   <button disabled={steps.length>=6} onClick={()=>setSteps(x=>[...x,"writer"])} className="mk-btn mk-btn-dashed mt-2 w-full"><Plus size={15}/>הוספת סוכן</button>
  </div>
  <div className="flex flex-wrap gap-2 border-t border-mk-border pt-4">
   <button disabled={!goal.trim()} onClick={run} className="mk-btn mk-btn-primary mk-sheen"><Play size={15}/>הפעלת תהליך</button>
   <button onClick={save} className="mk-btn mk-btn-secondary"><Save size={15}/>שמירת תבנית</button>
  </div>
 </fieldset>

 {(busy||results.length>0)&&<ol className="mt-6 flex flex-wrap gap-2" aria-label="התקדמות התהליך">{steps.map((s,i)=>{const done=i<results.length;const running=busy&&active===i;return <li key={i} className={"mk-chip min-h-8 px-3 text-[12.5px] "+(running?"border-mk-primary/40 text-mk-fg shadow-mk-card":done?"text-mk-fg-body":"text-mk-muted")}>{done?<Check size={13} className="text-mk-success"/>:running?<Spinner className="h-3 w-3"/>:<span className="font-mono text-[11px]">{i+1}</span>}{agents[s]}</li>;})}</ol>}

 {busy&&<div className="mk-fade-in mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-mk-border bg-mk-card px-4 py-3">
  <p className="flex items-center gap-2.5 text-sm text-mk-fg-body"><span className="mk-pulse-dot"/>{active>=0?"מבצע שלב "+(active+1)+" מתוך "+steps.length:"מבצע פעולה..."}</p>
  <button onClick={()=>{stop.current=true;setMessage("עצירה לאחר השלב הנוכחי");}} className="mk-btn mk-btn-danger mk-btn-sm"><Square size={13}/>עצירה לאחר השלב הנוכחי</button>
 </div>}
 {message&&<Notice className="mt-4">{message}</Notice>}

 <div className="mt-6 space-y-4">{results.map((x,i)=><article key={i} className="mk-ai-block mk-pop">
  <div className="border-b border-mk-border px-4 py-3"><AiHeading as="h2">{i+1}. {agents[x.agent]}</AiHeading></div>
  <p dir="auto" className="mk-prose px-4 py-4">{x.output}</p>
 </article>)}</div>
 {results.length===0&&!busy&&<div className="mk-empty mt-6 flex items-center justify-center gap-3 px-6 py-8 text-sm text-mk-muted-ink"><Workflow size={18} className="text-mk-primary"/>התוצרים של כל שלב יופיעו כאן.</div>}
 <button disabled={!results.length} onClick={download} className="mk-btn mk-btn-secondary mt-5"><Download size={15}/>ייצוא תוצרים</button>
 </main>
 </>
}
