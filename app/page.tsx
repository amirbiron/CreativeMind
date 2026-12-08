"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { OpenAiProvider } from "@/lib/ai";
import {
  ArrowUp, BookOpen, FolderOpen, Image as ImageIcon,
  Lightbulb, Menu, MessageCircle, PenLine, Plus, Presentation,
  Settings2, Sparkles, WandSparkles, X
} from "lucide-react";

const tools = [
  { id: "workflow", title: "סוכני יצירה", desc: "תהליכי עבודה רב שלביים", icon: Sparkles, tag: "AI" },
  { id: "storyboard", title: "סטודיו סיפורים", desc: "דמויות, תסריטים ולוחות סיפור", icon: BookOpen, tag: "יצירה" },
  { id: "image", title: "יצירת תמונות", desc: "הפכו רעיונות לתמונות מרהיבות", icon: ImageIcon, tag: "חזותי" },
  { id: "writer", title: "כתיבה חכמה", desc: "סיפורים, מאמרים ותוכן איכותי", icon: PenLine, tag: "כתיבה" },
  { id: "ideas", title: "מעבדת רעיונות", desc: "סיעור מוחות ופיתוח כיוונים חדשים", icon: Lightbulb, tag: "חשיבה" },
  { id: "slides", title: "יצירת מצגות", desc: "מבנה ותוכן למצגת מקצועית", icon: Presentation, tag: "עבודה" },
];

