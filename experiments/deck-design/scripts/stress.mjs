/**
 * מבחני לחץ על טקסט, בלי קריאה למודל (בריף 3.3). על העיצוב v1 של C ושל B מחליפים תוכן ומרנדרים מחדש:
 * כותרות ארוכות ב-40% וב-100%, ‏3 ו-7 שלבים במקום 5, ומספר ארוך יותר. ב-A אין binding — נרשם "דורש קריאה למודל".
 * לכל מקרה: האם data-fit הקטין ועזר, אילו בדיקות נכשלו (חדשות לעומת v1), וצילום.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "../src/pw.mjs";
import { DeckFile } from "../src/content.mjs";
import { defectsFromReport } from "../src/measure.mjs";
import { fileSha, prepareDeck } from "../src/pipeline.mjs";
import { renderPath1 } from "../src/render.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "spike");
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const content = DeckFile.parse(readJson(path.join(ROOT, "content", "deck.json")));
const dir = readJson(path.join(OUT, "direction.json"));
const meta = readJson(path.join(OUT, "assets", "assets.json"));
const assets = Object.fromEntries(Object.entries(meta).map(([k, v]) => {
  const buf = fs.readFileSync(path.join(OUT, v.file));
  return [k, { dataUrl: `data:image/jpeg;base64,${buf.toString("base64")}`, sha256: fileSha(buf) }];
}));

// המשך טבעי לכל כותרת; נחתך בגבול מילה כשהאורך מגיע ליעד
const CONTINUATION = [
  "גם בלי עובד טכני, בלי תקציב גדול ובלי לשנות את הדרך שבה הצוות עובד היום, וגם כשהעסק קטן מאוד ופתוח רק בחלק מימות השבוע",
  "את אותם פרטים שוב ושוב בכל יום, ומי בודק שלא נפלה טעות בדרך בין WhatsApp לגיליון ב-Excel ובחזרה ללקוח",
  "או ידע טכני מוקדם, רק שעה פנויה אחת בשבוע, דף ועט, ונכונות לבדוק את התוצאות לפני שמשחררים את החיבור לעבודה",
  "של העסק, וכולן חוזרות על עצמן כל יום באותה צורה בדיוק, ולכן אפשר להעביר אותן לאוטומציה מלאה כבר החודש",
];
function longer(title, i, factor) {
  const target = Math.ceil(title.length * factor);
  let t = title;
  for (const w of CONTINUATION[i].split(" ")) {
    if (t.length >= target) break;
    t += (t === title ? " " : " ") + w;
  }
  return t;
}

const VARIANTS = {
  "title+40%": { dir: "title-plus-40", slides: [0, 1, 2, 3], apply: (c) => c.slides.forEach((s, i) => (s.title = longer(s.title, i, 1.4))) },
  "title+100%": { dir: "title-plus-100", slides: [0, 1, 2, 3], apply: (c) => c.slides.forEach((s, i) => (s.title = longer(s.title, i, 2.0))) },
  "steps=3": { dir: "steps-3", slides: [2], apply: (c) => { const b = c.slides[2].blocks[0]; b.steps = [b.steps[0], b.steps[1], b.steps[4]]; } },
  "steps=7": {
    dir: "steps-7", slides: [2],
    apply: (c) => {
      const b = c.slides[2].blocks[0];
      b.steps.splice(4, 0, { id: "i_stress1", label: "מתעדים", detail: "כותבים בעמוד אחד מה החיבור עושה ומי אחראי עליו" }, { id: "i_stress2", label: "מרחיבים", detail: "מוסיפים משימה שנייה רק אחרי שהראשונה עבדה חודש" });
    },
  },
  "₪1,250,000": { dir: "long-number", slides: [0], apply: (c) => { c.slides[0].blocks[0].value = "₪1,250,000"; } },
};

const browser = await chromium.launch();
const summary = {};
try {
  for (const arm of ["C", "B", "A"]) {
    const designFile = path.join(OUT, arm, "design.v1.json");
    if (!fs.existsSync(designFile)) { console.log(`skip ${arm}: no v1`); continue; }
    if (arm === "A") { summary.A = { note: "A: הטקסט כתוב בתוך הקוד, אין binding — כל שינוי תוכן דורש קריאה למודל" }; continue; }
    const design = readJson(designFile);
    const base = readJson(path.join(OUT, arm, "v1", "report.json"));
    summary[arm] = {};
    for (const [name, v] of Object.entries(VARIANTS)) {
      const c = structuredClone(content);
      v.apply(c);
      DeckFile.parse(c);
      const prep = prepareDeck({ arm, design, content: c, direction: dir, assets });
      // שם תיקייה בטוח לכתובת URL (בלי % ו-+, שנשברים בהגשה מ-artifact)
      const sdir = path.join(OUT, arm, "stress", v.dir);
      fs.mkdirSync(sdir, { recursive: true });
      const r = await renderPath1(browser, prep.deck, { screenshots: { dir: sdir, prefix: "slide-" } });
      const rows = v.slides.map((i) => {
        const sr = r.report.slides[i];
        const measured = defectsFromReport(sr);
        const pipeline = prep.findings[c.slides[i].id] ?? [];
        const baseSlide = base.slides[i];
        const key = (d) => `${d.check}:${d.el ?? d.msg ?? ""}`;
        const before = new Set([...baseSlide.measured, ...baseSlide.pipeline].map(key));
        const all = [...measured, ...pipeline];
        const shrunk = sr.texts.filter((t) => t.fit && t.fit.steps > 0).map((t) => ({ el: t.id, from: t.fit.initial, to: t.fit.final, min: t.fit.min, atMin: t.fit.atMin }));
        const shrunkIds = new Set(shrunk.map((s) => s.el));
        const failingShrunk = measured.filter((d) => shrunkIds.has(d.el));
        return {
          slide: i + 1, png: path.relative(OUT, path.join(sdir, `slide-${i + 1}.png`)), shrunk,
          fitSaved: shrunk.length > 0 && failingShrunk.length === 0,
          newDefects: all.filter((d) => !before.has(key(d))).map((d) => ({ check: d.check, el: d.el ?? d.msg, detail: d.detail })),
          defects: all.length,
        };
      });
      for (let i = 0; i < c.slides.length; i++) if (!v.slides.includes(i)) fs.rmSync(path.join(sdir, `slide-${i + 1}.png`), { force: true });
      summary[arm][name] = rows;
      console.log(arm, name, JSON.stringify(rows.map((x) => ({ s: x.slide, shrunk: x.shrunk.length, fitSaved: x.fitSaved, newDefects: x.newDefects.length }))));
    }
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "stress.json"), JSON.stringify(summary, null, 2) + "\n");
