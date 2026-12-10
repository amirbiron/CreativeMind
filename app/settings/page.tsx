"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {LogIn, LogOut, Save} from "lucide-react";
import {createSupabaseBrowserClient} from "@/lib/supabase/client";
import {Notice, PageIntro, Spinner, StudioHeader, catStyle} from "@/components/ui";
import {CreativeProfileCard} from "@/components/profile/CreativeProfileCard";
type AddressForm="male"|"female"|null;
// צורת הפנייה (שלב 4): העוזר פונה בלשון זכר או נקבה, וכשלא נבחר — בלשון ניטרלית ("אפשר", "כדאי")
const ADDRESS_OPTIONS:{value:AddressForm;label:string}[]=[{value:null,label:"לא נבחר"},{value:"male",label:"זכר"},{value:"female",label:"נקבה"}];
export default function Settings(){const [name,setName]=useState("");const [email,setEmail]=useState("");const [message,setMessage]=useState("");const [busy,setBusy]=useState(false);const [addressForm,setAddressForm]=useState<AddressForm>(null);useEffect(()=>{fetch("/api/account").then(r=>r.json()).then(d=>{setName(d.name||"");setEmail(d.email||"");setAddressForm(d.addressForm==="male"||d.addressForm==="female"?d.addressForm:null);setMessage(d.error||"");}).catch(()=>setMessage("טעינה נכשלה"));},[]);async function save(){setBusy(true);try{const r=await fetch("/api/account",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,addressForm})});const d=await r.json();if(!r.ok)throw Error(d.error);setMessage("נשמר");}catch(e){setMessage(e instanceof Error?e.message:"שגיאה");}finally{setBusy(false);}}return <>
 <StudioHeader/>
 <main className="mx-auto max-w-xl px-4 py-10 md:py-12">
 <PageIntro title="הגדרות החשבון"/>
 <div role="status">{message&&<Notice role="none" className="mb-4">{message}</Notice>}</div>
 {email?<><section className="mk-card space-y-5 p-5 md:p-6">
  <div className="flex items-center gap-3 border-b border-mk-border pb-5">
   <span className="mk-cat-bg mk-cat-fg flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-base" style={catStyle("indigo")}>{(name||email).charAt(0).toUpperCase()}</span>
   <div className="min-w-0"><p className="text-xs text-mk-muted-ink">מחובר/ת בתור</p><p dir="ltr" className="truncate text-start text-sm text-mk-fg-body">{email}</p></div>
  </div>
  <label className="block"><span className="mk-label">שם תצוגה</span><input maxLength={100} value={name} onChange={e=>setName(e.target.value)} className="mk-input"/></label>
  <div><span id="address-label" className="mk-label">איך העוזר יפנה אליך</span><div className="mk-seg" role="group" aria-labelledby="address-label">{ADDRESS_OPTIONS.map(o=><button key={o.label} type="button" aria-pressed={addressForm===o.value} onClick={()=>setAddressForm(o.value)} className="mk-seg-item">{o.label}</button>)}</div><p className="mt-1.5 text-xs text-mk-muted-ink">כשלא נבחר, העוזר כותב בלשון ניטרלית.</p></div>
  <div className="flex flex-wrap items-center justify-between gap-2">
   <button disabled={busy} onClick={save} className="mk-btn mk-btn-primary">{busy?<Spinner/>:<Save size={15}/>}שמירה</button>
   <button className="mk-btn mk-btn-danger" onClick={async()=>{try{const {error}=await createSupabaseBrowserClient().auth.signOut();if(error)throw error;window.location.href="/";}catch{setMessage("התנתקות נכשלה");}}}><LogOut size={15} className="-scale-x-100"/>התנתקות</button>
  </div>
 </section><CreativeProfileCard/></>:<div className="mk-empty px-6 py-10 text-center"><p className="mb-4 text-sm text-mk-muted-ink">כדי לערוך את פרטי החשבון צריך להתחבר.</p><Link href="/login" className="mk-btn mk-btn-primary"><LogIn size={15} className="-scale-x-100"/>כניסה לחשבון</Link></div>}
 </main>
 </>}
