"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {Archive, ArchiveRestore, ArrowLeft, FolderOpen, FolderPlus, Pencil, Search, Trash2} from "lucide-react";
import {EmptyState, Loading, Notice, PageIntro, StudioHeader} from "@/components/ui";
type Project={id:string;title:string;description:string;status:string;project_type:string};
export default function Projects(){
 const [items,setItems]=useState<Project[]>([]);
 const [title,setTitle]=useState("");
 const [description,setDescription]=useState("");
 const [editing,setEditing]=useState<string|null>(null);
 const [archived,setArchived]=useState(false);
 const [query,setQuery]=useState("");
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 async function load(){
  try{const res=await fetch("/api/projects",{cache:"no-store"});const data=await res.json();if(!res.ok)throw Error(data.error);setItems(data.projects);}
  catch(e){setError(e instanceof Error?e.message:"שגיאה בטעינה");}finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 async function mutate(path:string,method:string,body?:object){
  setBusy(true);setError("");
  try{const res=await fetch(path,{method,headers:{"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});const data=await res.json();if(!res.ok)throw Error(data.error);await load();return true;}
  catch(e){setError(e instanceof Error?e.message:"שגיאה");return false;}finally{setBusy(false);}
 }
 const visible=items.filter(p=>(p.status==="archived")===archived && (p.title+" "+p.description).includes(query));
 return <>
 <StudioHeader><Link href="/login" className="mk-btn mk-btn-ghost mk-btn-sm">כניסה לחשבון</Link></StudioHeader>
 <main className="mx-auto max-w-6xl px-4 py-10 md:px-8 md:py-12">
 <PageIntro title="הפרויקטים שלי" description="כל הרעיונות שלך, במקום אחד." count={loading?undefined:items.filter(p=>p.status!=="archived").length}/>

 <form className="mk-panel mb-8 space-y-4 p-4 md:p-5" onSubmit={async e=>{e.preventDefault();if(await mutate(editing?"/api/projects/"+editing:"/api/projects",editing?"PATCH":"POST",{title,description})){setTitle("");setDescription("");setEditing(null);}}}>
 <div className="flex items-center gap-3">
  <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] bg-mk-primary/10 text-mk-primary">{editing?<Pencil size={15}/>:<FolderPlus size={15}/>}</span>
  <div><h2 className="text-[14.5px] font-semibold text-mk-fg">{editing?"עריכת פרויקט":"פרויקט חדש"}</h2><p className="text-xs text-mk-muted-ink">שם ותיאור קצר עוזרים לעוזר היצירתי להבין את ההקשר.</p></div>
 </div>
 <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
  <label className="block"><span className="mk-label">שם הפרויקט</span><input aria-label="שם הפרויקט" required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} placeholder="שם הפרויקט" className="mk-input"/></label>
  <label className="block"><span className="mk-label">תיאור</span><textarea aria-label="תיאור הפרויקט" maxLength={2000} value={description} onChange={e=>setDescription(e.target.value)} placeholder="תיאור קצר" rows={1} className="mk-input min-h-[46px] md:min-h-10"/></label>
 </div>
 <div className="flex flex-wrap items-center gap-2">
  <button disabled={busy} className="mk-btn mk-btn-primary">{editing?"שמירת שינויים":"יצירת פרויקט"}</button>
  {editing&&<button type="button" onClick={()=>{setEditing(null);setTitle("");setDescription("");}} className="mk-btn mk-btn-ghost">ביטול</button>}
 </div>
 </form>

 {error&&<Notice tone="error" role="alert" className="mb-4">{error}</Notice>}

 <div className="mb-5 flex flex-wrap items-center gap-3">
  <div className="mk-seg" role="group" aria-label="סינון פרויקטים">
   <button aria-pressed={!archived} onClick={()=>setArchived(false)} className="mk-seg-item"><FolderOpen size={15}/>פעילים</button>
   <button aria-pressed={archived} onClick={()=>setArchived(true)} className="mk-seg-item"><Archive size={15}/>ארכיון</button>
  </div>
  <label className="relative min-w-[220px] flex-1 sm:max-w-xs">
   <Search size={16} className="pointer-events-none absolute inset-s-3.5 top-1/2 -translate-y-1/2 text-mk-muted" aria-hidden/>
   <input aria-label="חיפוש" value={query} onChange={e=>setQuery(e.target.value)} placeholder="חיפוש פרויקטים" className="mk-input ps-10"/>
  </label>
 </div>

 {loading?<Loading>טוען פרויקטים...</Loading>:visible.length===0?<EmptyState icon={archived?<Archive size={21}/>:<FolderOpen size={21}/>} title="אין פרויקטים להצגה" description={archived?"פרויקטים שתעבירו לארכיון יופיעו כאן.":query?"נסו מילת חיפוש אחרת.":"צרו פרויקט ראשון בטופס שלמעלה."}/>:<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{visible.map(p=><article key={p.id} className="mk-card mk-card-interactive mk-pop flex flex-col p-5">
  <h2 dir="auto" className="break-words text-[15.5px] text-mk-fg-body">{p.title}</h2>
  <p dir="auto" className="mb-4 mt-2 line-clamp-4 flex-1 whitespace-pre-wrap break-words text-sm leading-6 text-mk-muted">{p.description||"ללא תיאור"}</p>
  <div className="-mx-2 flex flex-wrap items-center gap-1 border-t border-mk-border pt-3">
   <Link href={"/projects/"+p.id} className="mk-btn mk-btn-sm text-mk-primary-ink hover:bg-mk-primary/10">פתיחה <ArrowLeft size={14}/></Link>
   <button disabled={busy} onClick={()=>{setEditing(p.id);setTitle(p.title);setDescription(p.description);window.scrollTo({top:0,behavior:"smooth"});}} className="mk-btn mk-btn-ghost mk-btn-sm"><Pencil size={14}/>עריכה</button>
   <button disabled={busy} onClick={()=>void mutate("/api/projects/"+p.id,"PATCH",{status:archived?"active":"archived"})} className="mk-btn mk-btn-ghost mk-btn-sm">{archived?<ArchiveRestore size={14}/>:<Archive size={14}/>}{archived?"שחזור":"ארכוב"}</button>
   <button disabled={busy} onClick={()=>{if(confirm("להסיר את הפרויקט מהרשימה?"))void mutate("/api/projects/"+p.id,"DELETE");}} className="mk-btn mk-btn-danger mk-btn-sm ms-auto"><Trash2 size={14}/>מחיקה</button>
  </div>
 </article>)}</div>}
 </main>
 </>
}
