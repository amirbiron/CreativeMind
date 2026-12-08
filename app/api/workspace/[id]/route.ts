import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import OpenAI from "openai";
type Ctx={params:Promise<{id:string}>};
async function context(ctx:Ctx){
 const db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)return null;
 const {id}=await ctx.params;
 const {data:project}=await db.from("projects").select("id,title,description").eq("id",id).eq("user_id",user.id).neq("status","deleted").maybeSingle();
 return project?{db,user,project}:null;
}
export async function GET(_:NextRequest,ctx:Ctx){
 try{
 const c=await context(ctx);if(!c)return NextResponse.json({error:"אין גישה לפרויקט"},{status:403});
 const {data,error}=await c.db.from("conversations").select("id,title,created_at").eq("project_id",c.project.id).eq("user_id",c.user.id).order("created_at",{ascending:false});
 if(error)throw error;
 return NextResponse.json({project:c.project,conversations:data});
 }catch{return NextResponse.json({error:"טעינת הפרויקט נכשלה"},{status:500});}
}
export async function POST(req:NextRequest,ctx:Ctx){
 try{
 const c=await context(ctx);if(!c)return NextResponse.json({error:"אין גישה לפרויקט"},{status:403});
 const body=await req.json();
 const {db,user,project}=c;
 if(body.action==="new"){
 const {data,error}=await db.from("conversations").insert({user_id:user.id,project_id:project.id,title:"שיחה חדשה"}).select("id,title").single();
 if(error)throw error;return NextResponse.json({conversation:data});
 }
 const {data:conv}=await db.from("conversations").select("id").eq("id",body.conversationId).eq("project_id",project.id).eq("user_id",user.id).maybeSingle();
 if(!conv)return NextResponse.json({error:"השיחה לא נמצאה"},{status:404});
 if(body.action==="load"){
 const {data,error}=await db.from("messages").select("id,role,content,created_at").eq("conversation_id",conv.id).order("created_at").limit(500);
 if(error)throw error;return NextResponse.json({messages:data});
 }
 if(body.action!=="send"||typeof body.prompt!=="string"||!body.prompt.trim()||body.prompt.length>12000)return NextResponse.json({error:"בקשה לא תקינה"},{status:400});
 if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"מפתח AI חסר"},{status:503});
 const {data:history,error:historyError}=await db.from("messages").select("role,content").eq("conversation_id",conv.id).in("role",["user","assistant"]).order("created_at",{ascending:false}).limit(20);
 if(historyError)throw historyError;
 const prompt=body.prompt.trim();
 const {data:globalAllowed,error:globalError}=await db.rpc("reserve_global_ai");
 if(globalError)throw globalError;
 if(!globalAllowed)return NextResponse.json({error:"מכסת השימוש הכללית נוצלה"},{status:429});
 const ai=new OpenAI({apiKey:process.env.OPENAI_API_KEY});
 const result=await ai.chat.completions.create({model:process.env.OPENAI_TEXT_MODEL||"gpt-4o-mini",messages:[{role:"system",content:"אתה עוזר יצירתי בעברית. הקשר הפרויקט: "+JSON.stringify(project)},...(history||[]).reverse().map(m=>({role:m.role as "user"|"assistant",content:String(m.content).slice(0,12000)})),{role:"user",content:prompt}],max_tokens:2000});
 const answer=result.choices[0]?.message?.content;
 if(!answer)throw Error("empty response");
 const {data:messages,error}=await db.from("messages").insert([{conversation_id:conv.id,role:"user",content:prompt},{conversation_id:conv.id,role:"assistant",content:answer}]).select("id,role,content,created_at");
 if(error)throw error;
 if(!history?.length)await db.from("conversations").update({title:prompt.slice(0,80)}).eq("id",conv.id);
 return NextResponse.json({messages});
 }catch{return NextResponse.json({error:"הפעולה נכשלה. נסו שוב."},{status:500});}
}
