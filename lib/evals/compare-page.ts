import type { Pair } from "./compare.ts";

/**
 * הדף של ההשוואה הזוגית העיוורת — מסמך HTML אחד, שמתפרסם כ-artifact פרטי של אמיר (claude.ai) ונפתח מהטאבלט. זוג אחד
 * בכל פעם: הבקשה, שתי תשובות בלי שום סימן לגרסה, ושלוש בחירות — א' / שקול / ב' — ונימוק אופציונלי. ההצבעות נשמרות
 * ביכולת db של הדף (מסמך לכל זוג, votes/<pairId>), ו-Claude קורא אותן משם (db_list) ומצרף למפתח שלא נכנס לדף.
 *
 * אבטחה: כל ערך מהנתונים נכנס עם textContent. ה-HTML של התשובות — שנבנה ברינדור של האתר, בלי HTML גולמי — עובר
 * DOMPurify.sanitize בשורת ההשמה (K4), מגרסה מקומית של DOMPurify שמוטמעת בדף (CSP של הדף מתיר סקריפט inline).
 * הנתונים יושבים בתוך <script type="application/json">, וכל "<" בהם נכתב <, כדי שתוכן לא יסגור את התגית.
 */

export type PageRound = { id: string; label: string; pairs: Pair[] };

/** JSON שבטוח לשים בתוך <script>: כל "<" (ולכן כל "</script") נכתב < */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

