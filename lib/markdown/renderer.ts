import markdownit, { type MarkdownIt } from "markdown-it";
import anchor from "markdown-it-anchor";
import markdownItFootnote from "markdown-it-footnote";
import markdownItMark from "markdown-it-mark";
import { full as markdownItEmoji } from "markdown-it-emoji";
import markdownItTocDoneRight from "markdown-it-toc-done-right";
import { autoDirPlugin } from "./plugins/auto-dir.ts";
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

let instance: MarkdownIt | null = null;

function build(): MarkdownIt {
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
  // הסמל ¶ אחרי הטקסט של הכותרת, עם רווח לפניו, ומוסתר מקוראי מסך (`permalink.ariaHidden` הוא linkInsideHeader
  // עם aria-hidden — markdown-it-anchor 10.1.0, dist/markdownItAnchor.mjs). בעמוד עברי "אחרי" הוא משמאל.
  md.use(anchor, {
    slugify: slugifyHeadingId,
    permalink: anchor.permalink.ariaHidden({ symbol: "¶", placement: "after", space: true }),
  });
  md.use(markdownItFootnote);
  md.use(containersPlugin);
  // [[toc]] — תוכן עניינים. אותו slugify, ואותו מונה לעוגנים כפולים (uniqueSlugStartIndex: 1, כמו ב-anchor),
  // כדי שהקישורים יפנו לאותם עוגנים בדיוק.
  md.use(markdownItTocDoneRight, { slugify: slugifyHeadingId, uniqueSlugStartIndex: 1, containerClass: "table-of-contents" });
  return md;
}

/**
 * המופע המשותף. נבנה במשתנה מקומי ומתפרסם רק כשהוא מוכן, כך שחריגה בבנייה לא משאירה מופע חצי-בנוי, וקריאה
 * חוזרת תנסה שוב.
 */
export function getMarkdownRenderer(): MarkdownIt {
  if (instance) return instance;
  const md = build();
  // קריאת חימום אחת דרך אותו מסלול שהשימוש האמיתי עובר בו: markdown-it מקמפל את שרשראות הכללים בשימוש הראשון
  md.render("# חימום\n\n- [ ] משימה\n\n`code`");
  instance = md;
  return md;
}

/** מרנדר Markdown ל-HTML. env חדש בכל קריאה, כך שהמונה של עוגנים כפולים מתחיל מאפס בכל מסמך. */
export function renderMarkdown(source: string): string {
  return getMarkdownRenderer().render(source, {});
}
