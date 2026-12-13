/**
 * בידוד אוטומטי של קטעים לטיניים ומספריים בתוך עברית (בריף 2.2): "ROI ב-6 חודשים" ← ‏<bdi>ROI</bdi> ב-<bdi>6</bdi> חודשים.
 * הטקסט לא עובר אף פעם כ-HTML: הפונקציה בונה צמתי טקסט ואלמנטי <bdi> דרך DOM, וכל טקסט נכנס ב-textContent / createTextNode.
 */

// קטע שמתחיל ונגמר באות לטינית, ספרה או סימן מטבע/אחוז, ויכול להכיל באמצע פיסוק מספרי ורווחים בין מילים לטיניות
const RUN = /[A-Za-z0-9₪$€%](?:[A-Za-z0-9₪$€%.,:/+&'’_\-–]|\s(?=[A-Za-z0-9₪$€]))*/g;
const TRAILING = /[.,:\-–/+&'’_]+$/;

/** מפצל טקסט לקטעים: [{ text, isolate }]. פונקציה טהורה, לבדיקות */
export function splitRuns(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(RUN)) {
    let run = m[0];
    const trail = run.match(TRAILING)?.[0] ?? "";
    if (trail) run = run.slice(0, -trail.length);
    if (!run) continue;
    if (m.index > last) out.push({ text: text.slice(last, m.index), isolate: false });
    out.push({ text: run, isolate: true });
    last = m.index + run.length;
  }
  if (last < text.length) out.push({ text: text.slice(last), isolate: false });
  return out;
}

/**
 * בונה עטיפה אחת לטקסט: <span data-cm="t"> ובתוכה צמתי טקסט ו-<bdi> סביב הקטעים הלטיניים/מספריים.
 * למה עטיפה אחת: כשהאלמנט שמקבל את הטקסט הוא flex או grid ב-CSS של המודל, כל <bdi> ישיר היה הופך לפריט נפרד והטקסט התפרק
 * (נמדד ב-v0: ‏"עונים ידנית לכל הודעת WhatsApp, גם ב-23:00" התפזר לחמש עמודות). עם עטיפה אחת יש פריט אחד, כמו טקסט רגיל.
 * העטיפה שקופה: ‏all:unset ב-CSS הבסיסי (src/document.mjs), כדי שכלל של המודל על span לא ישנה אותה.
 */
export function textFragment(doc, text) {
  const wrap = doc.createElement("span");
  wrap.setAttribute("data-cm", "t");
  for (const part of splitRuns(String(text))) {
    if (part.isolate) {
      const b = doc.createElement("bdi");
      b.textContent = part.text;
      wrap.appendChild(b);
    } else {
      wrap.appendChild(doc.createTextNode(part.text));
    }
  }
  return wrap;
}

/** ממלא אלמנט בטקסט (דרך textFragment). מוחק את התוכן הקודם של האלמנט */
export function fillText(doc, el, text) {
  el.textContent = "";
  el.appendChild(textFragment(doc, text));
}
