import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import OpenAI from "openai";
import {aiUsage,logAiError,logAiUsage,textRequest} from "@/lib/ai/model";
import {isAdmin} from "@/lib/ai/admin";
import {BUDGET_MESSAGES,reserveBudget,settleBudget} from "@/lib/ai/budget";
import {textCostMicros} from "@/lib/ai/cost";
import {isStory,storyFromModel,withSceneIds} from "@/lib/studio/storyboard";
import {STORYBOARD_ANSWER_TOKENS,storyboardMessages} from "@/lib/studio/storyboard-prompt";
import {JSON_OBJECT_FORMAT} from "@/lib/studio/response-format";
import {loadOwnedProject} from "@/lib/projects/context";
import {projectContext,verifyManifest} from "@/lib/provenance/build";
import {storyWarnings} from "@/lib/studio/checks";
export const runtime="nodejs";
export async function GET(){
 try{const db=await createSupabaseServerClient();const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 const {data,error}=await db.from("storyboards").select("*").eq("user_id",user.id).order("updated_at",{ascending:false}).limit(100);
 if(error)throw error;return NextResponse.json({stories:data});
 }catch{return NextResponse.json({error:"טעינת הסיפורים נכשלה"},{status:500});}
}
export async function POST(req:NextRequest){
 try{const db=await createSupabaseServerClient();const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 const b=await req.json();
 if(b.action==="generate"){
 const idea=typeof b.idea==="string"?b.idea.trim():"";const count=Number(b.count);
 if(!idea||idea.length>4000||!Number.isInteger(count)||count<3||count>12)return NextResponse.json({error:"בקשה לא תקינה"},{status:400});
 if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"מפתח AI חסר"},{status:503});
 // הקשר הפרויקט, אם נבחר — נבדק לפני המכסה, כדי שפרויקט שלא נמצא לא ינצל אותה
 const project=b.projectId?await loadOwnedProject(db,user.id,b.projectId):null;
 if(b.projectId&&!project)return NextResponse.json({error:"פרויקט לא נמצא"},{status:404});
 // מכסת הסיפורים — למשתמש רגיל (אדמין לא עובר דרכה, lib/ai/admin.ts); ואז התקציב היומי לפי עלות (lib/ai/budget.ts)
 if(!isAdmin(user.id)){
  const {data:allowed,error}=await db.rpc("reserve_story_generation");
  if(error)throw error;if(!allowed)return NextResponse.json({error:"מכסת יצירת הסיפורים נוצלה"},{status:429});
 }
 const reserved=await reserveBudget(db,user.id,"storyboard");
 if(!reserved.ok)return NextResponse.json({error:BUDGET_MESSAGES[reserved.reason]},{status:429});
 // הפרויקט עם הבריף, כנתון בהודעת המשתמש, ורשומת הבריף ל-manifest (D3) — מאותה קריאה. כשל בקריאת הבריף נרשם בלוג, ולוח
 // הסיפור נוצר בלעדיו ובלי רשומה
 const {project:projectData,entries}=await projectContext(db,user.id,project,"POST /api/storyboards");
 const ai=new OpenAI({apiKey:process.env.OPENAI_API_KEY});
 // העלות של הקריאה; אם היא נכשלת — לא ידועה, וההערכה נשארת (settleBudget)
 let cost:number|null=null;let content:string|null|undefined;
 try{
  const result=await ai.chat.completions.create({...textRequest(STORYBOARD_ANSWER_TOKENS),response_format:JSON_OBJECT_FORMAT,messages:storyboardMessages({idea,count,genre:String(b.genre||"").slice(0,100),project:projectData})});
  logAiUsage("POST /api/storyboards",result);
  cost=textCostMicros(aiUsage(result));content=result.choices[0]?.message?.content;
 }finally{await settleBudget(db,reserved.ticket,cost,"POST /api/storyboards");}
 const parsed=JSON.parse(content||"{}");if(!isStory(parsed))throw Error("invalid story");
 // מזהה יציב לכל סצנה — מהשרת, לא מהמודל (D1): גם מזהה שהמודל החזיר, אם החזיר, מוחלף
 const story=storyFromModel(parsed);
 // בדיקה שנכשלת היא הערה ליד התוצר, לא שגיאה (lib/studio/checks.ts)
 // manifest — מה שנשלח למודל כהקשר (D3); הדפדפן שולח אותו בשמירה הראשונה אחרי היצירה
 return NextResponse.json({story,warnings:storyWarnings(story,count),manifest:{v:1,entries}});
 }
 if(b.action==="delete"){const {error}=await db.from("storyboards").delete().eq("id",b.id).eq("user_id",user.id);if(error)throw error;return NextResponse.json({ok:true});}
 if(b.action!=="save"||!isStory(b.story))return NextResponse.json({error:"סיפור לא תקין"},{status:400});
 let project_id=null;
 if(b.projectId){const project=await loadOwnedProject(db,user.id,b.projectId);if(!project)return NextResponse.json({error:"פרויקט לא נמצא"},{status:404});project_id=project.id;}
 // מזהה יציב לכל סצנה (D1): מזהה תקין מהדפדפן נשמר, חסר או כפול מקבל חדש, ושדות לא מוכרים לא נשמרים
 const story=withSceneIds(b.story);
 // ה-manifest (D3) — רק כשנשלח (השמירה הראשונה אחרי יצירה): נבדק ונשמר. בלעדיו העמודה לא נוגעת, ועדכון לא מוחק את מה שנרשם
 const manifest=b.manifest===undefined?undefined:await verifyManifest(db,user.id,b.manifest,["brief"],"POST /api/storyboards");
 const safe={title:story.title,characters:story.characters,scenes:story.scenes,project_id,updated_at:new Date().toISOString(),...(manifest?{source_manifest:manifest}:{})};
 const q=b.id?db.from("storyboards").update(safe).eq("id",b.id).eq("user_id",user.id):db.from("storyboards").insert({...safe,user_id:user.id});
 const {data,error}=await q.select().single();if(error)throw error;return NextResponse.json({story:data});
 }catch(err){logAiError("ai","POST /api/storyboards",err);return NextResponse.json({error:"פעולת הסיפור נכשלה"},{status:500});}
}
