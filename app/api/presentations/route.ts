import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {logAiError} from "@/lib/ai/model";
import {BUDGET_MESSAGES} from "@/lib/ai/budget";
import {isDeckOutline,outlineColumns,withOutlineIds} from "@/lib/studio/deck-outline";
import {generatePresentation} from "@/lib/studio/presentation-service";
import {loadOwnedProject} from "@/lib/projects/context";
import {verifyManifest} from "@/lib/provenance/build";
import {isUuid} from "@/lib/uuid";
// השדות שהדפדפן מקבל — רשימה מפורשת ולא select("*"), כדי שעמודה שתתווסף לטבלה (למשל design או outline, שלב 2) לא תגיע לדפדפן
// מעצמה (K6). revision — מונה השמירות, שהעורך שולח בחזרה בשמירה הבאה (save_presentation). outline — השדות של המצגת כולה
// (DeckOutline v2); העורך מרכיב ממנו ומ-title ו-slides את המצגת (deckFromColumns)
const PRESENTATION_COLUMNS="id, title, slides, outline, project_id, revision";
export const runtime="nodejs";
export async function GET(){
 try{const db=await createSupabaseServerClient();const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 const {data,error}=await db.from("presentations").select(PRESENTATION_COLUMNS).eq("user_id",user.id).order("updated_at",{ascending:false}).limit(100);
 if(error)throw error;return NextResponse.json({presentations:data});
 }catch{return NextResponse.json({error:"טעינת המצגות נכשלה"},{status:500});}
}
export async function POST(req:NextRequest){
 try{const db=await createSupabaseServerClient();const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 const b=await req.json();
 if(b.action==="generate"){
 const topic=typeof b.topic==="string"?b.topic.trim():"";
 const count=Number(b.count);
 if(!topic||topic.length>3000||!Number.isInteger(count)||count<3||count>12)return NextResponse.json({error:"בקשה לא תקינה"},{status:400});
 if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"מפתח AI חסר"},{status:503});
 // הקשר הפרויקט, אם נבחר — נבדק לפני המכסה, כדי שפרויקט שלא נמצא לא ינצל אותה
 const project=b.projectId?await loadOwnedProject(db,user.id,b.projectId):null;
 if(b.projectId&&!project)return NextResponse.json({error:"פרויקט לא נמצא"},{status:404});
 // המכסה, התקציב, הבריף, המודל והבדיקות — בשירות אחד, שגם שלב המצגת בריצה של תבנית עובר דרכו (lib/studio/presentation-service.ts)
 const r=await generatePresentation(db,user.id,{topic,count,audience:String(b.audience||"").slice(0,300),project},"POST /api/presentations");
 if(!r.ok)return NextResponse.json({error:r.code==="presentation_quota"?"מכסת יצירת המצגות נוצלה":BUDGET_MESSAGES[r.code]},{status:429});
 // בדיקה שנכשלת היא הערה ליד התוצר, לא שגיאה (lib/studio/checks.ts). manifest — מה שנשלח למודל כהקשר (D3): הדפדפן מחזיק
 // אותו לצד המצגת ושולח אותו בשמירה הראשונה אחרי היצירה
 return NextResponse.json({deck:r.deck,warnings:r.warnings,manifest:r.manifest});
 }
 if(b.action!=="save"||!isDeckOutline(b.deck))return NextResponse.json({error:"מצגת לא תקינה"},{status:400});
 let project_id=null;
 if(b.projectId){const project=await loadOwnedProject(db,user.id,b.projectId);if(!project)return NextResponse.json({error:"פרויקט לא נמצא"},{status:404});project_id=project.id;}
 // מזהים יציבים לשקופיות, לבלוקים ולפריטים (D1): מזהה תקין מהדפדפן נשמר, חסר או כפול מקבל חדש, ושדות לא מוכרים לא נשמרים.
 // המצגת נשמרת בשלוש עמודות: title, ‏slides ו-outline (השדות של המצגת כולה)
 const deck=outlineColumns(withOutlineIds(b.deck));
 // theme — עמודה מהמבנה הקודם (ערכת צבעים לייצוא הישן). ב-V2 העיצוב מחליף אותה (שלב 2ב), והעורך כבר לא שולח אותה; נשמרת ברירת המחדל
 const theme="light";
 if(b.id){
 // עדכון של מצגת קיימת — רק דרך save_presentation (schema.sql): נשמר רק אם baseRevision הוא המונה שבמסד, בתוך נעילת שורה. אחרת
 // 409 עם המונה העדכני, והעורך מציע לטעון את השמורה או לשמור את שלו בכל זאת (Presentation Studio V2, שלב 1)
 if(!isUuid(b.id))return NextResponse.json({error:"המצגת לא נמצאה"},{status:404});
 const base=b.baseRevision;
 if(typeof base!=="number"||!Number.isInteger(base)||base<1)return NextResponse.json({error:"גרסת בסיס לא תקינה"},{status:400});
 const {data,error}=await db.rpc("save_presentation",{p_presentation_id:b.id,p_base_revision:base,p_title:deck.title,p_slides:deck.slides,p_theme:theme,p_project_id:project_id,p_outline:deck.outline});
 if(error)throw error;
 // null — המצגת לא של המשתמש או לא קיימת (הפונקציה מחזירה null לשניהם)
 if(!data)return NextResponse.json({error:"המצגת לא נמצאה"},{status:404});
 if(data.conflict)return NextResponse.json({error:"המצגת נשמרה במקום אחר.",code:"conflict",revision:data.revision},{status:409});
 return NextResponse.json({presentation:{id:b.id,revision:data.revision}});
 }
 // מצגת חדשה. ה-manifest (D3) — רק כאן, כשנשלח (השמירה הראשונה אחרי יצירה): נבדק (צורה, ובעלות על כל פרויקט שבו) ונשמר. הוא נכתב
 // רק כשהמצגת נוצרת, ולכן עדכון (למעלה) לא מקבל אותו ולא נוגע בעמודה. בסטודיו נשלח רק בריף; מסמך מקור — רק מהריצות
 const manifest=b.manifest===undefined?undefined:await verifyManifest(db,user.id,b.manifest,["brief"],"POST /api/presentations");
 const {data,error}=await db.from("presentations").insert({user_id:user.id,title:deck.title,slides:deck.slides,outline:deck.outline,theme,project_id,...(manifest?{source_manifest:manifest}:{})}).select(PRESENTATION_COLUMNS).single();
 if(error)throw error;return NextResponse.json({presentation:data});
 }catch(err){logAiError("ai","POST /api/presentations",err);return NextResponse.json({error:"פעולת המצגת נכשלה"},{status:500});}
}
