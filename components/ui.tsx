import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ArrowRight, Sparkles } from "lucide-react";

/*
 * רכיבי ממשק משותפים לכל העמודים, כדי שהעיצוב יוגדר במקום אחד
 * ולא יועתק מחדש בכל עמוד. הסגנונות עצמם יושבים ב-app/globals.css.
 */

export type Category = "clay" | "indigo" | "sage" | "ochre" | "plum" | "olive" | "mauve" | "slate";

// משתנה --cat שרכיבי הקטגוריה (mk-cat-bg, mk-cat-fg, הסימנייה) קוראים ממנו
export function catStyle(cat: Category): CSSProperties {
  return { "--cat": `var(--color-mk-cat-${cat})` } as CSSProperties;
}

/**
 * סימן המותג: אריח בדיו נייבי עם ניצוץ.
 * compact: במסכים צרים מוצג רק האריח, כדי שההדר לא יגלוש לרוחב.
 */
export function Logo({ size = "md", compact = false }: { size?: "md" | "lg"; compact?: boolean }) {
  const box = size === "lg" ? "h-11 w-11 rounded-xl" : "h-9 w-9 rounded-[10px]";
  return (
    <span className="flex items-center gap-2.5">
      <span className={`${box} flex shrink-0 items-center justify-center bg-mk-fg text-white shadow-mk-card`}>
        <Sparkles size={size === "lg" ? 20 : 17} aria-hidden />
      </span>
      <span className={`${size === "lg" ? "text-xl" : "text-[17px]"} text-mk-fg ${compact ? "hidden sm:inline" : ""}`}>CreativeMind</span>
    </span>
  );
}

/**
 * הדר עליון לעמודי הסטודיו: משטח panel עם קו מתאר תחתון, הלוגו מוביל לעמוד הבית
 * וקישור החזרה בקצה השני. children מאפשר להוסיף קישורים לפי העמוד.
 */
export function StudioHeader({
  backHref = "/",
  backLabel = "חזרה לסטודיו",
  children,
}: {
  backHref?: string;
  backLabel?: string;
  children?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-mk-border bg-mk-panel/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 md:px-8">
        <Link href="/" aria-label="CreativeMind — עמוד הבית" className="shrink-0 rounded-xl">
          <Logo compact />
        </Link>
        <nav className="flex min-w-0 items-center gap-1">
          {children}
          <Link href={backHref} className="mk-btn mk-btn-ghost mk-btn-sm">
            {/* חץ ימינה = "אחורה" בכיוון הקריאה העברי */}
            <ArrowRight size={16} aria-hidden />
            {backLabel}
          </Link>
        </nav>
      </div>
    </header>
  );
}

/** פתיח של עמוד: כותרת בנייבי, מונה אופציונלי ב-mono ותיאור קצר */
export function PageIntro({
  title,
  description,
  count,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  count?: number;
  children?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] leading-tight text-mk-fg md:text-[34px]">
          {title}
          {typeof count === "number" && (
            <span className="ms-2 align-middle font-mono text-base text-mk-muted-ink">({count})</span>
          )}
        </h1>
        {description && <p className="mt-2 text-[15px] text-mk-muted-ink">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/** כותרת מקטע בתוך עמוד */
export function SectionTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <h2 className="text-lg text-mk-fg">{children}</h2>
      {hint && <p className="mt-0.5 text-sm text-mk-muted-ink">{hint}</p>}
    </div>
  );
}

/**
 * סימניית קטגוריה: מלבן מעוגל עם חריץ V בתחתית, בצבע הקטגוריה.
 * הנתיב והמידות (20×26) לקוחים מהמסמך Mark_Design.md.
 */
export function Bookmark({ className = "" }: { className?: string }) {
  return (
    <svg
      width="20"
      height="26"
      viewBox="0 0 20 26"
      aria-hidden
      className={`drop-shadow-[0_1px_1.5px_rgba(60,45,20,0.28)] ${className}`}
    >
      <path d="M2 3a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v23l-8-6-8 6Z" fill="var(--cat)" />
    </svg>
  );
}

/** ספינר קטן לטעינה */
export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`mk-spinner ${className}`} aria-hidden />;
}

