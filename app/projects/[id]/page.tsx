"use client";
import {useEffect,useState} from "react";
import {useParams} from "next/navigation";
import {Lightbulb, MessageCircle, Plus, Send, Sparkles} from "lucide-react";
import {Notice, StudioHeader, Spinner} from "@/components/ui";
import {CreativeWorkspace} from "@/components/documents/CreativeWorkspace";
import {ChatMessage, type ChatMessageData} from "@/components/chat/ChatMessage";
import {PendingReply} from "@/components/chat/PendingReply";
import {ProposalCard} from "@/components/chat/ProposalCard";
import {IdeaCards, startIdeaPrompt} from "@/components/chat/IdeaCards";
import {isIdeaView, type IdeaView} from "@/lib/inspiration/ideas";
import {isProposalView, type ProposalView} from "@/lib/ai/chat-events";
import {ProfileTag} from "@/components/chat/ProfileTag";
import {isAbort, useStreamingReply} from "@/components/chat/useStreamingReply";
import {ProjectBrief} from "@/components/projects/ProjectBrief";
import {RunsList} from "@/components/runs/RunsList";
import type {WorkProfile} from "@/lib/ai/work-profiles";
type Conversation={id:string;title:string};
export default function Workspace(){
 const {id}=useParams<{id:string}>();
 const url="/api/workspace/"+id;
 const [title,setTitle]=useState("");
 const [conversations,setConversations]=useState<Conversation[]>([]);
 const [active,setActive]=useState("");
 const [messages,setMessages]=useState<ChatMessageData[]>([]);
 // הצעות הפעולה של השיחה (שלב 6), מתחת להודעת העוזר שהציעה אותן; briefRevision — עולה כשהצעה לעדכן את הבריף בוצעה
 const [proposals,setProposals]=useState<ProposalView[]>([]);
 const [briefRevision,setBriefRevision]=useState(0);
 // הרעיונות של "תן לי השראה", מתחת להודעת העוזר שהציגה אותם; inspiring — לחיצת השראה בדרך (בשביל ההודעה "מחפשים רעיונות")
 const [ideas,setIdeas]=useState<IdeaView[]>([]);
 const [inspiring,setInspiring]=useState(false);
 // רשימת הריצות של הפרויקט (שלב 7) נטענת שוב כשריצה נוצרה מהשיחה (הצעת run_workflow שבוצעה)
 const [runsRevision,setRunsRevision]=useState(0);
 const [prompt,setPrompt]=useState("");
 const [draft,setDraft]=useState("");
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const [profile,setProfile]=useState<WorkProfile|null>(null);
 const {pending,send:sendTurn}=useStreamingReply();
 async function request(body?:object){
 const res=await fetch(url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
 const data=await res.json();if(!res.ok)throw Error(data.error);return data;
 }
 // ביטול (יציאה מהדף באמצע תשובה) אינו שגיאה שמציגים
 async function run(fn:()=>Promise<void>){setBusy(true);setError("");try{await fn();}catch(e){if(!isAbort(e))setError(e instanceof Error?e.message:"שגיאה");}finally{setBusy(false);}}
 async function refresh(){const d=await request();setTitle(d.project.title);setConversations(d.conversations);}
 useEffect(()=>{void run(refresh);},[id]);
 async function select(cid:string){await run(async()=>{const d=await request({action:"load",conversationId:cid});setActive(cid);setMessages(d.messages);setProposals(Array.isArray(d.proposals)?d.proposals.filter(isProposalView):[]);setIdeas(Array.isArray(d.ideas)?d.ideas.filter(isIdeaView):[]);});}
 async function create(){await run(async()=>{const d=await request({action:"new"});setActive(d.conversation.id);setMessages([]);setProposals([]);setIdeas([]);await refresh();});}
 function updateProposal(next:ProposalView){setProposals(list=>list.map(p=>p.id===next.id?next:p));}
 // הצעת המשך (שלב 7: תוכנית מוכנה ← הצעת run_workflow): מתווספת לפי מזהה — אם כבר ברשימה (נטענה עם השיחה), מתעדכנת ולא מוכפלת
 function addProposal(next:ProposalView){setProposals(list=>list.some(p=>p.id===next.id)?list.map(p=>p.id===next.id?next:p):[...list,next]);}
 function proposalDone(p:ProposalView){if(p.tool==="update_brief")setBriefRevision(n=>n+1);if(p.tool==="run_workflow")setRunsRevision(n=>n+1);}
 // התשובה בזמן אמת (components/chat/useStreamingReply.ts); השיחה מתעדכנת בהודעות שנשמרו, אחרי שהתור הושלם
 async function send(){if(!prompt.trim()||!active)return;await sendText(prompt);}
 // ideaId — רק ב"בוא נתחיל": הרעיון נשלח כמזהה, והשרת שולח אותו לעוזר כנתון (lib/inspiration/service.ts, ‏loadChosenIdea)
 async function sendText(sent:string,ideaId:string|null=null){if(!active)return;await run(async()=>{const saved=await sendTurn(url,{action:"send",conversationId:active,prompt:sent,profile,...(ideaId?{ideaId}:{})},sent);setMessages(m=>[...m,...saved.messages]);setProposals(p=>[...p,...saved.proposals]);if(saved.unattachedProposals>0)setError("התשובה נשמרה, אבל ההצעות שהעוזר הכין בה לא נשמרו בשיחה, ולכן הן לא מוצגות. אפשר לבקש מהעוזר שוב.");setPrompt(p=>p===sent?"":p);await refresh();});}
 // "תן לי השראה" בפרויקט (או "עוד מהכיוון הזה"): בלי שיחה פעילה — נפתחת חדשה. הטקסט שבתיבה, אם יש, נשלח כ"הרגע"
 async function inspire(moreLike?:IdeaView){setInspiring(true);try{await run(async()=>{let cid=active;if(!cid){const d=await request({action:"new"});cid=d.conversation.id as string;setActive(cid);setMessages([]);setProposals([]);setIdeas([]);}const moment=moreLike?"":prompt;const d=await request({action:"inspire",conversationId:cid,moment,moreLike:moreLike?.id??null});setMessages(m=>[...m,...d.messages]);setIdeas(list=>[...list.map(i=>moreLike&&i.id===moreLike.id?{...i,feedback:"more" as const}:i),...(Array.isArray(d.ideas)?d.ideas.filter(isIdeaView):[])]);if(moment)setPrompt(p=>p===moment?"":p);await refresh();});}finally{setInspiring(false);}}
 function updateIdea(next:IdeaView){setIdeas(list=>list.map(i=>i.id===next.id?next:i));}
 return <>
 <StudioHeader backHref="/projects" backLabel="חזרה לפרויקטים"/>
 <main className="mx-auto max-w-7xl px-4 py-8 md:px-8">
 <h1 dir="auto" className="mb-6 text-[26px] leading-tight text-mk-fg md:text-[30px]">{title||"סביבת עבודה"}</h1>
 <ProjectBrief key={id} projectId={id} revision={briefRevision}/>
 {error&&<Notice tone="error" role="alert" className="mb-4">{error}</Notice>}
 <div className="grid gap-4 lg:grid-cols-[230px_minmax(0,1fr)_minmax(0,1fr)]">
 <aside className="mk-panel h-fit p-3">
  <button disabled={busy} onClick={create} className="mk-btn mk-btn-primary mb-3 w-full"><Plus size={16}/>שיחה חדשה</button>
  <p className="mb-1.5 px-2 text-xs text-mk-muted-ink">שיחות</p>
  {conversations.length===0&&<p className="px-2 py-3 text-sm text-mk-muted-ink">עדיין אין שיחות בפרויקט.</p>}
  {conversations.map(c=><button disabled={busy} key={c.id} onClick={()=>select(c.id)} aria-current={active===c.id?"true":undefined} className={"mb-1 flex min-h-11 w-full items-center gap-2.5 break-words rounded-[10px] px-3 py-2 text-start text-sm transition-colors disabled:opacity-60 "+(active===c.id?"bg-mk-card text-mk-fg shadow-[var(--shadow-mk-card),0_0_0_1px_var(--color-mk-border)]":"text-mk-fg-body hover:bg-mk-hover")}><MessageCircle size={15} className={"shrink-0 "+(active===c.id?"text-mk-primary":"text-mk-muted")}/><span dir="auto" className="min-w-0">{c.title}</span></button>)}
  <p className="mb-1.5 mt-4 px-2 text-xs text-mk-muted-ink">ריצות</p>
  <RunsList key={id} projectId={id} revision={runsRevision} empty={<p className="px-2 py-1 text-sm text-mk-muted-ink">עדיין אין ריצות. בקשו מהעוזר להכין תוכנית.</p>}/>
 </aside>

 <section className="mk-card flex min-w-0 flex-col p-4 md:p-5">
  <h2 className="mb-4 flex items-center gap-2 text-[15px] text-mk-fg"><Sparkles size={15} className="text-mk-ai"/>העוזר היצירתי</h2>
  <div className="min-h-64 flex-1 space-y-3">
   {!active&&<p className="mk-empty px-4 py-8 text-center text-sm text-mk-muted-ink">בחרו שיחה או התחילו שיחה חדשה.</p>}
   {messages.map(m=>{const mine=ideas.filter(i=>i.messageId===m.id);return <ChatMessage key={m.id} message={m} contentHidden={mine.length>0}>
    {proposals.filter(p=>p.messageId===m.id).map(p=><ProposalCard key={p.id} proposal={p} onChange={updateProposal} onDone={proposalDone} onAdd={addProposal}/>)}
    {mine.length>0&&<IdeaCards ideas={mine} disabled={busy} onStart={idea=>void sendText(startIdeaPrompt(idea),idea.id)} onMore={idea=>void inspire(idea)} onChange={updateIdea}/>}
    {m.role==="assistant"&&<button onClick={()=>setDraft(d=>d?d+"\n\n"+m.content:m.content)} className="mk-btn mk-btn-ghost mk-btn-sm -ms-2 mt-2"><Plus size={14}/>הוספה למשטח היצירה</button>}
   </ChatMessage>;})}
   <PendingReply pending={pending}/>
   {busy&&active&&!pending&&<p role="status" className="mk-fade-in flex items-center gap-2.5 px-1 text-sm text-mk-muted-ink"><span className="mk-pulse-dot"/>{inspiring?"מחפשים רעיונות שיתאימו לפרויקט...":"רק רגע..."}</p>}
  </div>
  <form onSubmit={e=>{e.preventDefault();void send();}} className="mt-4 border-t border-mk-border pt-4">
   <textarea aria-label="הודעה" disabled={!active||busy} value={prompt} onChange={e=>setPrompt(e.target.value)} maxLength={12000} placeholder="מה ניצור?" className="mk-input min-h-24"/>
   <div className="mt-2 flex items-center justify-between gap-3">
    <div className="flex flex-wrap items-center gap-2"><ProfileTag value={profile} onChange={setProfile} disabled={busy}/><span className="mk-meta">{prompt.length}/12000</span></div>
    <span className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy} onClick={()=>void inspire()} className="mk-btn mk-btn-secondary">{inspiring?<Spinner/>:<Lightbulb size={15}/>}תן לי השראה</button>
    <button disabled={!active||busy||!prompt.trim()} className="mk-btn mk-btn-primary">{busy?<><Spinner/>רק רגע...</>:<>שליחה <Send size={15} className="-scale-x-100"/></>}</button></span>
   </div>
  </form>
 </section>

 <CreativeWorkspace projectId={id} projectTitle={title} draft={draft} onDraftChange={setDraft}/>
 </div></main>
 </>
}
