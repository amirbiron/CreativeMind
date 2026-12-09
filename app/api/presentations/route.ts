import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import OpenAI from "openai";
import {logAiError,logAiUsage,textRequest} from "@/lib/ai/model";
import {isDeck} from "@/lib/studio/presentation";
import {PRESENTATION_ANSWER_TOKENS,presentationMessages} from "@/lib/studio/presentation-prompt";
import {JSON_OBJECT_FORMAT} from "@/lib/studio/response-format";
import {loadOwnedProject,projectForModel} from "@/lib/projects/context";
import {briefOrEmpty} from "@/lib/projects/brief-db";
import {deckWarnings} from "@/lib/studio/checks";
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
 const {data:allowed,error}=await db.rpc("reserve_presentation_generation");
 if(error)throw error;if(!allowed)return NextResponse.json({error:"מכסת יצירת המצגות נוצלה"},{status:429});
 const {data:globalAllowed,error:globalError}=await db.rpc("reserve_global_ai");
 if(globalError)throw globalError;
 if(!globalAllowed)return NextResponse.json({error:"מכסת השימוש הכללית נוצלה"},{status:429});
 // הפרויקט עם הבריף, כנתון בהודעת המשתמש; כשל בקריאת הבריף נרשם בלוג, והמצגת נוצרת בלעדיו (briefOrEmpty)
 const projectData=project&&projectForModel(project,await briefOrEmpty(db,user.id,project.id,err=>logAiError("brief","POST /api/presentations",err)));
 const ai=new OpenAI({apiKey:process.env.OPENAI_API_KEY});
 const result=await ai.chat.completions.create({...textRequest(PRESENTATION_ANSWER_TOKENS),response_format:JSON_OBJECT_FORMAT,messages:presentationMessages({topic,count,audience:String(b.audience||"").slice(0,300),project:projectData})});
 logAiUsage("POST /api/presentations",result);
 const deck=JSON.parse(result.choices[0]?.message?.content||"{}");
 if(!isDeck(deck))throw Error("invalid deck");
 // בדיקה שנכשלת היא הערה ליד התוצר, לא שגיאה (lib/studio/checks.ts)
 return NextResponse.json({deck,warnings:deckWarnings(deck,count)});
 }
 if(b.action!=="save"||!isDeck(b.deck))return NextResponse.json({error:"מצגת לא תקינה"},{status:400});
 let project_id=null;
 if(b.projectId){const project=await loadOwnedProject(db,user.id,b.projectId);if(!project)return NextResponse.json({error:"פרויקט לא נמצא"},{status:404});project_id=project.id;}
 const values={title:b.deck.title,slides:b.deck.slides,theme:["light","dark","warm"].includes(b.theme)?b.theme:"light",project_id,updated_at:new Date().toISOString()};
 const q=b.id?db.from("presentations").update(values).eq("id",b.id).eq("user_id",user.id):db.from("presentations").insert({...values,user_id:user.id});
 const {data,error}=await q.select().single();if(error)throw error;return NextResponse.json({presentation:data});
 }catch(err){logAiError("ai","POST /api/presentations",err);return NextResponse.json({error:"פעולת המצגת נכשלה"},{status:500});}
}
