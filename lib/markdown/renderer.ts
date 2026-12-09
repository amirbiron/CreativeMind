import markdownit, { type MarkdownIt } from "markdown-it";
import anchor from "markdown-it-anchor";
import markdownItFootnote from "markdown-it-footnote";
import markdownItMark from "markdown-it-mark";
import { full as markdownItEmoji } from "markdown-it-emoji";
import markdownItTocDoneRight from "markdown-it-toc-done-right";
import { autoDirPlugin } from "./plugins/auto-dir.ts";
import { blockDirPlugin } from "./plugins/block-dir.ts";
import { containersPlugin } from "./plugins/containers.ts";
import { linkTargetPlugin } from "./plugins/link-target.ts";
import { taskListPlugin } from "./plugins/task-list.ts";
import { slugifyHeadingId } from "./slugify.ts";

/**
 * המופע של markdown-it שכל המסמכים מרונדרים בו — בצד הלקוח, כמו המסלול השלישי במדריך הרינדור (תצוגת ה-MD של
 * CodeBot). ההגדרות כמו ב-md_preview.html של CodeBot (מדריך ה-RTL, סעיף 2):
 *
 * - `html: false` — HTML גולמי מתוך המסמך לא מגיע לדף. ובנוסף, ה-HTML שיוצא עובר DOMPurify בהשמה (sanitize.ts).
 * - `breaks: true` — ירידת שורה במקור היא ירידת שורה בתצוגה, כמו בטלגרם וב-GitHub.
 * - `highlight` מחזיר מחרוזת ריקה: ההדגשה היא שלב נפרד אחרי הרינדור, כדי שהכיוון של בלוק ייקבע לפני שהוא מודגש.
 * - `linkify: true` — ב-markdown-it 15 (linkify-it 6) אין עוד "קישורים עמומים" כברירת מחדל, ולכן שם קובץ כמו
 *   `readme.md` לא הופך לקישור. ב-CodeBot זה דרש תוסף משלו (md-linkify-plugin.js); כאן זו התנהגות הספרייה
 *   (CHANGELOG של markdown-it 15.0.0: "No fuzzy links by default").
 *
 * הסדר של התוספים כמו ב-CodeBot. התוספים מ-npm, בגרסאות שב-package.json; ה-API של כל אחד נקרא מהקוד שלו.
 */

/**
 * שני פרופילים של אותו צינור:
 * - `document` — עורך המסמכים, משטח היצירה, ייצוא והדפסה. בדיוק כמו שהיה.
 * - `chat` — תשובות העוזר בשיחה. אותם תוספים, ועוד שני הבדלים:
 *   1. `blockDirPlugin` — כיוון לכל בלוק לפי האותיות שבו (plugins/block-dir.ts). בעורך הוא לא מותקן עדיין: זו
 *      החלטה נפרדת, כי היא משנה את התצוגה של מסמכים קיימים.
 *   2. בלי עוגנים לכותרות ובלי `[[toc]]`. בשיחה יש הרבה תשובות באותו עמוד (ובעמוד הפרויקט גם העורך), ולכל
 *      כותרת היה נוצר id לפי הטקסט שלה. שתי תשובות עם אותה כותרת היו מקבלות id זהה, והסמל ¶ ותוכן העניינים היו
 *      קופצים לתשובה אחרת. ל-markdown-it-toc-done-right אין דרך לתת קידומת לכל מסמך (אין בו גישה ל-env), ולכן
 *      בפרופיל הזה שניהם לא מותקנים. בהערות שוליים יש קידומת: `env.docId` (ראו renderMarkdown).
 */
export type MarkdownProfile = "document" | "chat";

const instances: Partial<Record<MarkdownProfile, MarkdownIt>> = {};

function build(profile: MarkdownProfile): MarkdownIt {
  // ב-markdown-it 15 הייצוא הראשי הוא מחלקה עטופה, והטיפוס של המופע מיוצא בנפרד בשם MarkdownIt (dist/markdown-it.d.mts)
  const md = new markdownit({
    html: false,
    linkify: true,
    breaks: true,
    typographer: true,
    highlight: () => "",
  });
  // ==טקסט== ← <mark>
  md.use(markdownItMark);
  md.use(linkTargetPlugin);
  md.use(autoDirPlugin);
  md.use(markdownItEmoji);
  md.use(taskListPlugin);
  if (profile === "document") {
    // הסמל ¶ אחרי הטקסט של הכותרת, עם רווח לפניו, ומוסתר מקוראי מסך (`permalink.ariaHidden` הוא linkInsideHeader
    // עם aria-hidden — markdown-it-anchor 10.1.0, dist/markdownItAnchor.mjs). בעמוד עברי "אחרי" הוא משמאל.
    md.use(anchor, {
      slugify: slugifyHeadingId,
      permalink: anchor.permalink.ariaHidden({ symbol: "¶", placement: "after", space: true }),
    });
  }
  md.use(markdownItFootnote);
  md.use(containersPlugin);
  if (profile === "document") {
    // [[toc]] — תוכן עניינים. אותו slugify, ואותו מונה לעוגנים כפולים (uniqueSlugStartIndex: 1, כמו ב-anchor),
    // כדי שהקישורים יפנו לאותם עוגנים בדיוק.
    md.use(markdownItTocDoneRight, { slugify: slugifyHeadingId, uniqueSlugStartIndex: 1, containerClass: "table-of-contents" });
  } else {
    // אחרון, כדי שכלל הליבה שלו ירוץ אחרי כל השאר (כולל footnote_tail)
    md.use(blockDirPlugin);
  }
  return md;
}

/**
 * המופע המשותף של כל פרופיל. נבנה במשתנה מקומי ומתפרסם רק כשהוא מוכן, כך שחריגה בבנייה לא משאירה מופע
 * חצי-בנוי, וקריאה חוזרת תנסה שוב.
 */
export function getMarkdownRenderer(profile: MarkdownProfile = "document"): MarkdownIt {
  const existing = instances[profile];
  if (existing) return existing;
  const md = build(profile);
  // קריאת חימום אחת דרך אותו מסלול שהשימוש האמיתי עובר בו: markdown-it מקמפל את שרשראות הכללים בשימוש הראשון
  md.render("# חימום\n\n- [ ] משימה\n\n`code`", {});
  instances[profile] = md;
  return md;
}

export type RenderOptions = {
  profile?: MarkdownProfile;
  /**
   * מזהה של המסמך בתוך העמוד, כשיש כמה מסמכים מרונדרים באותו עמוד (תשובות בשיחה). markdown-it-footnote מוסיף אותו
   * למזהים של הערות השוליים (`env.docId`, index.mjs: render_footnote_anchor_name), כדי שהקישור [1] בתשובה אחת לא
   * יקפוץ להערה של תשובה אחרת.
   */
  docId?: string;
};

/** מרנדר Markdown ל-HTML. env חדש בכל קריאה, כך שהמונה של עוגנים כפולים מתחיל מאפס בכל מסמך. */
export function renderMarkdown(source: string, options: RenderOptions = {}): string {
  const env: { docId?: string } = {};
  if (options.docId) env.docId = options.docId;
  return getMarkdownRenderer(options.profile).render(source, env);
}
