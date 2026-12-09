"use client";

import Link from "next/link";
import { FolderOpen, ListChecks } from "lucide-react";
import { EmptyState, PageIntro, SectionTitle, StudioHeader } from "@/components/ui";
import { RunsList } from "@/components/runs/RunsList";
import { TEMPLATE_FLOW, TEMPLATE_IDS, TEMPLATE_LABELS } from "@/lib/runs/plan";

/**
 * תבניות העבודה (שלב 7) — מחליף את עמוד "סוכני היצירה" הישן (החלטה של אמיר, 9.12.2026: "העמוד הישן מוחלף בסוף; הטבלה workflows
 * נשארת"). כאן אין הפעלה: ריצה מתחילה בשיחה של פרויקט — העוזר מציע תוכנית (propose_plan), ה-Creative Director בונה אותה, ואתם מאשרים
 * (run_workflow). העמוד מסביר את התבניות ומציג את הריצות האחרונות מכל הפרויקטים.
 */
export default function Workflows() {
  return (
    <>
      <StudioHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 md:px-8 md:py-12">
        <PageIntro title="תבניות עבודה" description="תהליכים של כמה שלבים, שה-Creative Director מתכנן לפי הבריף ואתם מאשרים לפני שמשהו רץ." />

        <section aria-labelledby="templates-title" className="mb-8">
          <div className="mb-3"><SectionTitle><span id="templates-title">התבניות</span></SectionTitle></div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {TEMPLATE_IDS.map((id) => (
              <li key={id} className="mk-card p-4">
                <h3 className="mb-2 flex items-center gap-2 text-[15px] font-semibold text-mk-fg"><ListChecks size={16} aria-hidden className="text-mk-primary" />{TEMPLATE_LABELS[id]}</h3>
                <p className="text-sm leading-6 text-mk-fg-body">{TEMPLATE_FLOW[id].join(" ← ")}</p>
                <p className="mt-1 text-xs text-mk-muted-ink">אם הביקורת מבקשת תיקון — סבב תיקון אחד למצגת.</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="start-title" className="mk-panel mb-8 p-4 text-sm leading-6 text-mk-fg-body md:p-5">
          <h2 id="start-title" className="mb-1 text-[15px] font-semibold text-mk-fg">איך מתחילים?</h2>
          <p>פותחים שיחה בפרויקט ומבקשים מהעוזר, למשל: &quot;תכין השקה לבית הקפה&quot; או &quot;תבנה מצגת מהתוכנית העסקית&quot;. העוזר מציע להכין תוכנית; אחרי שהיא מוכנה רואים את השלבים ואת הערכת העלות, ושום דבר לא רץ לפני האישור שלכם.</p>
          <Link href="/projects" className="mk-btn mk-btn-secondary mk-btn-sm mt-3"><FolderOpen size={14} aria-hidden />לפרויקטים</Link>
        </section>

        <section aria-labelledby="runs-title">
          <div className="mb-3"><SectionTitle><span id="runs-title">ריצות אחרונות</span></SectionTitle></div>
          <RunsList empty={<EmptyState icon={<ListChecks size={20} />} title="עדיין אין ריצות" description="ריצה שתתחילו בשיחה של פרויקט תופיע כאן." />} />
        </section>
      </main>
    </>
  );
}
