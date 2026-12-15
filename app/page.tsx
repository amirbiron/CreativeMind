"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  ArrowLeft, ArrowUp, BookOpen, BookmarkCheck, CircleUser, FileText, FolderOpen, Image as ImageIcon,
  Lightbulb, Menu, MessageCircle, PenLine, Plus, Presentation,
  Settings2, Sparkles, WandSparkles, X
} from "lucide-react";
import { Bookmark, Logo, Notice, SectionTitle, Spinner, catStyle, type Category } from "@/components/ui";
import { ChatMessage, type ChatMessageData } from "@/components/chat/ChatMessage";
import { PendingReply } from "@/components/chat/PendingReply";
import { ProposalCard } from "@/components/chat/ProposalCard";
import { IdeaCards, startIdeaPrompt } from "@/components/chat/IdeaCards";
import { isIdeaView, type IdeaView } from "@/lib/inspiration/ideas";
import { START_IDEA_KEY, readStartIdea, type StartIdea } from "@/lib/inspiration/draft";
import { isProposalView, type ProposalView } from "@/lib/ai/chat-events";
import { ProfileTag } from "@/components/chat/ProfileTag";
import { isAbort, useStreamingReply } from "@/components/chat/useStreamingReply";
import type { WorkProfile } from "@/lib/ai/work-profiles";

// העוזר בעמוד הבית שומר שיחות במסד, כמו העוזר בפרויקט: /api/conversations (רשימה ושיחה חדשה)
// ו-/api/conversations/[id] (טעינה ושליחה). הזיכרון שהמודל מקבל נקבע בשרת (lib/ai/chat-config.ts).
// התשובה מגיעה בזמן אמת (components/chat/useStreamingReply.ts), עם פרופיל העבודה שנבחר בתגית.
type ConversationItem = { id: string; title: string };

const UNATTACHED_NOTICE = "התשובה נשמרה, אבל ההצעות שהעוזר הכין בה לא נשמרו בשיחה, ולכן הן לא מוצגות. אפשר לבקש מהעוזר שוב.";

// אותה תקרה כמו בשרת (MAX_CHAT_PROMPT_CHARS ב-lib/ai/chat-config.ts)
const MAX_PROMPT_CHARS = 12000;

async function api<T>(url: string, body?: object): Promise<T> {
  const res = await fetch(url, body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "לא הצלחנו להשלים את הבקשה.");
  return data as T;
}

// href: כלים שיש להם עמוד משלהם. כלים בלי href פועלים מתוך תיבת היצירה בעמוד הזה.
// action: "inspire" — האריח לא בוחר מצב לעוזר אלא מבקש שלושה רעיונות (פיצ'ר ההשראה, במקום "מעבדת רעיונות" — החלטה של אמיר, 10.12.2026).
// cat: צבע הקטגוריה של הכלי (הסימנייה ואריח האייקון).
const tools: { id: string; title: string; desc: string; icon: typeof Sparkles; tag: string; cat: Category; href?: string; action?: "inspire" }[] = [
  { id: "documents", title: "סטודיו המסמכים", desc: "מסמכי Markdown עם תצוגה חיה וגרסאות", icon: FileText, tag: "כתיבה", cat: "mauve", href: "/documents" },
  { id: "workflow", title: "תבניות עבודה", desc: "השקה, מצגת ממסמך — שלב אחרי שלב", icon: Sparkles, tag: "AI", cat: "plum", href: "/workflows" },
  { id: "storyboard", title: "סטודיו סיפורים", desc: "דמויות, תסריטים ולוחות סיפור", icon: BookOpen, tag: "יצירה", cat: "clay", href: "/storyboards" },
  { id: "image", title: "יצירת תמונות", desc: "הפכו רעיונות לתמונות מרהיבות", icon: ImageIcon, tag: "חזותי", cat: "sage", href: "/images" },
  { id: "writer", title: "כתיבה חכמה", desc: "סיפורים, מאמרים ותוכן איכותי", icon: PenLine, tag: "כתיבה", cat: "indigo" },
  { id: "inspire", title: "תן לי השראה", desc: "שלושה רעיונות שמתאימים לך — ובוחרים מאיפה להתחיל", icon: Lightbulb, tag: "השראה", cat: "ochre", action: "inspire" },
  { id: "slides", title: "יצירת מצגות", desc: "מבנה ותוכן למצגת מקצועית", icon: Presentation, tag: "עבודה", cat: "olive", href: "/presentations" },
];

