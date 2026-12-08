import type { MarkdownIt } from "markdown-it";

/**
 * קישור שמוביל לעמוד אחר נפתח בלשונית חדשה, ועוגן בתוך המסמך (`#…` — תוכן עניינים, ¶, הערות שוליים) נשאר באותה
 * לשונית. כמו md-link-target-plugin.js ב-CodeBot. בעורך זה חשוב במיוחד: לחיצה על קישור בתצוגה המקדימה לא עוזבת
 * את העמוד באמצע עריכה.
 *
 * `rel="noopener noreferrer"` על כל `target="_blank"`, להגנה מפני tabnabbing (מדריך הרינדור, "שכבת הסניטציה").
 * הכלל של markdown-it ל-`link_open` הוא `renderToken`, שמרנדר את מאפייני הטוקן, ולכן מספיק לכתוב אותם על הטוקן.
 */
export function linkTargetPlugin(md: MarkdownIt) {
  md.core.ruler.push("link_target", (state) => {
    for (const block of state.tokens) {
      if (block.type !== "inline" || !block.children) continue;
      for (const token of block.children) {
        if (token.type !== "link_open") continue;
        const href = String(token.attrGet("href") ?? "");
        if (!href || href.startsWith("#")) continue;
        token.attrSet("target", "_blank");
        token.attrSet("rel", "noopener noreferrer");
      }
    }
  });
}
