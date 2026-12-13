/**
 * בידוד אוטומטי של קטעים לטיניים ומספריים בתוך עברית (Presentation Studio V2, שלב 2ב): "ROI ב-6 חודשים" ← ‏<bdi>ROI</bdi> ב-<bdi>6</bdi>
 * חודשים. הועבר מהניסוי (src/bidi.mjs בענף claude/presentation-v2-ad-test) בלי שינוי בכללים. הטקסט לא עובר אף פעם כ-HTML: הפונקציה בונה
 * צמתי טקסט ואלמנטי <bdi> דרך DOM, וכל טקסט נכנס ב-textContent / createTextNode (K4). קוד בלי תלויות: עובד עם ה-DOM של jsdom בשרת
 * ועם ה-DOM של הדפדפן.
 */

// קטע שמתחיל ונגמר באות לטינית, ספרה או סימן מטבע/אחוז, ויכול להכיל באמצע פיסוק מספרי ורווחים לפני מילה לטינית או מספר
const RUN = /[A-Za-z0-9₪$€%](?:[A-Za-z0-9₪$€%.,:/+&'’_\-–]|\s(?=[A-Za-z0-9₪$€]))*/g;
const TRAILING = /[.,:\-–/+&'’_]+$/;
const LATIN = /[A-Za-z]/;

/**
 * מפצל קטע שהתאים ל-RUN בכל רווח שלפניו לא הופיעה אות לטינית בחלק הנוכחי. מחזיר [start, end] יחסית לקטע.
 * למה: הבידוד אסור שישנה את סדר הקריאה שהדפדפן נותן לטקסט רגיל. באלגוריתם הכיווניות של יוניקוד מספר אחרי אות לטינית מקבל את
 * הכיוון שלה (כלל W7), ולכן "Q4 2026" ו-"4G LTE" נשארים יחידה אחת משמאל לימין גם בלי בידוד. מספר אחרי עברית נשאר מספר, והפיסוק
 * והרווח בין שני מספרים מקבלים את כיוון הפסקה, ולכן ב-"רבעון 4, 2025" ה-4 מימין לשנה. כשהרווח חיבר את "4, 2025" לבידוד אחד, השנה
 * עברה לצד הימני (שלב 2 של הניסוי; נבדק בדפדפן ב-tests/bidi.browser.test.mjs שם).
 */
function pieces(run: string): [number, number][] {
  const out: [number, number][] = [];
  let start = 0, latin = false;
  for (let i = 0; i < run.length; i++) {
    const ch = run[i];
    if (LATIN.test(ch)) latin = true;
    else if (/\s/.test(ch) && !latin) {
      out.push([start, i]);
      while (i + 1 < run.length && /\s/.test(run[i + 1])) i++;
      start = i + 1;
    }
  }
  out.push([start, run.length]);
  return out;
}

/** מפצל טקסט לקטעים: [{ text, isolate }]. פונקציה טהורה, לבדיקות */
export function splitRuns(text: string): { text: string; isolate: boolean }[] {
  const out: { text: string; isolate: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(RUN)) {
    for (const [a, b] of pieces(m[0])) {
      let run = m[0].slice(a, b);
      const trail = run.match(TRAILING)?.[0] ?? "";
      if (trail) run = run.slice(0, -trail.length);
      if (!run) continue;
      const at = (m.index ?? 0) + a;
      if (at > last) out.push({ text: text.slice(last, at), isolate: false });
      out.push({ text: run, isolate: true });
      last = at + run.length;
    }
  }
  if (last < text.length) out.push({ text: text.slice(last), isolate: false });
  return out;
}

/**
 * בונה עטיפה אחת לטקסט: <span data-cm="t"> ובתוכה צמתי טקסט ו-<bdi> סביב הקטעים הלטיניים/מספריים.
 * למה עטיפה אחת: כשהאלמנט שמקבל את הטקסט הוא flex או grid ב-CSS של המודל, כל <bdi> ישיר היה הופך לפריט נפרד והטקסט התפרק (נמדד
 * בניסוי: ‏"עונים ידנית לכל הודעת WhatsApp, גם ב-23:00" התפזר לחמש עמודות). עם עטיפה אחת יש פריט אחד, כמו טקסט רגיל. העטיפה שקופה:
 * ‏all:unset ב-CSS הבסיסי של מסמך השקופית, כדי שכלל של המודל על span לא ישנה אותה.
 * רווח בתחילת הטקסט ובסופו נשאר מחוץ לעטיפה, כצומת טקסט אח, כמו שהיה ב-HTML של המעצב: dom-to-pptx חותך רווח בתחילת הילד הראשון
 * ובסוף הילד האחרון של כל אלמנט, ו-"שלום <b>עולם</b>" היה יוצא בקובץ "שלוםעולם" (שלב 2 של הניסוי).
 * מחזיר DocumentFragment: [רווח פותח] <span data-cm="t">…</span> [רווח סוגר].
 */
export function textFragment(doc: Document, text: string): DocumentFragment {
  const str = String(text);
  const out = doc.createDocumentFragment();
  const lead = str.match(/^\s*/)?.[0] ?? "";
  const core = str.slice(lead.length).trimEnd();
  const trail = str.slice(lead.length + core.length);
  if (!core) {
    if (str) out.appendChild(doc.createTextNode(str));
    return out;
  }
  const wrap = doc.createElement("span");
  wrap.setAttribute("data-cm", "t");
  for (const part of splitRuns(core)) {
    if (part.isolate) {
      const b = doc.createElement("bdi");
      b.textContent = part.text;
      wrap.appendChild(b);
    } else {
      wrap.appendChild(doc.createTextNode(part.text));
    }
  }
  if (lead) out.appendChild(doc.createTextNode(lead));
  out.appendChild(wrap);
  if (trail) out.appendChild(doc.createTextNode(trail));
  return out;
}

/** ממלא אלמנט בטקסט (דרך textFragment). מוחק את התוכן הקודם של האלמנט */
export function fillText(doc: Document, el: Element, text: string): void {
  el.textContent = "";
  el.appendChild(textFragment(doc, text));
}
