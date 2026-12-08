"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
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
 return <main className="mx-auto max-w-5xl p-5 md:p-12">
 <header className="mb-8 flex flex-wrap items-center justify-between gap-3"><Link href="/" className="text-sm text-neutral-500">← חזרה לסטודיו</Link><Link href="/login" className="text-sm underline">כניסה לחשבון</Link></header>
 <h1 className="text-3xl font-semibold">הפרויקטים שלי</h1><p className="mt-2 text-neutral-500">כל הרעיונות שלך, במקום אחד.</p>
 <form className="my-8 space-y-3 rounded-2xl border border-neutral-200 bg-white p-5" onSubmit={async e=>{e.preventDefault();if(await mutate(editing?"/api/projects/"+editing:"/api/projects",editing?"PATCH":"POST",{title,description})){setTitle("");setDescription("");setEditing(null);}}}>
 <h2 className="font-semibold">{editing?"עריכת פרויקט":"פרויקט חדש"}</h2>
 <input aria-label="שם הפרויקט" required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} placeholder="שם הפרויקט" className="w-full rounded-xl border border-neutral-200 p-3"/>
 <textarea aria-label="תיאור הפרויקט" maxLength={2000} value={description} onChange={e=>setDescription(e.target.value)} placeholder="תיאור קצר" className="w-full rounded-xl border border-neutral-200 p-3"/>
 <button disabled={busy} className="rounded-xl bg-neutral-900 px-5 py-3 text-white disabled:opacity-50">{editing?"שמירת שינויים":"יצירת פרויקט"}</button>
 {editing&&<button type="button" onClick={()=>{setEditing(null);setTitle("");setDescription("");}} className="mx-3">ביטול</button>}
 </form>
 {error&&<p role="alert" className="mb-4 rounded-xl border p-3">{error}</p>}
 <div className="mb-5 flex flex-wrap gap-3"><button onClick={()=>setArchived(false)} className={"rounded-lg px-4 py-2 "+(!archived?"bg-neutral-900 text-white":"bg-neutral-100")}>פעילים</button><button onClick={()=>setArchived(true)} className={"rounded-lg px-4 py-2 "+(archived?"bg-neutral-900 text-white":"bg-neutral-100")}>ארכיון</button><input aria-label="חיפוש" value={query} onChange={e=>setQuery(e.target.value)} placeholder="חיפוש פרויקטים" className="rounded-lg border border-neutral-200 p-2"/></div>
 {loading?<p>טוען פרויקטים...</p>:visible.length===0?<p className="rounded-xl border border-dashed p-8 text-center text-neutral-500">אין פרויקטים להצגה</p>:<div className="grid gap-4 sm:grid-cols-2">{visible.map(p=><article key={p.id} className="rounded-2xl border border-neutral-200 bg-white p-5"><h2 className="break-words font-semibold">{p.title}</h2><p className="my-3 whitespace-pre-wrap break-words text-sm text-neutral-500">{p.description||"ללא תיאור"}</p><div className="flex flex-wrap gap-4 text-sm"><Link href={"/projects/"+p.id} className="font-semibold underline">פתיחה</Link><button disabled={busy} onClick={()=>{setEditing(p.id);setTitle(p.title);setDescription(p.description);window.scrollTo({top:0,behavior:"smooth"});}}>עריכה</button><button disabled={busy} onClick={()=>void mutate("/api/projects/"+p.id,"PATCH",{status:archived?"active":"archived"})}>{archived?"שחזור":"ארכוב"}</button><button disabled={busy} onClick={()=>{if(confirm("להסיר את הפרויקט מהרשימה?"))void mutate("/api/projects/"+p.id,"DELETE");}} className="text-red-700">מחיקה</button></div></article>)}</div>}
 </main>
}