export default function HomePage() {
  const [prompt, setPrompt] = useState("");
  const [activeTool, setActiveTool] = useState("כלי יצירה");
  const [notice, setNotice] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  // "send" — שליחה וחיכוי לתשובה; "open" — טעינת שיחה מהרשימה. בזמן ששניהם רצים אי אפשר לעבור שיחה,
  // כדי שתשובה לא תיכנס לשרשור של שיחה אחרת
  const [busy, setBusy] = useState<"" | "send" | "open" | "inspire">("");
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConversation, setActiveConversation] = useState("");
  const [messages, setMessages] = useState<ChatMessageData[]>([]);
  // הצעות הפעולה של השיחה (שלב 6): כל כרטיס מוצג מתחת להודעת העוזר שהציעה אותו (messageId)
  const [proposals, setProposals] = useState<ProposalView[]>([]);
  // הרעיונות של "תן לי השראה": שלושה כרטיסים מתחת להודעת העוזר שהציגה אותם (messageId)
  const [ideas, setIdeas] = useState<IdeaView[]>([]);
  const [profile, setProfile] = useState<WorkProfile | null>(null);
  const { pending, send } = useStreamingReply();

  const [recent,setRecent]=useState<{id:string;title:string;description:string}[]>([]);
  const [account,setAccount]=useState("");
  const [loaded,setLoaded]=useState(false);
  // "בוא נתחיל" ממדף הרעיונות (app/ideas, ‏lib/inspiration/draft.ts): ההודעה הקצרה נכנסת לתיבה, והרעיון מוצמד לשליחה הבאה — תווית מעל
  // התיבה, שאפשר להסיר. השליחה נשארת לחיצה של המשתמש, והרעיון עובר לשרת כמזהה ומשם לעוזר כנתון (lib/inspiration/service.ts)
  const [attachedIdea, setAttachedIdea] = useState<StartIdea | null>(null);
  useEffect(() => {
    try {
      const idea = readStartIdea(sessionStorage.getItem(START_IDEA_KEY));
      sessionStorage.removeItem(START_IDEA_KEY);
      if (idea) {
        setAttachedIdea(idea);
        setPrompt(startIdeaPrompt(idea));
      }
    } catch {
      // בלי sessionStorage אין טיוטה להעביר — העמוד נפתח כרגיל
    }
  }, []);
  useEffect(()=>{fetch("/api/account").then(r=>r.json()).then(d=>setAccount(d.email||"")).catch(()=>{});fetch("/api/projects").then(r=>r.json()).then(d=>{setRecent((d.projects||[]).filter((p:{status:string})=>p.status==="active").slice(0,6));setLoaded(true);}).catch(()=>setLoaded(true));void refreshConversations();},[]);

  // משתמש שלא מחובר מקבל 401 — אז פשוט אין רשימה
  async function refreshConversations() {
    try {
      const d = await api<{ conversations: ConversationItem[] }>("/api/conversations");
      setConversations(d.conversations || []);
    } catch {
      setConversations([]);
    }
  }

  function newConversation() {
    setActiveConversation("");
    setMessages([]);
    setProposals([]);
    setIdeas([]);
    setPrompt("");
    setNotice("");
    setActiveTool("כלי יצירה");
    setMobileNav(false);
  }

  async function openConversation(id: string) {
    setBusy("open");
    setNotice("");
    try {
      const d = await api<{ messages: ChatMessageData[]; proposals?: unknown; ideas?: unknown }>("/api/conversations/" + id);
      setActiveConversation(id);
      setMessages(d.messages || []);
      // רק הצעות בצורה הנכונה (U3) — הדף לא נשען על השרת
      setProposals(Array.isArray(d.proposals) ? d.proposals.filter(isProposalView) : []);
      setIdeas(Array.isArray(d.ideas) ? d.ideas.filter(isIdeaView) : []);
      setMobileNav(false);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "טעינת השיחה נכשלה.");
    } finally {
      setBusy("");
    }
  }

  // תשובה מהשרת על כרטיס (אישור, ביטול) מחליפה את ההצעה ברשימה — מקור אחד לסטטוס
  function updateProposal(next: ProposalView) {
    setProposals((list) => list.map((p) => (p.id === next.id ? next : p)));
  }

  async function startCreation() {
    if (!prompt.trim()) {
      setNotice("כתבו כמה מילים על מה שתרצו ליצור.");
      return;
    }
    await sendText(prompt, activeTool === "כתיבה חכמה" ? "writing" : "chat", attachedIdea?.id ?? null);
  }

  // שיחה נפתחת במסד רק כשנשלחת ההודעה הראשונה בה. אם השליחה נכשלה, השיחה נשארת פעילה — והניסיון הבא נכנס אליה
  async function ensureConversation(): Promise<string> {
    if (activeConversation) return activeConversation;
    const d = await api<{ conversation: ConversationItem }>("/api/conversations", {});
    setActiveConversation(d.conversation.id);
    return d.conversation.id;
  }

  // "תן לי השראה" (או "עוד מהכיוון הזה" על רעיון): שלושה רעיונות בשיחה הנוכחית. הטקסט שבתיבה, אם יש, נשלח כ"הרגע"
  async function inspire(moreLike?: IdeaView) {
    if (busy) return;
    setBusy("inspire");
    setNotice("");
    const moment = moreLike ? "" : prompt;
    try {
      const id = await ensureConversation();
      const d = await api<{ messages: ChatMessageData[]; ideas?: unknown }>("/api/conversations/" + id + "/inspire", { moment, moreLike: moreLike?.id ?? null });
      setMessages((m) => [...m, ...d.messages]);
      setIdeas((list) => [
        ...list.map((i) => (moreLike && i.id === moreLike.id ? { ...i, feedback: "more" as const } : i)),
        ...(Array.isArray(d.ideas) ? d.ideas.filter(isIdeaView) : []),
      ]);
      // הטקסט שבתיבה נכנס ל"הרגע": מנקים רק אם עדיין יש בה בדיוק אותו טקסט, כדי לא למחוק טיוטה חדשה
      if (moment) setPrompt((current) => (current === moment ? "" : current));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "לא הצלחנו להציע רעיונות. נסו שוב.");
    } finally {
      setBusy("");
      void refreshConversations();
    }
  }

  function updateIdea(next: IdeaView) {
    setIdeas((list) => list.map((i) => (i.id === next.id ? next : i)));
  }

  // ideaId — רק ב"בוא נתחיל" (כרטיס, או רעיון שהוצמד מהמדף): הרעיון נשלח כמזהה, והשרת שולח אותו לעוזר כנתון
  async function sendText(text: string, task: "writing" | "chat", ideaId: string | null = null) {
    setBusy("send");
    setNotice("");
    const sent = text;
    try {
      // שיחה נפתחת במסד רק כשנשלחת ההודעה הראשונה בה. אם השליחה נכשלה, השיחה נשארת פעילה — והניסיון הבא נכנס אליה
      const id = await ensureConversation();
      const saved = await send("/api/conversations/" + id, { prompt: sent, task, profile, ...(ideaId ? { ideaId } : {}) }, sent);
      setMessages((m) => [...m, ...saved.messages]);
      setProposals((p) => [...p, ...saved.proposals]);
      // הצעות שנוצרו ולא נשמרו בשיחה (תקלה במסד) — לא מוצגות, כי הן לא יופיעו אחרי טעינה; אומרים את זה במפורש
      if (saved.unattachedProposals > 0) setNotice(UNATTACHED_NOTICE);
      // התיבה פתוחה לכתיבה בזמן ההמתנה: מנקים רק אם עדיין יש בה בדיוק מה שנשלח, כדי לא למחוק טיוטה חדשה
      setPrompt((current) => (current === sent ? "" : current));
      // הרעיון שהוצמד נשלח — התווית יורדת; רק אם זה עדיין אותו רעיון. כשל משאיר אותה, לניסיון הבא
      if (ideaId) setAttachedIdea((current) => (current?.id === ideaId ? null : current));
    } catch (error) {
      // ביטול — יציאה מהדף באמצע; אין למי להציג
      if (!isAbort(error)) setNotice(error instanceof Error ? error.message : "לא הצלחנו להשלים את הבקשה.");
    } finally {
      setBusy("");
      void refreshConversations();
    }
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto flex min-h-screen max-w-[1440px]">
        <aside className={`${mobileNav ? "mk-drawer-in fixed inset-y-0 inset-s-0 z-30 flex shadow-mk-modal" : "hidden"} w-[264px] shrink-0 flex-col overflow-y-auto border-e border-mk-border bg-mk-panel p-4 md:sticky md:top-0 md:flex md:h-screen md:shadow-none`}>
          <div className="mb-8 flex items-center justify-between">
            <Link href="/" aria-current="page" className="rounded-xl"><Logo /></Link>
            <button onClick={() => setMobileNav(false)} className="mk-icon-btn md:hidden" aria-label="סגירת תפריט"><X size={18}/></button>
          </div>

          <button disabled={!!busy} onClick={newConversation} className="mk-btn mk-btn-primary mb-7 w-full">
            <Plus size={17}/> יצירה חדשה
          </button>

          <nav className="space-y-0.5 text-sm">
            <p className="mb-2 px-3 text-xs text-mk-muted-ink">סביבת עבודה</p>
            <NavLink href="/" icon={<WandSparkles size={17}/>} label="סקירה כללית" active/>
            <NavLink href="/projects" icon={<FolderOpen size={17}/>} label="הפרויקטים שלי"/>
            <NavLink href="/images" icon={<ImageIcon size={17}/>} label="גלריית יצירות"/>
            <NavLink href="/projects" icon={<MessageCircle size={17}/>} label="שיחות בפרויקטים"/>
            <NavLink href="/ideas" icon={<BookmarkCheck size={17}/>} label="מדף הרעיונות"/>
            <p className="mb-2 mt-7 px-3 text-xs text-mk-muted-ink">כלי יצירה</p>
            {tools.map((tool) => tool.href
              ? <NavLink key={tool.id} href={tool.href} icon={<tool.icon size={17}/>} label={tool.title}/>
              : tool.action === "inspire"
              ? <button key={tool.id} disabled={!!busy} onClick={() => { setMobileNav(false); void inspire(); }} className={navItemClass(false) + " disabled:opacity-60"}><tool.icon size={17}/>{tool.title}</button>
              : <button key={tool.id} onClick={() => { setActiveTool(tool.title); setNotice(`נבחר כלי: ${tool.title}.`); }} aria-pressed={activeTool === tool.title} className={navItemClass(activeTool === tool.title)}><tool.icon size={17}/>{tool.title}</button>)}
            {account && <>
              <p className="mb-2 mt-7 px-3 text-xs text-mk-muted-ink">שיחות אחרונות</p>
              {conversations.length === 0
                ? <p className="px-3 py-1.5 text-xs text-mk-muted-ink">עדיין אין שיחות. ההודעה הראשונה פותחת שיחה.</p>
                : conversations.map((c) => <button key={c.id} disabled={!!busy} onClick={() => void openConversation(c.id)} aria-current={activeConversation === c.id ? "true" : undefined} className={navItemClass(activeConversation === c.id) + " disabled:opacity-60"}><MessageCircle size={17} className="shrink-0"/><span dir="auto" className="min-w-0 truncate">{c.title}</span></button>)}
            </>}
          </nav>

          <div className="mt-auto space-y-1 border-t border-mk-border pt-4 text-sm">
            <NavLink href="/settings" icon={<Settings2 size={17}/>} label="הגדרות"/>
            <div className="mt-3 flex items-center gap-3 rounded-xl border border-mk-border bg-mk-card p-3 shadow-mk-card">
              <div className="mk-cat-bg mk-cat-fg flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm" style={catStyle("indigo")}>א</div>
              <div className="min-w-0"><p className="text-sm text-mk-fg">החשבון שלי</p><p className="text-xs text-mk-muted-ink">סביבת עבודה אישית</p></div>
            </div>
          </div>
        </aside>

        {mobileNav && <button aria-label="סגירת תפריט" onClick={() => setMobileNav(false)} className="mk-fade-in fixed inset-0 z-20 bg-black/40 backdrop-blur-[2px] md:hidden"/>}

        <section className="min-w-0 flex-1">
          <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-mk-border bg-mk-panel/95 px-4 backdrop-blur-sm md:px-10">
            <div className="flex items-center gap-2">
              <button onClick={() => setMobileNav(true)} className="mk-icon-btn md:hidden" aria-label="פתיחת תפריט"><Menu size={20}/></button>
              <span className="text-sm text-mk-muted-ink">סביבת היצירה שלך</span>
            </div>
            <Link href={account?"/settings":"/login"} className="mk-btn mk-btn-secondary mk-btn-sm"><CircleUser size={16} className="text-mk-muted"/>{account?"החשבון שלי":"כניסה"}</Link>
          </header>

          <div className="mx-auto max-w-[1050px] px-4 py-10 md:px-10 md:py-14">
            <div className="mb-9">
              <p className="mb-3 text-sm text-mk-muted-ink">שלום, ברוכים הבאים לסטודיו שלך</p>
              <h1 className="text-[32px] leading-tight text-mk-fg md:text-[42px]">הופכים רעיון <span className="text-mk-primary">ליצירה</span><span className="text-mk-accent">.</span></h1>
              <p className="mt-3 text-[15px] text-mk-muted-ink">מה תרצו ליצור היום? הדמיון שלכם הוא נקודת ההתחלה.</p>
            </div>

            <div className="mk-field-box p-4 md:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mk-chip mk-chip-ai"><Sparkles size={13} className="mk-twinkle text-mk-ai" aria-hidden/> {activeTool}</span>
                  <ProfileTag value={profile} onChange={setProfile} disabled={!!busy}/>
                </div>
                <span className="text-xs text-mk-muted">העוזר היצירתי שלך</span>
              </div>
              {busy === "open" && <p className="mk-fade-in mb-3 flex items-center gap-2.5 text-sm text-mk-muted-ink"><Spinner/> פותחים את השיחה...</p>}
              {(messages.length > 0 || pending || busy === "inspire") && <div className="mb-4 space-y-3" aria-label="השיחה">
                {messages.map((m) => {
                  const mine = ideas.filter((i) => i.messageId === m.id);
                  return <ChatMessage key={m.id} message={m} contentHidden={mine.length > 0}>
                    {proposals.filter((p) => p.messageId === m.id).map((p) => <ProposalCard key={p.id} proposal={p} onChange={updateProposal}/>)}
                    {mine.length > 0 && <IdeaCards ideas={mine} disabled={!!busy} onStart={(idea) => void sendText(startIdeaPrompt(idea), "chat", idea.id)} onMore={(idea) => void inspire(idea)} onChange={updateIdea}/>}
                  </ChatMessage>;
                })}
                <PendingReply pending={pending}/>
                {busy === "inspire" && <p role="status" className="mk-fade-in flex items-center gap-2.5 text-sm text-mk-muted-ink"><Spinner/> מחפשים רעיונות שיתאימו לך...</p>}
              </div>}
              {attachedIdea && <div className="mk-pop mb-2 flex items-center gap-1">
                <span className="mk-chip min-w-0"><Lightbulb size={13} className="shrink-0 text-mk-muted-ink" aria-hidden/><span dir="auto" className="truncate">רעיון מצורף: {attachedIdea.title}</span></span>
                <button type="button" disabled={!!busy} onClick={() => setAttachedIdea(null)} aria-label={`הסרת הרעיון המצורף „${attachedIdea.title}”`} className="mk-icon-btn h-8 w-8"><X size={14}/></button>
              </div>}
              <textarea aria-label="תיאור הרעיון" value={prompt} maxLength={MAX_PROMPT_CHARS} onChange={(e) => { setPrompt(e.target.value); setNotice(""); }} placeholder={messages.length ? "ממשיכים את השיחה..." : "תארו את הרעיון שלכם... למשל: כתבו ברכה מרגשת ליום הולדת בעיצוב אלגנטי"} className="min-h-[110px] w-full resize-y border-0 bg-transparent text-base leading-7 text-mk-fg outline-none placeholder:text-mk-muted md:text-[15px]"/>
              <div className="flex items-center justify-between gap-3 border-t border-mk-border pt-3">
                <span className="mk-meta">{prompt.length}/{MAX_PROMPT_CHARS}</span>
                <span className="flex flex-wrap items-center gap-2">
                <button disabled={!!busy} onClick={() => void inspire()} className="mk-btn mk-btn-secondary disabled:cursor-wait">{busy === "inspire" ? <Spinner/> : <Lightbulb size={16}/>} תן לי השראה</button>
                <button disabled={!!busy} onClick={startCreation} className="mk-btn mk-btn-primary mk-sheen disabled:cursor-wait">{busy === "send" ? <><Spinner/> יוצרים...</> : <>{messages.length ? "שליחה" : "מתחילים ליצור"} <ArrowUp size={16}/></>}</button>
                </span>
              </div>
              {notice && <Notice className="mt-3">{notice}</Notice>}
            </div>

            <div className="mb-5 mt-12 flex items-end justify-between">
              <SectionTitle hint="בחרו כלי והתחילו ליצור">מה ניצור היום?</SectionTitle>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {tools.map((tool) => {
                const inner = <ToolCardBody tool={tool}/>;
                const className = "mk-card mk-card-interactive group relative flex flex-col p-5 text-start";
                return tool.href
                  ? <Link key={tool.id} href={tool.href} className={className} style={catStyle(tool.cat)}>{inner}</Link>
                  : tool.action === "inspire"
                  ? <button key={tool.id} disabled={!!busy} onClick={() => { document.querySelector("textarea")?.scrollIntoView({ block: "center" }); void inspire(); }} className={className} style={catStyle(tool.cat)}>{inner}</button>
                  : <button key={tool.id} onClick={() => { setActiveTool(tool.title); setNotice(`נבחר כלי: ${tool.title}. כתבו את הבקשה שלכם בתיבת היצירה.`); document.querySelector("textarea")?.focus(); }} className={className} style={catStyle(tool.cat)}>{inner}</button>;
              })}
            </div>

            <div className="mb-5 mt-12 flex items-end justify-between gap-3">
              <SectionTitle hint="כל הרעיונות והיצירות שלכם במקום אחד">הפרויקטים האחרונים</SectionTitle>
              <Link href="/projects" className="mk-btn mk-btn-ghost mk-btn-sm">הצגת הכול <ArrowLeft size={15}/></Link>
            </div>
            {recent.length ? <div className="grid gap-4 sm:grid-cols-2">{recent.map(p=><Link key={p.id} href={"/projects/"+p.id} className="mk-card mk-card-interactive group flex flex-col p-4"><strong dir="auto" className="line-clamp-1 font-normal text-[15px] text-mk-fg-body transition-colors group-hover:text-mk-primary">{p.title}</strong><p dir="auto" className="mt-1.5 line-clamp-2 text-sm leading-6 text-mk-muted">{p.description}</p><span className="mt-3 flex items-center gap-1 text-xs text-mk-muted-ink">פתיחה <ArrowLeft size={13} className="transition-transform group-hover:-translate-x-1"/></span></Link>)}</div> : <div className="mk-empty px-6 py-12 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-mk-card text-mk-primary shadow-mk-card">{loaded ? <BookOpen size={21}/> : <Spinner/>}</div>
              <p className="text-[15px] text-mk-fg">{loaded?"אין פרויקטים פעילים להצגה":"טוען פרויקטים..."}</p>
              <p className="mt-1 text-sm text-mk-muted-ink">היצירה הראשונה שלכם מחכה להתחיל.</p>
              <Link href="/projects" className="mk-btn mk-btn-secondary mt-5"><Plus size={15}/> יצירת פרויקט ראשון</Link>
            </div>}

            <footer className="mt-14 border-t border-mk-border pt-6 text-center text-xs text-mk-muted-ink">CreativeMind AI · יוצרים את מה שעוד לא קיים</footer>
          </div>
        </section>
      </div>
    </main>
  );
}

