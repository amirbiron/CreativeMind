"use client";
import {Suspense,useEffect,useRef,useState} from "react";
import {useSearchParams} from "next/navigation";
import {FilePlus2, Plus, Save, Sparkles, Trash2, TriangleAlert} from "lucide-react";
import {AiWarnings, Loading, Notice, PageIntro, Spinner, StudioHeader, ThinkingText, warningsFrom} from "@/components/ui";
import {useProposalPrefill} from "@/components/studio/useProposalPrefill";
import {BLOCK_LABELS, OutlineBlockFields} from "@/components/studio/OutlineBlockFields";
import {SlideStage,type Measured} from "@/components/studio/SlideStage";
import {exportDocument,measureDocument} from "@/components/studio/measure-frame";
import {ExportButton,type ExportState} from "@/components/studio/ExportButton";
import {OUTLINE_LIMITS, deckFromColumns, isDeckOutline, withOutlineIds, type Block, type DeckOutline, type OutlineSlide} from "@/lib/studio/deck-outline";
import type {DeckDesign,FixIssue} from "@/lib/studio/design/types";
import {acceptFix,fixIssues,redesignIssues} from "@/lib/studio/design/fix-issues";
import {newBlock,newSlide} from "@/lib/studio/outline-edit";
import {defectsFromSlide,parseFindings} from "@/lib/studio/design/measure-report";
import {finishPptx,pptxFileName} from "@/lib/studio/design/pptx-post";
import {JPEG_QUALITY,pngToJpegInBrowser} from "@/lib/studio/design/jpeg";
// מצגת שמורה כפי שהיא מגיעה מהשרת: הכותרת, השקופיות ו-outline (השדות של המצגת כולה) בעמודות נפרדות; העורך מרכיב מהן את המצגת
// (deckFromColumns) ובודק אותה כשהיא נפתחת (openSaved). revision — מונה השמירות; נשלח בחזרה בשמירה הבאה, כדי שעותק ישן לא ידרוס
// מצגת שנשמרה אחריו (save_presentation)
type Saved={id:string;title:string;slides:unknown;outline:unknown;design:unknown;project_id:string|null;revision:number};
// העיצוב השמור, אם יש (שלב 2ב): הדפדפן רק מחזיק אותו ושולח אותו בשמירה — השרת בודק ומנקה אותו שוב (validateStoredDesign)
const designOf=(v:unknown):DeckDesign|null=>typeof v==="object"&&v!==null&&(v as {v?:unknown}).v===1?v as DeckDesign:null;
// השלבים של היצירה (שלוש בקשות קצרות — החלטה של אמיר, 13.12.2026), לתצוגת ההתקדמות
const STEPS={content:"כותבים את התוכן",direction:"בוחרים כיוון אמנותי",design:"מעצבים את השקופיות"} as const;
type Step=keyof typeof STEPS;
// מספרי שקופיות ברשימה בעברית: "2", "2 ו-4", "2, 3 ו-5"
const numbers=(ns:number[])=>ns.length<2?ns.join(""):`${ns.slice(0,-1).join(", ")} ו-${ns.at(-1)}`;
const FIX_FAILED="התיקון האוטומטי לא הצליח, ונשארה הגרסה הקודמת.";
const REDESIGN_FAILED="העיצוב מחדש לא הצליח. נסו שוב.";
const EXPORT_FAILED="הייצוא ל-PowerPoint לא הצליח. נסו שוב.";
const PPTX_TYPE="application/vnd.openxmlformats-officedocument.presentationml.presentation";
// הורדה של קובץ שנבנה בדפדפן. הקישור הזמני משוחרר אחרי דקה — אחרי שההורדה כבר התחילה, ולא מיד, כי יש דפדפנים שמתחילים אותה באיחור
function download(blob:Blob,name:string){
 const url=URL.createObjectURL(blob);
 const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60_000);
}
/**
 * סטודיו המצגות, Presentation Studio V2 (docs/presentation-studio-v2.md). שלב 2א: התוכן במבנה החדש (DeckOutline — שקופיות של בלוקים),
 * מה-Architect, ועורך שמשנה את הטקסטים של כל בלוק. שלב 2ב: אחרי התוכן — הכיוון האמנותי והעיצוב, בשתי בקשות נוספות, והעיצוב נשמר
 * עם המצגת. שלב 3א: התצוגה של העיצוב — השקופית הנוכחית מעל העורך (SlideStage), עם הערות מהמדידה. שלב 3ב: תיקון אוטומטי אחד אחרי
 * העיצוב, רק כשהמדידה מצאה פגם, והקבלה שקופית אחרי שקופית (fixDeck). שלב 4: הייצוא ל-PowerPoint. שלב 5: הוספה והסרה של שקופיות,
 * בלוקים ופריטים, והכפתור "עיצוב מחדש" לשקופיות שנערכו אחרי העיצוב או שעוד לא עוצבו (redesignDeck).
 */
