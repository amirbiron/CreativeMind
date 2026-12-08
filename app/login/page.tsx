"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { ArrowLeft } from "lucide-react";
import { Logo, Notice, Spinner } from "@/components/ui";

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
    <main className="flex min-h-screen items-center justify-center px-4 py-12" dir="rtl">
      <div className="w-full max-w-[440px]">
        <Link href="/" className="mx-auto mb-10 flex w-fit rounded-xl">
          <Logo size="lg"/>
        </Link>
        <div className="mk-pop rounded-2xl border border-mk-border bg-mk-card p-6 shadow-mk-hover sm:p-9">
          <h1 className="text-2xl text-mk-fg">{mode === "login" ? "טוב לראות אותך שוב" : "יוצרים חשבון חדש"}</h1>
          <p className="mt-2 text-sm leading-6 text-mk-muted">{mode === "login" ? "התחברו כדי להמשיך ליצור ולנהל את הפרויקטים שלכם." : "הצטרפו לסטודיו היצירה האישי שלכם."}</p>
          <form onSubmit={submit} className="mt-7 space-y-4">
            <label className="block">
              <span className="mk-label">כתובת דוא״ל</span>
              <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className="mk-input text-left" dir="ltr" placeholder="name@example.com"/>
            </label>
            <label className="block">
              <span className="mk-label">סיסמה</span>
              <input type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={e => setPassword(e.target.value)} className="mk-input text-left" dir="ltr" placeholder="לפחות 8 תווים"/>
            </label>
            {message && <Notice>{message}</Notice>}
            <button disabled={busy} className="mk-btn mk-btn-primary mk-btn-lg mk-sheen w-full">
              {busy ? <><Spinner/> רק רגע...</> : <>{mode === "login" ? "התחברות" : "יצירת חשבון"} <ArrowLeft size={17}/></>}
            </button>
          </form>
          <div className="mt-6 border-t border-mk-border pt-5 text-center text-sm text-mk-muted">
            {mode === "login" ? "עדיין אין לך חשבון?" : "כבר יש לך חשבון?"}{" "}
            <button onClick={() => { setMode(mode === "login" ? "signup" : "login"); setMessage(""); }} className="rounded-md px-1 font-semibold text-mk-primary-ink underline decoration-mk-primary/30 underline-offset-4 transition-colors hover:decoration-mk-primary">
              {mode === "login" ? "הרשמה" : "כניסה"}
            </button>
          </div>
        </div>
        <p className="mt-6 text-center text-xs text-mk-muted-ink">CreativeMind AI · סביבת היצירה שלך</p>
      </div>
    </main>
  );
}
