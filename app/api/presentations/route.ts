import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {logAiError} from "@/lib/ai/model";
import {BUDGET_MESSAGES} from "@/lib/ai/budget";
import {isDeck,withSlideIds} from "@/lib/studio/presentation";
import {generatePresentation} from "@/lib/studio/presentation-service";
import {loadOwnedProject} from "@/lib/projects/context";
import {verifyManifest} from "@/lib/provenance/build";
export const runtime="nodejs";
export async function GET(){
 try{const db=await createSupabaseServerClient();const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 const {data,error}=await db.from("presentations").select("*").eq("user_id",user.id).order("updated_at",{ascending:false}).limit(100);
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
 if(b.action!=="save"||!isDeck(b.deck))return NextResponse.json({error:"מצגת לא תקינה"},{status:400});
 let project_id=null;
 if(b.projectId){const project=await loadOwnedProject(db,user.id,b.projectId);if(!project)return NextResponse.json({error:"פרויקט לא נמצא"},{status:404});project_id=project.id;}
 // מזהה יציב לכל שקופית (D1): מזהה תקין מהדפדפן נשמר, חסר או כפול מקבל חדש, ושדות לא מוכרים לא נשמרים
 const deck=withSlideIds(b.deck);
 // ה-manifest (D3) — רק כשנשלח, כלומר בשמירה הראשונה אחרי יצירה: נבדק (צורה, ובעלות על כל פרויקט שבו) ונשמר. בלי manifest —
 // העמודה לא נוגעת, כך שעדכון של מצגת קיימת לא מוחק את מה שנרשם כשהיא נוצרה. בסטודיו נשלח רק בריף; מסמך מקור — רק מהריצות
 const manifest=b.manifest===undefined?undefined:await verifyManifest(db,user.id,b.manifest,["brief"],"POST /api/presentations");
 const values={title:deck.title,slides:deck.slides,theme:["light","dark","warm"].includes(b.theme)?b.theme:"light",project_id,updated_at:new Date().toISOString(),...(manifest?{source_manifest:manifest}:{})};
 const q=b.id?db.from("presentations").update(values).eq("id",b.id).eq("user_id",user.id):db.from("presentations").insert({...values,user_id:user.id});
 const {data,error}=await q.select().single();if(error)throw error;return NextResponse.json({presentation:data});
 }catch(err){logAiError("ai","POST /api/presentations",err);return NextResponse.json({error:"פעולת המצגת נכשלה"},{status:500});}
}