/**
 * שורה של "ה-AI עובד עכשיו": הטקסט עם ברק סגול שעובר עליו, ושלוש נקודות קופצות במקום "..." (בהשראת thinking-text של finesse;
 * הסגנון ב-app/globals.css, ‏.mk-thinking). הנקודות קישוט בלבד — קורא מסך מקריא רק את הטקסט
 */
export function ThinkingText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <span className="mk-thinking">{text}</span>
      {[0, 1, 2].map((i) => <span key={i} aria-hidden className="mk-thinking-dot" style={{ animationDelay: `${i * 0.18}s` }} />)}
    </span>
  );
}

/** שורת טעינה: ספינר וטקסט */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <p className="mk-empty flex items-center justify-center gap-3 px-6 py-10 text-sm text-mk-muted-ink">
      <Spinner />
      {children}
    </p>
  );
}

/** מצב ריק: מסגרת מקווקוות, אייקון באריח, כותרת והסבר */
export function EmptyState({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mk-empty px-6 py-12 text-center">
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-mk-card text-mk-primary shadow-mk-card">
        {icon}
      </div>
      <p className="text-[15px] text-mk-fg">{title}</p>
      {description && <p className="mt-1 text-sm text-mk-muted-ink">{description}</p>}
      {children}
    </div>
  );
}

/**
 * הודעה לגולש. tone="error" לשגיאות בלבד (טקסט rose כהה);
 * neutral להודעות שיכולות להיות גם הצלחה וגם שגיאה.
 */
export function Notice({
  children,
  tone = "neutral",
  role = "status",
  className = "",
}: {
  children: ReactNode;
  tone?: "neutral" | "error";
  /** "none": כשההודעה יושבת בתוך אזור role="status" קבוע של העמוד */
  role?: "status" | "alert" | "none";
  className?: string;
}) {
  const toneClass =
    tone === "error"
      ? "border-mk-accent/30 bg-mk-accent/10 text-mk-accent-ink"
      : "border-mk-border bg-mk-panel text-mk-fg-body";
  return (
    <p role={role === "none" ? undefined : role} className={`mk-fade-in rounded-[10px] border px-4 py-3 text-sm leading-6 ${toneClass} ${className}`}>
      {children}
    </p>
  );
}

/**
 * הערות על תוצר של AI (שלב 5): מה שהבדיקות בשרת מצאו — מספר שקופיות שונה ממה שהתבקש, קוד שהשתנה, הנחיה שלא נבנתה.
 * **החלטה של אמיר (9.12.2026):** בדיקה שנכשלת לא מפילה את התוצר; הוא מוצג, וההערות לידו. רכיב אחד לכל הסטודיו
 * ולעורך, כדי שההערות ייראו אותו דבר בכל מקום. ‏div ולא p (כמו ב-Notice), כי בתוכו רשימה. בלי הערות — לא מוצג כלום.
 */
export function AiWarnings({ warnings, title = "שווה לבדוק:", className = "" }: { warnings: readonly string[]; title?: string; className?: string }) {
  if (!warnings.length) return null;
  return (
    <div role="status" className={`mk-fade-in rounded-[10px] border border-mk-border bg-mk-panel px-4 py-3 text-sm leading-6 text-mk-fg-body ${className}`}>
      <p className="font-semibold text-mk-fg">{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 ps-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
    </div>
  );
}

/** ההערות מתשובה של השרת: רק מחרוזות שאינן ריקות. תשובה בלי השדה, או בצורה אחרת — בלי הערות */
export function warningsFrom(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((w): w is string => typeof w === "string" && w.trim().length > 0) : [];
}

/** כותרת של בלוק AI: ניצוץ סגול ומרקר rose מאחורי הטקסט */
export function AiHeading({ children, as: Tag = "p" }: { children: ReactNode; as?: "p" | "h2" | "h3" }) {
  return (
    <Tag className="flex items-center gap-2 text-sm text-mk-fg">
      <Sparkles size={14} className="mk-twinkle text-mk-ai" aria-hidden />
      <span className="mk-marker font-semibold">{children}</span>
    </Tag>
  );
}