function PresentationsStudio(){
 const [topic,setTopic]=useState("");const [audience,setAudience]=useState("");const [count,setCount]=useState(6);const [deck,setDeck]=useState<DeckOutline|null>(null);const [index,setIndex]=useState(0);const [saved,setSaved]=useState<Saved[]>([]);const [id,setId]=useState("");const [projectId,setProjectId]=useState("");const [projects,setProjects]=useState<{id:string;title:string}[]>([]);const [message,setMessage]=useState("");
 // כמה פעולות רצות עכשיו (run). מונה ולא דגל: התיקון האוטומטי מתחיל לבד, ויכול לרוץ במקביל לשמירה שהתחילה לפניו — עם דגל אחד, השמירה
 // שמסתיימת הייתה משחררת את הנעילה (שמירה, יצירה, "מצגת חדשה", פרויקט) בזמן שהתיקון עוד רץ
 const [running,setRunning]=useState(0);const busy=running>0;
 // הערות מהבדיקות בשרת על המצגת שנוצרה (lib/studio/checks.ts). מתאפסות כשמספר השקופיות משתנה או כשנטענת מצגת אחרת
 const [warnings,setWarnings]=useState<string[]>([]);
 // מה שנשלח למודל כהקשר כשהמצגת נוצרה (D3) — נשלח בשמירה הראשונה אחרי היצירה, ומתאפס אחריה: עדכון בלי יצירה חדשה לא נוגע בו.
 // מתאפס גם כשנטענת מצגת אחרת או חדשה, כדי שלא יישמר עם מצגת שלא נוצרה ממנו
 const [manifest,setManifest]=useState<unknown>(null);
 // מונה השמירות של המצגת הפתוחה (null — מצגת שעוד לא נשמרה), והמונה העדכני שהשרת החזיר ב-409: כל עוד הוא לא null מוצגת ההתנגשות,
 // והמשתמש בוחר בין טעינת השמורה לבין שמירת העותק שלו בכל זאת. בלי היסטוריית גרסאות למצגות, באחת מהן עותק אחד נמחק
 const [revision,setRevision]=useState<number|null>(null);const [conflict,setConflict]=useState<number|null>(null);
 // העיצוב של המצגת הפתוחה (null — עוד לא עוצבה), והשלב של היצירה שרץ עכשיו (null — אף אחד)
 const [design,setDesign]=useState<DeckDesign|null>(null);const [step,setStep]=useState<Step|null>(null);
 // התיקון האוטומטי (שלב 3ב): pendingFix — העיצוב שנוצר עכשיו ועוד מחכה למדידה הראשונה שלו; רק הוא מתוקן, ופעם אחת. only — השקופיות
 // שמותר לתקן: אחרי עיצוב מחדש (שלב 5) רק אלה שעוצבו מחדש; אחרי עיצוב של כל המצגת — null, כולן. עיצוב שנפתח ממצגת שמורה לא מתוקן מעצמו. fixNote — מה שמוצג מעל התצוגה: התיקון רץ (busy), או מה יצא ממנו. fixRun — עולה בכל פעם שהעורך
 // מתחלף (מצגת שמורה, מצגת חדשה, יצירה — resetFix), כדי שתיקון שהתחיל קודם לא ייגע בעורך שכבר מציג משהו אחר. deckRef — המצגת
 // העדכנית, בשביל התשובה של התיקון שמגיעה אחרי עשרות שניות: היא נבדקת מולה ולא מול מה שהיה כשהתיקון התחיל
 const pendingFix=useRef<{design:DeckDesign;only:Set<string>|null}|null>(null);const fixRun=useRef(0);const [fixNote,setFixNote]=useState<{busy:boolean;text:string}|null>(null);
 const deckRef=useRef(deck);useEffect(()=>{deckRef.current=deck;},[deck]);
 // הייצוא (שלב 4א): המצב של הכפתור. summary — מה שהמדידה האחרונה של המצגת הפתוחה אמרה (null — עוד לא נמדדה), עם הנוסח שנמדד:
 // המצגת, העיצוב והפרויקט. notes — השקופיות שיש עליהן הערות (לייצוא); redesign — מה שהכפתור "עיצוב מחדש" שולח (שלב 5). שניהם תקפים רק
 // כשהמדידה היא של מה שבעורך עכשיו (current): מדידה של נוסח קודם (נערך משהו והמדידה החדשה עוד לא הגיעה) — בלי שורת ההערות בייצוא, ולא
 // שורה שאולי לא נכונה (החלטה של אמיר, 14.12.2026), ובלי הכפתור, כי מי שנערך אחרי העיצוב יודע רק השרת (טביעת האצבע של התוכן)
 const [exporting,setExporting]=useState<ExportState>("idle");
 const [summary,setSummary]=useState<{deck:DeckOutline;design:DeckDesign;projectId:string;notes:number[];redesign:FixIssue[]}|null>(null);
 const current=summary&&summary.deck===deck&&summary.design===design&&summary.projectId===projectId?summary:null;
 // סוג הבלוק שהכפתור "הוספת בלוק" מוסיף
 const [newType,setNewType]=useState<Block["type"]>("statement");
 // הפרויקט העדכני: מדידה ותיקון תקפים רק לפרויקט שהמסמך נבנה בו, כי התמונות נחתמות לפיו (designImages). בזמן שפעולה רצה הבחירה בפרויקט נעולה
 const projectRef=useRef(projectId);useEffect(()=>{projectRef.current=projectId;},[projectId]);
 function resetFix(){pendingFix.current=null;fixRun.current++;setFixNote(null);setSummary(null);}
 // פתיחה מהצעה של העוזר (?proposal=): הנושא, מספר השקופיות, הקהל והפרויקט של השיחה נכנסים לטופס; "יצירה" נשארת לחיצה שלכם
 // prefilling — המילוי בדרך: השדות שהוא כותב אליהם, בחירת מצגת שמורה והפרויקט נעולים עד שהוא מסתיים
 const prefilling=useProposalPrefill("presentations",(p,project)=>{setTopic(p.topic);setCount(p.count);setAudience(p.audience);if(project)setProjectId(project);setMessage("הטופס מולא מההצעה של העוזר. בדקו את הפרטים ולחצו על יצירה.");},setMessage);
 // פתיחה של מצגת שמורה מקישור (?id= — מעמוד הריצה, שלב 7): אחרי שהרשימה נטענה, פעם אחת לכל מזהה. מצגת שלא ברשימה (לא של המשתמש,
 // או ישנה מ-100 האחרונות) — הודעה, בלי לפתוח כלום
 const openId=useSearchParams().get("id");const opened=useRef<string|null>(null);const [listLoaded,setListLoaded]=useState(false);
 useEffect(()=>{if(!openId||!listLoaded||opened.current===openId)return;opened.current=openId;const s=saved.find(x=>x.id===openId);if(s)openSaved(s);else setMessage("המצגת מהקישור לא נמצאה ברשימת המצגות השמורות.");},[openId,listLoaded,saved]);
 const slide=deck?.slides[index]??null;
 async function refresh():Promise<Saved[]>{const res=await fetch("/api/presentations");const d=await res.json();if(!res.ok)throw Error(d.error);setSaved(d.presentations);setListLoaded(true);return d.presentations;}
 // מצגת שמורה שלא עוברת את הבדיקה (למשל מצגת במבנה הקודם, בלי outline) לא נפתחת — העורך עובד רק עם המבנה החדש
 function openSaved(s:Saved){const d=deckFromColumns(s);if(!isDeckOutline(d)){setMessage("את המצגת הזו אי אפשר לפתוח: היא לא במבנה של הסטודיו החדש.");return;}resetFix();setWarnings([]);setManifest(null);setConflict(null);setDeck(withOutlineIds(d));setDesign(designOf(s.design));setProjectId(s.project_id||"");setId(s.id);setRevision(s.revision);setIndex(0);}
 // שמירה. מצגת קיימת נשלחת עם מונה השמירות שהעורך מחזיק; 409 — היא נשמרה במקום אחר (לשונית, מכשיר או ריצה) אחרי שנפתחה כאן.
 // base — רק ב"שמירת העותק שלי בכל זאת": המונה העדכני מה-409, כך שהשמירה עוברת. אם שוב נשמרה בינתיים — שוב 409.
 // לפני השליחה — אותה בדיקה שהשרת עושה, כדי שהמשתמש יידע מה לתקן במקום לקבל "מצגת לא תקינה"
 async function save(base?:number){if(!deck)return;if(!isDeckOutline(deck)){setMessage("יש בשקופית שדה ריק או ארוך מדי. מלאו או קצרו אותו, ואז שמרו.");return;}
  const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"save",id,deck,projectId,...(design?{design}:{}),...(id?{baseRevision:base??revision}:{}),...(manifest?{manifest}:{})})});const d=await res.json();
  if(res.status===409&&d.code==="conflict"&&Number.isInteger(d.revision)){setConflict(d.revision);return;}
  if(!res.ok)throw Error(d.error);
  setConflict(null);setManifest(null);setId(d.presentation.id);setRevision(Number.isInteger(d.presentation.revision)?d.presentation.revision:null);await refresh();setMessage("המצגת נשמרה");}
 // "טעינת הגרסה השמורה" אחרי התנגשות: השינויים שכאן נמחקים, והעורך מקבל את מה שבמסד (כולל המונה העדכני)
 async function loadSaved(){const list=await refresh();const s=list.find(x=>x.id===id);if(!s){setConflict(null);setMessage("המצגת לא נמצאה ברשימת המצגות השמורות.");return;}openSaved(s);setMessage("נטענה הגרסה השמורה");}
 function clear(){resetFix();setWarnings([]);setManifest(null);setId("");setRevision(null);setConflict(null);setDeck(null);setDesign(null);setIndex(0);}
 // הכיוון והעיצוב של מצגת (הבקשה השנייה והשלישית). d — המצגת כפי שהיא עכשיו, כפרמטר ולא מה-state, כדי שהעיצוב ייבנה על התוכן שנשלח.
 // כשל באחת מהן לא מוחק את התוכן: ההודעה מוצגת, וכפתור "עיצוב" מנסה שוב
 async function designDeck(d:DeckOutline){try{setStep("direction");const r1=await request({action:"direction",deck:d,audience,projectId});setStep("design");const r2=await request({action:"design",deck:d,direction:r1.direction,audience,projectId});const made=designOf(r2.design);pendingFix.current=made&&{design:made,only:null};setDesign(made);setWarnings(w=>[...w,...warningsFrom(r1.warnings),...warningsFrom(r2.warnings)]);}finally{setStep(null);}}
 // המדידה הראשונה של עיצוב שנוצר עכשיו (SlideStage ← onMeasured): פעם אחת, ורק כשיש פגם — תיקון (החלטה 2). מדידה של נוסח קודם של
 // המצגת, או של פרויקט אחר (נערך משהו או הוחלף הפרויקט לפני שהמדידה הגיעה), לא נחשבת: התצוגה כבר מרכיבה מחדש, והמדידה שלה תגיע
 function onMeasured(m:Measured){
  // השקופיות עם הערות — אותו חישוב כמו ההערות מתחת לתצוגה: ממצא של ההרכבה, או פגם במדידה
  if(m.deck===deckRef.current)setSummary({deck:m.deck,design:m.design,projectId:m.projectId,redesign:redesignIssues(m.deck,m.findings),notes:m.deck.slides.flatMap((s,i)=>{const r=m.report.slides.find(x=>x.id===s.id);return m.findings[s.id]?.length||(r&&defectsFromSlide(r).length)?[i+1]:[];})});
  const pending=pendingFix.current;
  if(!pending||m.design!==pending.design||m.deck!==deckRef.current||m.projectId!==projectRef.current)return;
  pendingFix.current=null;
  const issues=fixIssues(m.deck,m.findings,m.report).filter(i=>!pending.only||pending.only.has(i.slide_id));
  if(issues.length)void run(()=>fixDeck(m,issues));
 }
 // התיקון (שלב 3ב, החלטה 2): בקשה אחת עם השקופיות שיש בהן פגם; השרת מחזיר את המועמד ואת המסמך שלו; המדידה שלו נסתרת
 // (measureDocument); ומתקבלת כל שקופית שהפגמים שלה נעלמו ולא נוסף חדש (acceptFix). כל השאר — בגרסה הקודמת. לא זורק: כל תוצאה,
 // גם כשל, היא הודעה מעל התצוגה
 async function fixDeck(m:Measured,issues:FixIssue[]){
  const at=fixRun.current;
  const where=slideNumbers(issues.map(i=>i.slide_id));
  setFixNote({busy:true,text:`מתקנים את מה שהבדיקה מצאה ${where.length>1?"בשקופיות":"בשקופית"} ${numbers(where)}`});
  const out=await fixAttempt(m,issues).catch((e:unknown)=>{
   // רשת, תשובה לא תקינה או מדידה שנכשלה — ההודעה הכללית מוצגת; הפירוט הטכני לקונסולה ולא למשתמש
   console.error("presentation fix failed",e);
   return {text:FIX_FAILED,merge:[] as string[],candidate:null};
  });
  // נפתחה מצגת אחרת, נוקה העורך או התחילה יצירה חדשה בזמן שהתיקון רץ: התוצאה שייכת לעיצוב שכבר לא מוצג — לא ממזגים ולא מודיעים.
  // וכך גם אם הפרויקט השתנה: המועמד נמדד עם התמונות של הפרויקט שבו הוא נבנה (הבחירה נעולה בזמן התיקון, וזה התנאי שהנעילה שומרת)
  if(fixRun.current!==at||projectRef.current!==m.projectId)return;
  const {merge,candidate}=out;
  // המיזוג על העיצוב העדכני, ורק אם הוא עדיין זה שהתיקון נבנה עליו
  if(candidate&&merge.length)setDesign(cur=>cur===m.design?{...cur,slides:{...cur.slides,...Object.fromEntries(merge.map(id=>[id,candidate.slides[id]]))}}:cur);
  setFixNote(out.text?{busy:false,text:out.text}:null);
 }
 // מספרי השקופיות (מ-1) לפי המקום שלהן במצגת העדכנית; שקופית שנמחקה בינתיים — בלי מספר
 function slideNumbers(ids:string[]){return ids.map(id=>(deckRef.current?.slides.findIndex(s=>s.id===id)??-1)+1).filter(n=>n>0);}
 // הבקשה, המדידה והקבלה. merge — השקופיות שנכנסות מהמועמד. שקופית שנערכה בזמן שהתיקון רץ לא מקבלת אותו — הוא נבנה על הנוסח הקודם
 // שלה. העריכות בעורך מחליפות רק את השקופית שנערכה (editSlide, ‏editBlock), ולכן שקופית שלא נערכה היא אותו אובייקט
 async function fixAttempt(m:Measured,issues:FixIssue[]):Promise<{text:string;merge:string[];candidate:DeckDesign|null}>{
  const flagged=issues.map(i=>i.slide_id);
  const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"fix",deck:m.deck,design:m.design,issues,audience,projectId:m.projectId})});
  const d=await res.json().catch(()=>({}));
  if(!res.ok)return {text:typeof d.error==="string"?`${FIX_FAILED} ${d.error}`:FIX_FAILED,merge:[],candidate:null};
  const candidate=designOf(d.design);
  if(!candidate||typeof candidate.slides!=="object"||candidate.slides===null||typeof d.document!=="string"||typeof d.token!=="string"||!Array.isArray(d.replaced))throw Error("invalid fix response");
  const replaced=d.replaced.filter((id:unknown):id is string=>typeof id==="string"&&typeof candidate.slides[id]==="object"&&candidate.slides[id]!==null);
  const report=await measureDocument(d.document,d.token,m.deck.slides.length);
  const verdict=acceptFix(m.deck,flagged,replaced,parseFindings(d.findings),report);
  const now=deckRef.current;
  const merge:string[]=[],edited:string[]=[];
  for(const id of verdict.accepted){
   const slide=now?.slides.find(s=>s.id===id);
   // שקופית שנמחקה בזמן התיקון — אין מה למזג ואין על מה להודיע
   if(!slide)continue;
   (slide===m.deck.slides.find(s=>s.id===id)?merge:edited).push(id);
  }
  const parts:string[]=[];
  const fixed=slideNumbers(merge),failed=slideNumbers(verdict.rejected),changed=slideNumbers(edited);
  if(fixed.length)parts.push(fixed.length>1?`תוקנו שקופיות ${numbers(fixed)}.`:`תוקנה שקופית ${fixed[0]}.`);
  if(failed.length)parts.push(`${failed.length>1?"בשקופיות":"בשקופית"} ${numbers(failed)} התיקון לא עבר את הבדיקה, ונשארה הגרסה הקודמת.`);
  if(changed.length)parts.push(changed.length>1?`שקופיות ${numbers(changed)} נערכו בזמן שהתיקון רץ, ולכן נשארו בלי התיקון.`:`שקופית ${changed[0]} נערכה בזמן שהתיקון רץ, ולכן נשארה בלי התיקון.`);
  return {text:parts.join(" "),merge,candidate};
 }
 // העיצוב מחדש (שלב 5, החלטות 1 ו-2 של אמיר, 14.12.2026): בקשה אחת במצב התיקון, עם כל השקופיות שנערכו אחרי העיצוב (stale) או שעוד
 // לא עוצבו (not-designed), לפי המדידה של מה שבעורך עכשיו (c). הגרסה החדשה נכנסת כמו שהיא — בלי מדידה נסתרת ובלי acceptFix, כי הגרסה
 // הקודמת מציגה טקסט שכבר לא נכון, ואין אליה לאן לחזור. אחרי זה, כמו אחרי עיצוב: במדידה הראשונה של העיצוב שנוצר, אם יש פגם, רץ התיקון
 // האוטומטי פעם אחת — ורק על השקופיות שעוצבו מחדש (pendingFix.only). לא זורק: כל תוצאה, גם כשל, היא הודעה מעל התצוגה
 async function redesignDeck(c:{deck:DeckOutline;design:DeckDesign;projectId:string;redesign:FixIssue[]}){
  const at=fixRun.current;
  const where=slideNumbers(c.redesign.map(i=>i.slide_id));
  setFixNote({busy:true,text:`מעצבים מחדש את ${where.length>1?"שקופיות":"שקופית"} ${numbers(where)}`});
  const out=await redesignAttempt(c).catch((e:unknown)=>{
   // רשת או תשובה לא תקינה — ההודעה הכללית מוצגת; הפירוט הטכני לקונסולה ולא למשתמש
   console.error("presentation redesign failed",e);
   return {text:REDESIGN_FAILED,merge:[] as string[],candidate:null};
  });
  // העורך התחלף בזמן הבקשה (מצגת אחרת, מצגת חדשה, יצירה) או שהפרויקט השתנה — כמו בתיקון (fixDeck): לא ממזגים ולא מודיעים
  if(fixRun.current!==at||projectRef.current!==c.projectId)return;
  const {merge,candidate}=out;
  if(candidate&&merge.length){
   const merged={...c.design,slides:{...c.design.slides,...Object.fromEntries(merge.map(id=>[id,candidate.slides[id]]))}};
   // התיקון האוטומטי מחכה למדידה של העיצוב הזה בדיוק; אם העיצוב התחלף בינתיים והמיזוג לא נכנס, אין מדידה כזו, והוא פשוט לא ירוץ
   pendingFix.current={design:merged,only:new Set(merge)};
   setDesign(cur=>cur===c.design?merged:cur);
  }
  setFixNote(out.text?{busy:false,text:out.text}:null);
 }
 // הבקשה והמיון של התשובה. merge — מה שנכנס. שקופית שנערכה בזמן הבקשה לא נכנסת: הגרסה החדשה נבנתה על הנוסח הקודם שלה, והיא נשארת
 // מסומנת לעיצוב מחדש (העריכות מחליפות רק את השקופית שנערכה — editSlide, ‏editBlock — ולכן שקופית שלא נערכה היא אותו אובייקט). שקופית
 // שלא חזרה מהמעצב (או שהניקוי פסל — buildFixCandidate) — הודעה שלא עוצבה. שקופית שנמחקה בינתיים — בלי הודעה
 async function redesignAttempt(c:{deck:DeckOutline;design:DeckDesign;projectId:string;redesign:FixIssue[]}):Promise<{text:string;merge:string[];candidate:DeckDesign|null}>{
  const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"fix",deck:c.deck,design:c.design,issues:c.redesign,audience,projectId:c.projectId})});
  const d=await res.json().catch(()=>({}));
  if(!res.ok)return {text:typeof d.error==="string"?`${REDESIGN_FAILED} ${d.error}`:REDESIGN_FAILED,merge:[],candidate:null};
  const candidate=designOf(d.design);
  if(!candidate||typeof candidate.slides!=="object"||candidate.slides===null||!Array.isArray(d.replaced))throw Error("invalid redesign response");
  const replaced=d.replaced.filter((id:unknown):id is string=>typeof id==="string"&&typeof candidate.slides[id]==="object"&&candidate.slides[id]!==null);
  const now=deckRef.current;
  const merge:string[]=[],edited:string[]=[],missing:string[]=[];
  for(const {slide_id:id} of c.redesign){
   const slide=now?.slides.find(s=>s.id===id);
   if(!slide)continue;
   if(!replaced.includes(id))missing.push(id);
   else (slide===c.deck.slides.find(s=>s.id===id)?merge:edited).push(id);
  }
  const parts:string[]=[];
  const done=slideNumbers(merge),failed=slideNumbers(missing),changed=slideNumbers(edited);
  if(done.length)parts.push(done.length>1?`עוצבו מחדש שקופיות ${numbers(done)}.`:`עוצבה מחדש שקופית ${done[0]}.`);
  if(failed.length)parts.push(failed.length>1?`שקופיות ${numbers(failed)} לא עוצבו מחדש. נסו שוב.`:`שקופית ${failed[0]} לא עוצבה מחדש. נסו שוב.`);
  if(changed.length)parts.push(changed.length>1?`שקופיות ${numbers(changed)} נערכו בזמן העיצוב מחדש, ולכן נשארו בלי העיצוב החדש.`:`שקופית ${changed[0]} נערכה בזמן העיצוב מחדש, ולכן נשארה בלי העיצוב החדש.`);
  return {text:parts.join(" "),merge,candidate};
 }
 // הוספה של שקופית (אחרי הנוכחית, ועוברים אליה) ושל בלוק, והסרה של בלוק — בגבולות של OUTLINE_LIMITS, אותם גבולות שהשרת בודק. מה
 // שנוסף מתחיל בטקסט התחלתי ולא ריק, כדי שהתצוגה תמשיך לעבוד (lib/studio/outline-edit.ts). שקופית חדשה מסומנת "לא עוצבה", ושקופית
 // שנערכה — "הטקסט השתנה", ושתיהן נכנסות לכפתור "עיצוב מחדש". ההערות מהבדיקות בשרת מתאפסות כשמספר השקופיות משתנה, כמו בהסרה
 function addSlide(){if(!deck||deck.slides.length>=OUTLINE_LIMITS.slides.max)return;const at=index+1;setWarnings([]);setDeck({...deck,slides:[...deck.slides.slice(0,at),newSlide(),...deck.slides.slice(at)]});setIndex(at);}
 function addBlock(){if(!slide||slide.blocks.length>=OUTLINE_LIMITS.blocks.max)return;editSlide({blocks:[...slide.blocks,newBlock(newType)]});}
 function removeBlock(b:number){if(!slide||slide.blocks.length<=OUTLINE_LIMITS.blocks.min)return;editSlide({blocks:slide.blocks.filter((_,j)=>j!==b)});}
 // הייצוא ל-PowerPoint (שלב 4א): השרת מרכיב את מסמך הייצוא מהמצגת והעיצוב שבעורך — גם לפני שמירה; הקובץ נבנה במסגרת נסתרת
 // (exportDocument), עובר את הבדיקה של הגופנים, את תיקון הכיוון ואת הקטנת התמונות (finishPptx, שלב 4ב) ויורד בשם של המצגת. מייצאים גם כשיש הערות על השקופיות,
 // כמו שהן בתצוגה, וגם כשגופן לא הוטמע או שתמונה (או גרף, שיוצא כתמונה) לא נטענה — ואומרים (החלטות של אמיר, 14.12.2026). כל כשל —
 // הודעה כללית בעברית; הפירוט לקונסולה
 async function exportDeck(){
  if(!deck||!design||exporting!=="idle")return;
  const notes=current?.notes??null;
  const title=deck.title,slides=deck.slides.length,body={action:"export",deck,design,projectId,origin:window.location.origin};
  setExporting("running");
  let ok=false;
  await run(async()=>{
   try{
    const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const d=await res.json().catch(()=>({}));
    if(!res.ok){setMessage(typeof d.error==="string"?`${EXPORT_FAILED} ${d.error}`:EXPORT_FAILED);return;}
    if(typeof d.document!=="string"||typeof d.token!=="string")throw Error("invalid export response");
    const raw=await exportDocument(d.document,d.token,slides);
    const file=await finishPptx(raw.data,{parse:(s)=>new DOMParser().parseFromString(s,"application/xml"),serialize:(x)=>new XMLSerializer().serializeToString(x)},raw.fonts,{toJpeg:(png)=>pngToJpegInBrowser(png,JPEG_QUALITY)});
    // תמונה שלא הומרה בגלל שגיאה נשארת PNG — הקובץ תקין, רק כבד יותר; לקונסולה ולא למשתמש
    if(file.media.failed)console.warn("presentation export: images kept as PNG after a conversion error",file.media.failed);
    download(new Blob([file.data],{type:PPTX_TYPE}),pptxFileName(title));
    ok=true;
    if(file.missing.length)console.error("presentation export: fonts not embedded",file.missing);
    if(raw.missingVisuals.length)console.error("presentation export: visuals not exported on slides",raw.missingVisuals);
    const parts=[file.missing.length?`המצגת יוצאה ל-PowerPoint, אבל לא כל הגופנים הוטמעו בקובץ (${file.missing.join(", ")}), ובמחשב שאין בו אותם היא תיראה אחרת.`:"המצגת יוצאה ל-PowerPoint."];
    const lost=raw.missingVisuals;
    if(lost.length)parts.push(lost.length>1?`בשקופיות ${numbers(lost)} חסרות תמונות שלא הצליחו להיטען.`:`בשקופית ${lost[0]} חסרה תמונה שלא הצליחה להיטען.`);
    if(notes?.length)parts.push(`${notes.length>1?"בשקופיות":"בשקופית"} ${numbers(notes)} יש הערות, והן יוצאו כמו שהן בתצוגה.`);
    setMessage(parts.join(" "));
   }catch(e){
    console.error("presentation export failed",e);
    setMessage(EXPORT_FAILED);
   }
  });
  setExporting(ok?"done":"idle");
  // הווי נשאר שתי שניות, ואז הכפתור חוזר למצב הרגיל — רק אם לא התחיל בינתיים ייצוא אחר
  if(ok)setTimeout(()=>setExporting((s)=>(s==="done"?"idle":s)),2200);
 }
 useEffect(()=>{refresh().catch(e=>setMessage(e.message));fetch("/api/projects").then(r=>r.json()).then(d=>setProjects(d.projects||[])).catch(()=>{});},[]);
 async function run(fn:()=>Promise<void>){setRunning(n=>n+1);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"שגיאה");}finally{setRunning(n=>n-1);}}
 async function request(body:object){const res=await fetch("/api/presentations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const d=await res.json();if(!res.ok)throw Error(d.error);return d;}
 function editSlide(patch:Partial<OutlineSlide>){setDeck(d=>d&&{...d,slides:d.slides.map((s,i)=>i===index?{...s,...patch}:s)});}
 function editBlock(b:number,block:Block){setDeck(d=>d&&{...d,slides:d.slides.map((s,i)=>i===index?{...s,blocks:s.blocks.map((x,j)=>j===b?block:x)}:s)});}
 return <>
 <StudioHeader/>
 <main className="mx-auto max-w-7xl px-4 py-10 md:px-8 md:py-12">
 <PageIntro title="סטודיו המצגות" description="נושא וקהל יעד, והעוזר בונה מצגת שאפשר לערוך."/>
 <form onSubmit={e=>{e.preventDefault();void run(async()=>{resetFix();setWarnings([]);setDesign(null);setStep("content");let made:DeckOutline;try{const d=await request({action:"generate",topic,audience,count,projectId});if(!isDeckOutline(d.deck))throw Error("המצגת שהתקבלה לא תקינה. נסו שוב.");made=withOutlineIds(d.deck);setDeck(made);setManifest(d.manifest??null);setWarnings(warningsFrom(d.warnings));setIndex(0);setId("");setRevision(null);setConflict(null);}finally{setStep(null);}await designDeck(made);});}} className="mk-panel space-y-4 p-4 md:p-5">
  <label className="block"><span className="mk-label">נושא המצגת</span><textarea required disabled={prefilling} maxLength={3000} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="נושא המצגת" aria-label="נושא המצגת" className="mk-input min-h-24"/></label>
  <div className="flex flex-wrap items-end gap-3">
   <label className="block min-w-[200px] flex-1"><span className="mk-label">קהל יעד</span><input disabled={prefilling} value={audience} onChange={e=>setAudience(e.target.value)} placeholder="קהל יעד" aria-label="קהל יעד" className="mk-input"/></label>
   <label className="block"><span className="mk-label">שקופיות</span><input type="number" disabled={prefilling} min={3} max={12} value={count} onChange={e=>setCount(Number(e.target.value))} className="mk-input w-24 font-mono"/></label>
   <button disabled={busy||prefilling} className="mk-btn mk-btn-primary mk-sheen">{busy?<><Spinner/>רק רגע...</>:<><Sparkles size={16}/>יצירה באמצעות AI</>}</button>
  </div>
 </form>
 {prefilling&&<Notice className="mt-4">ממלאים את הטופס מההצעה של העוזר...</Notice>}
 {step&&<ol aria-label="שלבי היצירה" className="mk-card mt-4 space-y-1 p-3 text-sm">{(Object.keys(STEPS) as Step[]).map((k,i,all)=>{const at=all.indexOf(step);const state=i<at?"done":i===at?"now":"next";return <li key={k} data-state={state} aria-current={state==="now"?"step":undefined} className={"flex items-center gap-2 "+(state==="next"?"text-mk-muted-ink":"text-mk-fg")}>{state==="now"?<Spinner/>:<span aria-hidden className="inline-block w-4 text-center">{state==="done"?"✓":"·"}</span>}{STEPS[k]}</li>;})}</ol>}
 {message&&<Notice className="mt-4">{message}</Notice>}
 {conflict!==null&&<div role="alert" className="mk-pop mt-4 rounded-xl border border-mk-accent/30 bg-mk-accent/10 p-4">
  <p className="flex items-center gap-2 text-sm font-semibold text-mk-accent-ink"><TriangleAlert size={16} aria-hidden/>המצגת נשמרה במקום אחר אחרי שנפתחה כאן — בלשונית אחרת, במכשיר אחר או בריצה</p>
  <p className="mt-1 text-sm text-mk-fg-body">כדי שאף שינוי לא יידרס בשקט, השמירה נעצרה. טעינת הגרסה השמורה מוחקת את השינויים שכאן; שמירת העותק שלכם מוחקת את מה שנשמר במקום האחר.</p>
  <div className="mt-3 flex flex-wrap gap-2">
   <button type="button" disabled={busy} onClick={()=>run(loadSaved)} className="mk-btn mk-btn-secondary mk-btn-sm">טעינת הגרסה השמורה</button>
   <button type="button" disabled={busy} onClick={()=>run(()=>save(conflict))} className="mk-btn mk-btn-primary mk-btn-sm">שמירת העותק שלי בכל זאת</button>
  </div>
 </div>}
 <AiWarnings warnings={warnings} className="mt-4"/>

 <div className="mk-card my-5 flex flex-wrap items-center gap-2 p-3">
  <select aria-label="מצגות שמורות" disabled={prefilling} value={id} onChange={e=>{const s=saved.find(x=>x.id===e.target.value);if(s)openSaved(s);}} className="mk-input w-auto min-w-[170px]"><option value="">מצגות שמורות</option>{saved.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select>
  <button disabled={busy} onClick={clear} className="mk-btn mk-btn-ghost"><FilePlus2 size={15}/>מצגת חדשה</button>
  <span className="mx-1 hidden h-6 w-px bg-mk-border sm:block" aria-hidden/>
  <select aria-label="פרויקט" disabled={prefilling||busy} value={projectId} onChange={e=>setProjectId(e.target.value)} className="mk-input w-auto min-w-[150px]"><option value="">ללא פרויקט</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>
  <div className="ms-auto flex flex-wrap gap-2">
   {deck&&!design&&<button disabled={busy} onClick={()=>run(()=>designDeck(deck))} className="mk-btn mk-btn-secondary"><Sparkles size={15}/>עיצוב</button>}
   {current&&current.redesign.length>0&&<button disabled={busy} onClick={()=>run(()=>redesignDeck(current))} title="השקופיות שנערכו אחרי העיצוב ושעוד לא עוצבו" className="mk-btn mk-btn-secondary"><Sparkles size={15}/>עיצוב מחדש ({current.redesign.length})</button>}
   {deck&&design&&<ExportButton state={exporting} disabled={busy} onClick={()=>void exportDeck()}/>}
   <button disabled={busy||!deck} onClick={()=>run(()=>save())} className="mk-btn mk-btn-primary"><Save size={15}/>שמירה</button>
  </div>
 </div>

 {!deck||!slide?<Notice>כתבו נושא ולחצו על יצירה, או פתחו מצגת שמורה.</Notice>:<>
 <label className="mb-4 block"><span className="mk-label">שם המצגת</span><input aria-label="שם המצגת" dir="auto" maxLength={OUTLINE_LIMITS.shortChars} value={deck.title} onChange={e=>setDeck({...deck,title:e.target.value})} className="mk-input text-lg md:text-lg"/></label>
 <div className="grid gap-4 lg:grid-cols-[210px_minmax(0,1fr)]">
  <aside className="mk-panel h-fit space-y-1.5 p-2.5">
   {deck.slides.map((s,i)=><button key={s.id} onClick={()=>setIndex(i)} aria-current={i===index?"true":undefined} className={"flex min-h-11 w-full items-start gap-2.5 rounded-[10px] px-3 py-2.5 text-start text-sm transition-colors "+(i===index?"bg-mk-card text-mk-fg shadow-[var(--shadow-mk-card),0_0_0_1px_var(--color-mk-border)]":"text-mk-fg-body hover:bg-mk-hover")}><span className={"mt-0.5 font-mono text-[11px] "+(i===index?"text-mk-primary":"text-mk-muted-ink")}>{String(i+1).padStart(2,"0")}</span><span dir="auto" className="min-w-0 break-words">{s.title}</span></button>)}
   <button type="button" disabled={deck.slides.length>=OUTLINE_LIMITS.slides.max} onClick={addSlide} className="mk-btn mk-btn-ghost mk-btn-sm w-full"><Plus size={14} aria-hidden/>שקופית חדשה</button>
  </aside>
  <div className="min-w-0 space-y-4">
  {design&&<section aria-label="תצוגת העיצוב" className="mk-pop">
   <h2 className="mb-2 flex items-center justify-between gap-2 text-[15px] text-mk-fg">העיצוב: {design.direction.name_he}<span className="mk-meta">{deck.slides.filter(s=>design.slides[s.id]).length} מתוך {deck.slides.length} שקופיות עוצבו</span></h2>
   {/* התיקון האוטומטי והעיצוב מחדש: רצים (ThinkingText — הנקודות הקופצות במקום "..."), או מה יצא מהם. האזור תמיד במקום, כדי שקורא מסך יקריא את השינוי */}
   <div role="status">{fixNote&&<p className="mk-pop mb-2 flex items-center gap-2 text-sm text-mk-fg-body">{fixNote.busy?<ThinkingText text={fixNote.text}/>:fixNote.text}</p>}</div>
   <SlideStage deck={deck} design={design} projectId={projectId} index={index} onIndex={setIndex} onMeasured={onMeasured}/>
  </section>}
  <section className="mk-card space-y-4 p-4 md:p-5">
   <h2 className="flex items-center justify-between gap-2 text-[15px] text-mk-fg">עריכת שקופית <span className="mk-meta">{index+1} / {deck.slides.length}</span></h2>
   <label className="block"><span className="mk-label">כותרת</span><input aria-label="כותרת" dir="auto" maxLength={OUTLINE_LIMITS.shortChars} value={slide.title} onChange={e=>editSlide({title:e.target.value})} className="mk-input"/></label>
   {slide.blocks.map((b,j)=><fieldset key={b.id} className="space-y-2 rounded-xl border border-mk-border p-3"><legend className="px-1 text-xs font-semibold text-mk-muted-ink">{BLOCK_LABELS[b.type]}</legend>
    {slide.blocks.length>OUTLINE_LIMITS.blocks.min&&<div className="flex justify-end"><button type="button" aria-label={`הסרת הבלוק ${j+1}`} onClick={()=>removeBlock(j)} className="mk-btn mk-btn-danger mk-btn-sm"><Trash2 size={14} aria-hidden/>הסרת הבלוק</button></div>}
    <OutlineBlockFields block={b} n={slide.blocks.length>1?j+1:0} onChange={nb=>editBlock(j,nb)}/>
   </fieldset>)}
   <div className="flex flex-wrap items-end gap-2">
    <label className="block"><span className="mk-label">סוג הבלוק</span><select aria-label="סוג הבלוק" disabled={slide.blocks.length>=OUTLINE_LIMITS.blocks.max} value={newType} onChange={e=>setNewType(e.target.value as Block["type"])} className="mk-input w-auto">{(Object.keys(BLOCK_LABELS) as Block["type"][]).map(t=><option key={t} value={t}>{BLOCK_LABELS[t]}</option>)}</select></label>
    <button type="button" disabled={slide.blocks.length>=OUTLINE_LIMITS.blocks.max} onClick={addBlock} className="mk-btn mk-btn-ghost mk-btn-sm"><Plus size={14} aria-hidden/>הוספת בלוק</button>
   </div>
   <label className="block"><span className="mk-label">הערות מרצה</span><textarea aria-label="הערות מרצה" dir="auto" maxLength={OUTLINE_LIMITS.notesChars} value={slide.notes} onChange={e=>editSlide({notes:e.target.value})} placeholder="הערות מרצה" className="mk-input min-h-24"/></label>
   <button disabled={deck.slides.length===1} onClick={()=>{setWarnings([]);setIndex(Math.max(0,index-1));setDeck({...deck,slides:deck.slides.filter((_,i)=>i!==index)});}} className="mk-btn mk-btn-danger mk-btn-sm -ms-2"><Trash2 size={14}/>הסרת שקופית</button>
  </section>
  </div>
 </div>
 </>}
 </main>
 </>
}
// useSearchParams (מילוי הטופס מהצעה של העוזר — components/studio/useProposalPrefill.ts) דורש Suspense בעמוד שנבנה מראש
export default function Presentations(){
 return <Suspense fallback={<><StudioHeader/><main className="mx-auto max-w-7xl px-4 py-10 md:px-8"><Loading>טוען...</Loading></main></>}><PresentationsStudio/></Suspense>;
}
