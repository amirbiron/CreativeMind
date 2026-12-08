"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Sparkles, ArrowLeft } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const supabase = createSupabaseBrowserClient();
      const result = mode === "login"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/auth/callback` } });

      if (result.error) throw result.error;
      if (mode === "signup" && !result.data.session) {
        setMessage("נשלח אליך מייל לאימות החשבון. יש לאשר את כתובת המייל לפני הכניסה.");
      } else {
        router.push("/");
        router.refresh();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "לא הצלחנו להשלים את הפעולה.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#fafafa] px-5 py-12" dir="rtl">
      <div className="w-full max-w-[420px]">
        <Link href="/" className="mb-10 flex items-center justify-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#171717] text-white"><Sparkles size={20}/></span>
          <span className="text-xl font-semibold tracking-tight">CreativeMind</span>
        </Link>
        <div className="rounded-2xl border border-neutral-200 bg-white p-7 shadow-[0_8px_35px_rgba(0,0,0,0.04)] sm:p-9">
          <h1 className="text-2xl font-semibold">{mode === "login" ? "טוב לראות אותך שוב" : "יוצרים חשבון חדש"}</h1>
          <p className="mt-2 text-sm leading-6 text-neutral-500">{mode === "login" ? "התחברו כדי להמשיך ליצור ולנהל את הפרויקטים שלכם." : "הצטרפו לסטודיו היצירה האישי שלכם."}</p>
          <form onSubmit={submit} className="mt-7 space-y-4">
            <label className="block text-sm font-medium">כתובת דוא״ל
              <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-2 w-full rounded-xl border border-neutral-200 px-4 py-3 text-left text-sm outline-none transition focus:border-neutral-500" dir="ltr" placeholder="name@example.com"/>
            </label>
            <label className="block text-sm font-medium">סיסמה
              <input type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={e => setPassword(e.target.value)} className="mt-2 w-full rounded-xl border border-neutral-200 px-4 py-3 text-left text-sm outline-none transition focus:border-neutral-500" dir="ltr" placeholder="לפחות 8 תווים"/>
            </label>
            {message && <p role="status" className="rounded-lg bg-neutral-50 p-3 text-sm leading-6 text-neutral-600">{message}</p>}
            <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#171717] px-4 py-3 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:opacity-60">
              {busy ? "רק רגע..." : mode === "login" ? "התחברות" : "יצירת חשבון"} <ArrowLeft size={16}/>
            </button>
          </form>
          <div className="mt-6 border-t border-neutral-100 pt-5 text-center text-sm text-neutral-500">
            {mode === "login" ? "עדיין אין לך חשבון?" : "כבר יש לך חשבון?"}{" "}
            <button onClick={() => { setMode(mode === "login" ? "signup" : "login"); setMessage(""); }} className="font-semibold text-neutral-900 underline underline-offset-4">
              {mode === "login" ? "הרשמה" : "כניסה"}
            </button>
          </div>
        </div>
        <p className="mt-6 text-center text-xs text-neutral-400">CreativeMind AI · סביבת היצירה שלך</p>
      </div>
    </main>
  );
}
