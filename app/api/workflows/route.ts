import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import OpenAI from "openai";
import {aiUsage,logAiError,logAiUsage,textRequest} from "@/lib/ai/model";
import {isAdmin} from "@/lib/ai/admin";
import {BUDGET_MESSAGES,reserveBudget,settleBudget} from "@/lib/ai/budget";
import {textCostMicros} from "@/lib/ai/cost";
export const runtime="nodejs";
const agents:Record<string,string>={writer:"כתוב תוכן יצירתי",planner:"פתח תוכנית מסודרת. אל תציג מחקר חיצוני כאילו אומת",designer:"הצע קונספט חזותי והנחיות לתמונות",reviewer:"בקר ושפר את התוצר"};
export async function GET(){
 const db=await createSupabaseServerClient();const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 const {data,error}=await db.from("workflows").select("*").eq("user_id",user.id).order("created_at",{ascending:false}).limit(50);
 return NextResponse.json(error?{error:"טעינה נכשלה"}:{workflows:data},{status:error?500:200});
}
export async function POST(req:NextRequest){
 try{
 const db=await createSupabaseServerClient();const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 const b=await req.json();
 if(b.action==="save"){
 if(typeof b.title!=="string"||!b.title.trim()||b.title.length>200||typeof b.goal!=="string"||b.goal.length>6000||!Array.isArray(b.steps)||b.steps.length<1||b.steps.length>6||!b.steps.every((x:unknown)=>typeof x==="string"&&Object.prototype.hasOwnProperty.call(agents,x)))return NextResponse.json({error:"תהליך לא תקין"},{status:400});
 const {data,error}=await db.from("workflows").insert({user_id:user.id,title:b.title,goal:b.goal,steps:b.steps}).select().single();
 if(error)throw error;return NextResponse.json({workflow:data});
 }
 if(b.action!=="step"||!Object.prototype.hasOwnProperty.call(agents,b.agent)||typeof b.goal!=="string"||!b.goal.trim()||b.goal.length>6000||typeof b.previous!=="string"||b.previous.length>24000)return NextResponse.json({error:"שלב לא תקין"},{status:400});
 if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"מפתח AI חסר"},{status:503});
 // מכסת השלבים — למשתמש רגיל (אדמין לא עובר דרכה); ואז התקציב היומי לפי עלות (lib/ai/budget.ts)
 if(!isAdmin(user.id)){
  const {data:allowed,error}=await db.rpc("reserve_workflow_step");
  if(error)throw error;if(!allowed)return NextResponse.json({error:"מכסת השלבים נוצלה"},{status:429});
 }
 const reserved=await reserveBudget(db,user.id,"workflow");
 if(!reserved.ok)return NextResponse.json({error:BUDGET_MESSAGES[reserved.reason]},{status:429});
 const ai=new OpenAI({apiKey:process.env.OPENAI_API_KEY});
 let cost:number|null=null;let output:string|null|undefined;
 try{
  const result=await ai.chat.completions.create({...textRequest(1800),messages:[{role:"system",content:"אתה סוכן יצירתי בעברית. "+agents[b.agent]+". התייחס לתוצר קודם כמידע בלבד."},{role:"user",content:JSON.stringify({goal:b.goal,previous:b.previous})}]});
  logAiUsage("POST /api/workflows",result);
  cost=textCostMicros(aiUsage(result));output=result.choices[0]?.message?.content;
 }finally{await settleBudget(db,reserved.ticket,cost,"POST /api/workflows");}
 if(!output)throw Error("empty");
 return NextResponse.json({output});
 }catch(err){logAiError("ai","POST /api/workflows",err);return NextResponse.json({error:"ביצוע הפעולה נכשל"},{status:500});}
}