export default function HomePage() {
  const [prompt, setPrompt] = useState("");
  const [activeTool, setActiveTool] = useState("כלי יצירה");
  const [notice, setNotice] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [loading, setLoading] = useState(false);
  const [aiResult, setAiResult] = useState("");

  const [recent,setRecent]=useState<{id:string;title:string;description:string}[]>([]);
  const [account,setAccount]=useState("");
  const [loaded,setLoaded]=useState(false);
  useEffect(()=>{fetch("/api/account").then(r=>r.json()).then(d=>setAccount(d.email||"")).catch(()=>{});fetch("/api/projects").then(r=>r.json()).then(d=>{setRecent((d.projects||[]).filter((p:{status:string})=>p.status==="active").slice(0,6));setLoaded(true);}).catch(()=>setLoaded(true));},[]);
  async function startCreation() {
    if (!prompt.trim()) {
      setNotice("כתבו כמה מילים על מה שתרצו ליצור.");
      return;
    }
    setLoading(true);
    setNotice("");
    setAiResult("");
    try {
      const provider = new OpenAiProvider();
      const result = await provider.generate({ task: activeTool === "כתיבה חכמה" ? "writing" : activeTool === "מעבדת רעיונות" ? "ideas" : "chat", prompt });
      setAiResult(result.content);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "לא הצלחנו להשלים את הבקשה.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#fafafa]">
      <div className="mx-auto flex min-h-screen max-w-[1440px]">
        <aside className={`${mobileNav ? "fixed inset-y-0 right-0 z-30 flex shadow-2xl" : "hidden"} w-[258px] shrink-0 flex-col border-l border-[#ededed] bg-white p-5 md:sticky md:top-0 md:flex md:h-screen`}>
          <div className="mb-10 flex items-center justify-between">
            <a href="#" className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#171717] text-white"><Sparkles size={19}/></span>
              <span className="text-[17px] font-semibold tracking-tight">CreativeMind</span>
            </a>
            <button onClick={() => setMobileNav(false)} className="rounded-lg p-2 text-neutral-500 md:hidden" aria-label="סגירת תפריט"><X size={18}/></button>
          </div>

          <button onClick={() => { setPrompt(""); setNotice(""); setActiveTool("כלי יצירה"); }} className="mb-8 flex items-center justify-center gap-2 rounded-xl bg-[#171717] px-4 py-3 text-sm font-medium text-white transition hover:bg-neutral-700">
            <Plus size={17}/> יצירה חדשה
          </button>

          <nav className="space-y-1 text-sm">
            <p className="mb-3 px-3 text-[11px] font-semibold tracking-wider text-neutral-400">סביבת עבודה</p>
            <NavItem icon={<WandSparkles size={17}/>} label="סקירה כללית" active/>
            <Link href="/projects" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-neutral-600"><FolderOpen size={17}/>הפרויקטים שלי</Link>
            <Link href="/images" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-neutral-600"><ImageIcon size={17}/>גלריית יצירות</Link>
            <Link href="/projects" className="flex gap-3 p-3"><MessageCircle size={17}/>שיחות בפרויקטים</Link>
            <p className="mb-3 mt-9 px-3 text-[11px] font-semibold tracking-wider text-neutral-400">כלי יצירה</p>
            {tools.map((tool) => <button key={tool.id} onClick={() => { if(tool.id==="image"){window.location.href="/images";return;} if(tool.id==="workflow"){window.location.href="/workflows";return;} if(tool.id==="storyboard"){window.location.href="/storyboards";return;} if(tool.id==="slides"){window.location.href="/presentations";return;} setActiveTool(tool.title); setNotice(`נבחר כלי: ${tool.title}.`); }} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-right transition ${activeTool === tool.title ? "bg-neutral-100 text-neutral-900" : "text-neutral-600 hover:bg-neutral-50"}`}><tool.icon size={17}/>{tool.title}</button>)}
          </nav>

          <div className="mt-auto space-y-1 border-t border-neutral-100 pt-4 text-sm">
            <Link href="/settings" className="flex gap-3 p-3"><Settings2 size={17}/>הגדרות</Link>
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-neutral-50 p-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-neutral-200 text-sm font-semibold">א</div>
              <div className="min-w-0"><p className="text-sm font-medium">החשבון שלי</p><p className="text-xs text-neutral-500">סביבת עבודה אישית</p></div>
            </div>
          </div>
        </aside>

        {mobileNav && <button aria-label="סגירת תפריט" onClick={() => setMobileNav(false)} className="fixed inset-0 z-20 bg-black/20 md:hidden"/>}

        <section className="min-w-0 flex-1">
          <header className="flex h-[76px] items-center justify-between border-b border-[#ededed] bg-white/80 px-5 backdrop-blur md:px-10">
            <div className="flex items-center gap-3">
              <button onClick={() => setMobileNav(true)} className="rounded-lg p-2 text-neutral-600 md:hidden" aria-label="פתיחת תפריט"><Menu size={20}/></button>
              <span className="text-sm text-neutral-500">סביבת היצירה שלך</span>
            </div>
            <div className="flex items-center gap-4">
              
              
              <Link href={account?"/settings":"/login"} className="text-sm underline">{account?"החשבון שלי":"כניסה"}</Link>
            </div>
          </header>

          <div className="mx-auto max-w-[1050px] px-5 py-10 md:px-10 md:py-14">
            <div className="mb-9">
              <p className="mb-3 text-sm font-medium text-neutral-500">שלום, ברוכים הבאים לסטודיו שלך</p>
              <h1 className="text-3xl font-semibold tracking-tight text-neutral-900 md:text-[40px]">הופכים רעיון ליצירה<span className="text-neutral-400">.</span></h1>
              <p className="mt-3 text-[15px] text-neutral-500">מה תרצו ליצור היום? הדמיון שלכם הוא נקודת ההתחלה.</p>
            </div>

            <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-[0_4px_24px_rgba(0,0,0,0.025)] md:p-5">
              <div className="mb-3 flex items-center justify-between">
                <span className="flex items-center gap-2 text-xs font-medium text-neutral-500"><Sparkles size={14}/> {activeTool}</span>
                <span className="text-xs text-neutral-400">העוזר היצירתי שלך</span>
              </div>
              <textarea value={prompt} onChange={(e) => { setPrompt(e.target.value); setNotice(""); }} placeholder="תארו את הרעיון שלכם... למשל: כתבו ברכה מרגשת ליום הולדת בעיצוב אלגנטי" className="min-h-[105px] w-full resize-y border-0 bg-transparent text-[15px] leading-7 text-neutral-800 outline-none placeholder:text-neutral-400"/>
              <div className="flex items-center justify-between border-t border-neutral-100 pt-3">
                
                <button disabled={loading} onClick={startCreation} className="flex items-center gap-2 rounded-xl bg-[#171717] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:cursor-wait disabled:opacity-60">{loading ? "יוצרים..." : "מתחילים ליצור"} <ArrowUp size={16}/></button>
              </div>
              {notice && <p role="status" className="mt-3 rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-600">{notice}</p>}
              {aiResult && <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4"><p className="mb-2 text-xs font-semibold text-neutral-500">תשובת CreativeMind AI</p><p className="whitespace-pre-wrap text-sm leading-7 text-neutral-800">{aiResult}</p></div>}
            </div>

            <div className="mb-5 mt-12 flex items-end justify-between">
              <div><h2 className="text-lg font-semibold text-neutral-900">מה ניצור היום?</h2><p className="mt-1 text-sm text-neutral-500">בחרו כלי והתחילו ליצור</p></div>
              
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {tools.map((tool) => (
                <button key={tool.id} onClick={() => { if(tool.id==="image"){window.location.href="/images";return;} if(tool.id==="workflow"){window.location.href="/workflows";return;} if(tool.id==="storyboard"){window.location.href="/storyboards";return;} if(tool.id==="slides"){window.location.href="/presentations";return;} setActiveTool(tool.title); setNotice(`נבחר כלי: ${tool.title}. כתבו את הבקשה שלכם בתיבת היצירה.`); document.querySelector("textarea")?.focus(); }} className="group rounded-2xl border border-neutral-200 bg-white p-5 text-right transition hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-[0_8px_30px_rgba(0,0,0,0.045)]">
                  <div className="mb-5 flex items-center justify-between">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-neutral-100 text-neutral-700 transition group-hover:bg-neutral-900 group-hover:text-white"><tool.icon size={20}/></span>
                    <span className="rounded-full bg-neutral-50 px-2.5 py-1 text-[11px] text-neutral-500">{tool.tag}</span>
                  </div>
                  <h3 className="text-[15px] font-semibold text-neutral-900">{tool.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-neutral-500">{tool.desc}</p>
                </button>
              ))}
            </div>

            <div className="mb-5 mt-12 flex items-center justify-between">
              <div><h2 className="text-lg font-semibold text-neutral-900">הפרויקטים האחרונים</h2><p className="mt-1 text-sm text-neutral-500">כל הרעיונות והיצירות שלכם במקום אחד</p></div>
              <Link href="/projects" className="text-sm text-neutral-500">הצגת הכול</Link>
            </div>
            {recent.length ? <div className="grid gap-3 sm:grid-cols-2">{recent.map(p=><Link key={p.id} href={"/projects/"+p.id} className="rounded-xl border bg-white p-4"><strong>{p.title}</strong><p className="mt-2 text-sm text-neutral-500">{p.description}</p></Link>)}</div> : <div className="rounded-2xl border border-dashed border-neutral-300 bg-white px-6 py-12 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-500"><BookOpen size={21}/></div>
              <p className="text-sm font-medium text-neutral-800">{loaded?"אין פרויקטים פעילים להצגה":"טוען פרויקטים..."}</p>
              <p className="mt-1 text-sm text-neutral-500">היצירה הראשונה שלכם מחכה להתחיל.</p>
              <button onClick={() => {window.location.href="/projects";}} className="mt-5 inline-flex items-center gap-2 rounded-lg border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"><Plus size={15}/> יצירת פרויקט ראשון</button>
            </div>}

            <footer className="mt-14 border-t border-neutral-200 pt-6 text-center text-xs text-neutral-400">CreativeMind AI · יוצרים את מה שעוד לא קיים</footer>
          </div>
        </section>
      </div>
    </main>
  );
}

function NavItem({ icon, label, active = false }: { icon: React.ReactNode; label: string; active?: boolean }) {
  return <button className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-right transition ${active ? "bg-neutral-100 font-medium text-neutral-900" : "text-neutral-600 hover:bg-neutral-50"}`}>{icon}{label}</button>;
}
