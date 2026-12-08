"use client";
import {useEffect,useState} from "react";
import {useParams} from "next/navigation";
import Link from "next/link";
type Message={id:string;role:string;content:string};
type Conversation={id:string;title:string};
export default function Workspace(){
 const {id}=useParams<{id:string}>();
 const url="/api/workspace/"+id;
 const [title,setTitle]=useState("");
 const [conversations,setConversations]=useState<Conversation[]>([]);
 const [active,setActive]=useState("");
 const [messages,setMessages]=useState<Message[]>([]);
 const [prompt,setPrompt]=useState("");
 const [draft,setDraft]=useState("");
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const [copied,setCopied]=useState(false);
 async function request(body?:object){
 const res=await fetch(url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
 const data=await res.json();if(!res.ok)throw Error(data.error);return data;
 }
 async function run(fn:()=>Promise<void>){setBusy(true);setError("");try{await fn();}catch(e){setError(e instanceof Error?e.message:"שגיאה");}finally{setBusy(false);}}
 async function refresh(){const d=await request();setTitle(d.project.title);setConversations(d.conversations);}
 useEffect(()=>{void run(refresh);},[id]);
 async function select(cid:string){await run(async()=>{const d=await request({action:"load",conversationId:cid});setActive(cid);setMessages(d.messages);});}
 async function create(){await run(async()=>{const d=await request({action:"new"});setActive(d.conversation.id);setMessages([]);await refresh();});}
 async function send(){if(!prompt.trim()||!active)return;await run(async()=>{const d=await request({action:"send",conversationId:active,prompt});setMessages(m=>[...m,...d.messages]);setPrompt("");await refresh();});}
 function download(){const u=URL.createObjectURL(new Blob([draft],{type:"text/markdown;charset=utf-8"}));const a=document.createElement("a");a.href=u;a.download="creative-draft.md";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 return <main className="mx-auto max-w-7xl p-4 md:p-8">
 <Link href="/projects" className="text-sm text-neutral-500">חזרה לפרויקטים</Link><h1 className="my-5 text-2xl font-semibold">{title||"סביבת עבודה"}</h1>
 {error&&<p role="alert" className="mb-4 rounded-xl border p-3">{error}</p>}
 <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)]">
 <aside className="rounded-2xl border border-neutral-200 bg-white p-4"><button disabled={busy} onClick={create} className="mb-4 w-full rounded-xl bg-neutral-900 p-3 text-white">+ שיחה חדשה</button>{conversations.map(c=><button disabled={busy} key={c.id} onClick={()=>select(c.id)} className={"mb-2 block w-full break-words rounded-lg p-3 text-right text-sm "+(active===c.id?"bg-neutral-100":"")}>{c.title}</button>)}</aside>
 <section className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4"><h2 className="mb-4 font-semibold">העוזר היצירתי</h2><div className="min-h-64 space-y-4">{!active&&<p className="text-sm text-neutral-500">בחרו שיחה או התחילו שיחה חדשה.</p>}{messages.map(m=><article key={m.id} className="rounded-xl bg-neutral-50 p-3"><p className="mb-2 text-xs font-semibold text-neutral-500">{m.role==="user"?"אני":"העוזר"}</p><p className="whitespace-pre-wrap break-words text-sm leading-7">{m.content}</p>{m.role==="assistant"&&<button onClick={()=>{setDraft(d=>d?d+"\n\n"+m.content:m.content);setCopied(false);}} className="mt-3 text-xs underline">הוספה לטיוטה</button>}</article>)}</div><form onSubmit={e=>{e.preventDefault();void send();}}><textarea aria-label="הודעה" disabled={!active||busy} value={prompt} onChange={e=>setPrompt(e.target.value)} maxLength={12000} placeholder="מה ניצור?" className="mt-4 min-h-24 w-full rounded-xl border border-neutral-200 p-3"/><button disabled={!active||busy||!prompt.trim()} className="mt-2 rounded-xl bg-neutral-900 px-5 py-3 text-white disabled:opacity-40">{busy?"רק רגע...":"שליחה"}</button></form></section>
 <section className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4"><h2 className="font-semibold">טיוטת Markdown</h2><p className="my-2 text-xs text-neutral-500">טיוטה זמנית – הורידו אותה לפני יציאה מהמסך.</p><textarea aria-label="טיוטת Markdown" value={draft} onChange={e=>{setDraft(e.target.value);setCopied(false);}} className="min-h-80 w-full rounded-xl border border-neutral-200 p-3 text-sm leading-7" placeholder="התוכן שלכם כאן..."/><div className="mt-3 flex gap-4 text-sm"><button disabled={!draft} onClick={async()=>{try{await navigator.clipboard.writeText(draft);setCopied(true);}catch{setError("ההעתקה נכשלה");}}}>{copied?"הועתק":"העתקה"}</button><button disabled={!draft} onClick={download}>ייצוא Markdown</button></div></section>
 </div></main>
}