// פריט ניווט: פעיל = משטח card עם אייקון כחול (כמו טאב פעיל), רגיל = hover חם
function navItemClass(active: boolean) {
  return `flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 text-start transition-colors md:min-h-10 ${active ? "bg-mk-card text-mk-fg shadow-[var(--shadow-mk-card),0_0_0_1px_var(--color-mk-border)] [&>svg]:text-mk-primary" : "text-mk-fg-body hover:bg-mk-hover hover:text-mk-fg [&>svg]:text-mk-muted"}`;
}

function NavLink({ href, icon, label, active = false }: { href: string; icon: React.ReactNode; label: string; active?: boolean }) {
  return <Link href={href} aria-current={active ? "page" : undefined} className={navItemClass(active)}>{icon}{label}</Link>;
}

function ToolCardBody({ tool }: { tool: (typeof tools)[number] }) {
  return (
    <>
      <Bookmark className="absolute -top-px inset-e-5"/>
      <span className="mk-cat-bg mk-cat-fg mb-5 flex h-11 w-11 items-center justify-center rounded-xl"><tool.icon size={20}/></span>
      <h3 className="text-[15.5px] text-mk-fg-body transition-colors group-hover:text-mk-primary">{tool.title}</h3>
      <p className="mt-1.5 text-sm leading-6 text-mk-muted">{tool.desc}</p>
      <span className="mt-4 flex items-center justify-between">
        {tool.tag === "AI" ? <span className="mk-badge-ai">AI</span> : <span className="mk-chip min-h-6 px-2 text-[11.5px] text-mk-muted-ink">{tool.tag}</span>}
        <ArrowLeft size={16} className="text-mk-data transition-all group-hover:-translate-x-1 group-hover:text-mk-primary" aria-hidden/>
      </span>
    </>
  );
}