export function renderComparePage(input: { title: string; rounds: PageRound[]; domPurify: string }): string {
  // ההערה האחרונה ב-dist מפנה לקובץ map שלא מתפרסם עם הדף
  const purify = input.domPurify.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, "\n");
  return `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeText(input.title)}</title>
<meta name="claude:search" content="דף להשוואה עיוורת של תשובות בין שתי גרסאות של הוראות למודל שפה, בעברית. בכל זוג מוצגות אותה בקשה ושתי תשובות בלי סימן לגרסה, ובוחרים את התשובה המועדפת או שקול. דומה לטעימה עיוורת או למבחן A/B.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Assistant:wght@400;600&family=Heebo:wght@700;800&display=swap">
<style>
/*
VOICE: שקט ומדויק — כלי עבודה של שופט, לא תצוגה.
IDEA: דף טעימה עיוורת: שתי כוסות בלי תווית, שאלה אחת, וסימון.
PICTURE: שתי התשובות עצמן, גדולות וזו לצד זו, והבקשה מעליהן.
COLOUR and TYPE: ירוק עמוק לפס העליון, לבן לגוף, ליים בהיר לבחירה, קורל לשגיאה. Heebo לכותרות, Assistant לטקסט.
LAYOUT: פס עליון עם התקדמות וסבבים; בקשה; שתי עמודות מ-900px; פס בחירה דביק בתחתית.
*/
:root{color-scheme:light dark;--bg:light-dark(#ffffff,#0f1714);--ink:light-dark(#14201c,#e8efe9);--muted:light-dark(#4d5f58,#a9bab3);--line:light-dark(#d9e3de,#2a3833);--panel:light-dark(#f4f8f6,#16211d);--band:#00463c;--band-ink:#ffffff;--pick:light-dark(#e6f5c8,#2f4a1f);--pick-ink:light-dark(#1f3a0f,#e6f5c8);--warn:#ff6f59}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Assistant,"Segoe UI",Arial,sans-serif;overflow-x:clip}
h1,h2{font-family:Heebo,Assistant,sans-serif;line-height:1.1;margin:0}
button{font:inherit}
.band{background:var(--band);color:var(--band-ink);padding:clamp(20px,3vw,36px) max(5vw,16px) 0}
.band h1{font-size:clamp(26px,3.4vw,40px);font-weight:800;text-wrap:balance}
.band p{margin:.5em 0 0;max-width:70ch;opacity:.92}
.meter{height:8px;background:rgba(255,255,255,.18);border-radius:99px;margin:18px 0 0;overflow:hidden}
.meter i{display:block;height:100%;width:0;background:#e6f5c8;transition:width .3s}
.tabs{display:flex;flex-wrap:wrap;gap:6px;margin-top:16px}
.tab{min-height:44px;padding:8px 16px;border:0;border-radius:10px 10px 0 0;background:rgba(255,255,255,.12);color:#fff;cursor:pointer}
.tab[aria-pressed=true]{background:var(--bg);color:var(--ink);font-weight:600}
main{max-width:1240px;margin:0 auto;padding:20px max(5vw,16px) 120px}
.top{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}
.counter{font-weight:600}
.caseid{color:var(--muted);font-size:14px;direction:ltr}
.status{font-size:14px;color:var(--muted)}.status[data-kind=ok]{color:light-dark(#1b6b3a,#8fdca8)}.status[data-kind=warn],.status[data-kind=err]{color:var(--warn)}
.request{margin:14px 0 18px;padding:14px 18px;background:var(--panel);border:1px solid var(--line);border-radius:14px}
.request dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 14px;margin:0}
.request dt{color:var(--muted);font-weight:600}.request dd{margin:0;white-space:pre-wrap}
.history{margin-top:10px;border-top:1px dashed var(--line);padding-top:10px;font-size:15px}
.history p{margin:4px 0;white-space:pre-wrap}.history b{color:var(--muted)}
.answers{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
@media(min-width:900px){.answers{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.answer .body{max-height:62vh;overflow:auto}}
.answer{border:2px solid var(--line);border-radius:14px;background:var(--bg);transition:border-color .2s,box-shadow .2s}
.answer[data-picked=true]{border-color:#7fb24a;box-shadow:0 0 0 4px var(--pick)}
.answer h2{font-size:20px;padding:12px 16px;border-bottom:1px solid var(--line)}
.answer .body{padding:6px 16px 14px;overflow-wrap:anywhere}
.answer .body h1,.answer .body h2,.answer .body h3{font-size:18px;margin:16px 0 6px;padding:0;border:0}
.answer .body ul,.answer .body ol{padding-inline-start:1.4em}
.answer .body blockquote{margin:8px 0;padding:6px 12px;border-inline-start:3px solid var(--line);color:var(--muted)}
.answer .body pre{direction:ltr;text-align:left;background:var(--panel);padding:10px;border-radius:8px;overflow-x:auto;font-size:14px}
.answer .body code{font-size:.92em}
.answer .body table{border-collapse:collapse;display:block;overflow-x:auto}.answer .body th,.answer .body td{border:1px solid var(--line);padding:4px 8px}
.bar{position:sticky;bottom:0;z-index:2;background:var(--bg);border-top:1px solid var(--line);padding:12px max(5vw,16px) calc(12px + env(safe-area-inset-bottom,0px))}
.bar-in{max-width:1240px;margin:0 auto;display:grid;gap:10px}
.q{font-weight:600}
.choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.choice{min-height:52px;border:2px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);cursor:pointer;font-weight:600}
.choice[aria-pressed=true]{background:var(--pick);color:var(--pick-ink);border-color:#7fb24a}
.choice:focus-visible,.tab:focus-visible,.nav button:focus-visible,textarea:focus-visible{outline:3px solid #7fb24a;outline-offset:2px}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
textarea{flex:1 1 280px;min-height:44px;max-height:120px;font:16px/1.4 inherit;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);resize:vertical}
.nav{display:flex;gap:8px}.nav button{min-height:44px;padding:0 14px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);cursor:pointer}
.nav button:disabled{opacity:.4;cursor:default}
.done{padding:40px 0;text-align:center;color:var(--muted)}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
</head>
<body>
<header class="band">
  <h1 id="title">${escapeText(input.title)}</h1>
  <p>בכל זוג: אותה בקשה, ושתי תשובות משתי גרסאות של ההוראות. לא כתוב איזו תשובה מאיזו גרסה, והסדר אקראי בכל זוג. בחרו את התשובה שהייתם מעדיפים לקבל — או "שקול". נימוק הוא רשות, ונשמר יחד עם הבחירה.</p>
  <div class="meter" aria-hidden="true"><i id="meter"></i></div>
  <nav class="tabs" id="tabs" aria-label="סבבים"></nav>
</header>
<main>
  <div class="top">
    <span class="counter" id="counter"></span>
    <span class="caseid" id="caseid"></span>
    <span class="status" id="status" role="status">מתחבר לאחסון של הדף…</span>
  </div>
  <section class="request" aria-label="הבקשה"><dl id="fields"></dl><div class="history" id="history" hidden></div></section>
  <div class="answers">
    <article class="answer" id="ans-first"><h2>תשובה א'</h2><div class="body" id="body-first"></div></article>
    <article class="answer" id="ans-second"><h2>תשובה ב'</h2><div class="body" id="body-second"></div></article>
  </div>
  <p class="done" id="done" hidden></p>
</main>
<div class="bar">
  <div class="bar-in">
    <div class="q">איזו תשובה הייתם מעדיפים לקבל?</div>
    <div class="choices">
      <button type="button" class="choice" data-choice="first">תשובה א'</button>
      <button type="button" class="choice" data-choice="tie">שקול</button>
      <button type="button" class="choice" data-choice="second">תשובה ב'</button>
    </div>
    <div class="row">
      <textarea id="reason" rows="1" placeholder="נימוק (רשות) — לפני שבוחרים"></textarea>
      <div class="nav">
        <button type="button" id="prev">הקודם</button>
        <button type="button" id="next">הבא</button>
        <button type="button" id="next-open">הבא שלא סומן</button>
      </div>
    </div>
  </div>
</div>
<script type="application/json" id="cmp-data">${scriptJson({ rounds: input.rounds })}</script>
<script>${purify}</script>
<script>
{
  const DATA = JSON.parse(document.getElementById("cmp-data").textContent);
  const $ = (id) => document.getElementById(id);
  const votes = {};
  const writing = new Map();
  let db = null;
  let roundIdx = 0;
  let pairIdx = 0;
  // הזוג שמוצג עכשיו: התוכן שלו (בקשה, תשובות, נימוק) מצויר רק כשעוברים לזוג אחר — עדכון מהאחסון לא מאפס נימוק
  // שמוקלד או גלילה בתוך תשובה
  let shownPairId = null;

  const round = () => DATA.rounds[roundIdx];
  const pair = () => round().pairs[pairIdx];
  const allPairs = () => DATA.rounds.reduce((n, r) => n + r.pairs.length, 0);
  const voted = (r) => r.pairs.filter((p) => votes[p.pairId]).length;

  function setStatus(text, kind) {
    const s = $("status");
    s.textContent = text;
    s.dataset.kind = kind || "";
  }

  function renderTabs() {
    const nav = $("tabs");
    nav.textContent = "";
    DATA.rounds.forEach((r, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tab";
      b.setAttribute("aria-pressed", String(i === roundIdx));
      b.textContent = r.label + " · " + voted(r) + "/" + r.pairs.length;
      b.addEventListener("click", () => { location.hash = r.id; });
      nav.appendChild(b);
    });
    const total = allPairs();
    const done = DATA.rounds.reduce((n, r) => n + voted(r), 0);
    $("meter").style.width = (total ? (100 * done) / total : 0) + "%";
  }

  function renderPair() {
    const r = round();
    const empty = r.pairs.length === 0;
    $("done").hidden = !empty;
    if (empty) {
      $("done").textContent = "אין זוגות בסבב הזה.";
      return;
    }
    const p = pair();
    $("counter").textContent = "זוג " + (pairIdx + 1) + " מתוך " + r.pairs.length;
    $("caseid").textContent = p.caseId;
    if (p.pairId !== shownPairId) showPair(p);
    markVote(p);
    $("prev").disabled = pairIdx === 0;
    $("next").disabled = pairIdx === r.pairs.length - 1;
  }

  function showPair(p) {
    shownPairId = p.pairId;
    const dl = $("fields");
    dl.textContent = "";
    for (const f of p.input.fields) {
      const dt = document.createElement("dt");
      dt.textContent = f.label;
      const dd = document.createElement("dd");
      dd.textContent = f.value;
      dl.append(dt, dd);
    }
    const h = $("history");
    h.textContent = "";
    h.hidden = p.input.history.length === 0;
    if (p.input.history.length) {
      const t = document.createElement("b");
      t.textContent = "השיחה עד עכשיו:";
      h.appendChild(t);
      for (const turn of p.input.history) {
        const line = document.createElement("p");
        line.textContent = (turn.role === "assistant" ? "העוזר: " : "המשתמש: ") + turn.content;
        h.appendChild(line);
      }
    }
    $("body-first").innerHTML = DOMPurify.sanitize(p.first);
    $("body-second").innerHTML = DOMPurify.sanitize(p.second);
    $("body-first").scrollTop = 0;
    $("body-second").scrollTop = 0;
    const v = votes[p.pairId];
    $("reason").value = v ? v.reason || "" : "";
  }

  function markVote(p) {
    const v = votes[p.pairId];
    for (const b of document.querySelectorAll(".choice")) b.setAttribute("aria-pressed", String(Boolean(v) && v.choice === b.dataset.choice));
    $("ans-first").dataset.picked = String(Boolean(v) && v.choice === "first");
    $("ans-second").dataset.picked = String(Boolean(v) && v.choice === "second");
  }

  function render() {
    renderTabs();
    renderPair();
  }

  function go(idx) {
    pairIdx = Math.max(0, Math.min(idx, round().pairs.length - 1));
    renderPair();
    window.scrollTo({ top: 0 });
  }

  function nextOpen() {
    const ps = round().pairs;
    for (let k = 1; k <= ps.length; k++) {
      const i = (pairIdx + k) % ps.length;
      if (!votes[ps[i].pairId]) return go(i);
    }
    setStatus("כל הזוגות בסבב הזה סומנו", "ok");
  }

  function save(p, body) {
    // כתיבה אחת בכל פעם לאותו מסמך: הכתיבה הבאה מחכה לקודמת
    const prev = writing.get(p.pairId) || Promise.resolve();
    const next = prev.then(() => db.doc("votes/" + p.pairId).set(body)).then(
      () => setStatus("נשמר", "ok"),
      (e) => setStatus("השמירה נכשלה (" + ((e && e.code) || "שגיאה") + "). אפשר לבחור שוב.", "err"),
    );
    writing.set(p.pairId, next);
    return next;
  }

  async function choose(choice) {
    if (!round().pairs.length) return;
    const p = pair();
    const reason = $("reason").value.trim();
    votes[p.pairId] = { choice, reason };
    render();
    if (!db) {
      setStatus("לא נשמר: אין חיבור לאחסון של הדף", "warn");
      return;
    }
    setStatus("שומר…", "");
    await save(p, { choice, reason, round: p.round, caseId: p.caseId, at: new Date().toISOString() });
    setTimeout(nextOpen, 350);
  }

  function fromHash() {
    const id = location.hash.slice(1);
    const i = DATA.rounds.findIndex((r) => r.id === id);
    roundIdx = i >= 0 ? i : 0;
    pairIdx = 0;
    shownPairId = null;
    const firstOpen = round().pairs.findIndex((p) => !votes[p.pairId]);
    if (firstOpen > 0) pairIdx = firstOpen;
    render();
  }

  for (const b of document.querySelectorAll(".choice")) b.addEventListener("click", () => choose(b.dataset.choice));
  $("prev").addEventListener("click", () => go(pairIdx - 1));
  $("next").addEventListener("click", () => go(pairIdx + 1));
  $("next-open").addEventListener("click", nextOpen);
  document.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLTextAreaElement) return;
    // מימין לשמאל: החץ השמאלי הוא "הבא"
    if (e.key === "ArrowLeft") go(pairIdx + 1);
    if (e.key === "ArrowRight") go(pairIdx - 1);
  });
  window.addEventListener("hashchange", fromHash);
  fromHash();

  (async () => {
    const timer = setTimeout(() => setStatus("האחסון לא עונה כרגע — ההצבעות עשויות לא להישמר", "warn"), 10000);
    try {
      db = window.claude && window.claude.use ? await window.claude.use("db") : null;
    } catch (e) {
      db = null;
    }
    if (!db) {
      clearTimeout(timer);
      setStatus("אין חיבור לאחסון של הדף — ההצבעות לא יישמרו", "warn");
      return;
    }
    db.collection("votes").onSnapshot((snap) => {
      if (!snap.metadata.fromCache) {
        clearTimeout(timer);
        setStatus(voted({ pairs: DATA.rounds.flatMap((r) => r.pairs) }) ? "ההצבעות הקודמות נטענו" : "מחובר — אפשר להתחיל", "ok");
      }
      for (const d of snap.docs) {
        const x = d.data();
        if (x && (x.choice === "first" || x.choice === "second" || x.choice === "tie")) {
          votes[d.id] = { choice: x.choice, reason: typeof x.reason === "string" ? x.reason : "" };
        }
      }
      render();
    }, (e) => {
      clearTimeout(timer);
      setStatus("החיבור לאחסון נכשל (" + ((e && e.code) || "שגיאה") + ")", "err");
    });
  })();
}
</script>
</body>
</html>
`;
}

function escapeText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
