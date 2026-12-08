import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import OpenAI from "openai";
import {logAiError,textRequest} from "@/lib/ai/model";
export const runtime="nodejs";
type Scene={title:string;description:string;dialogue:string;visual:string};
type Story={title:string;characters:string;scenes:Scene[]};
function valid(v:unknown):v is Story{
 if(!v||typeof v!=="object")return false;
 const s=v as Story;
 return typeof s.title==="string"&&s.title.trim().length>0&&s.title.length<=200&&typeof s.characters==="string"&&s.characters.length<=8000&&Array.isArray(s.scenes)&&s.scenes.length>0&&s.scenes.length<=24&&s.scenes.every(x=>x&&["title","description","dialogue","visual"].every(k=>typeof x[k as keyof Scene]==="string"&&x[k as keyof Scene].length<=4000));
}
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
 const {data:allowed,error}=await db.rpc("reserve_story_generation");
 if(error)throw error;if(!allowed)return NextResponse.json({error:"מכסת יצירת הסיפורים נוצלה"},{status:429});
 const {data:globalAllowed,error:globalError}=await db.rpc("reserve_global_ai");
 if(globalError)throw globalError;
 if(!globalAllowed)return NextResponse.json({error:"מכסת השימוש הכללית נוצלה"},{status:429});
 const ai=new OpenAI({apiKey:process.env.OPENAI_API_KEY});
 const result=await ai.chat.completions.create({...textRequest(5000),response_format:{type:"json_object"},messages:[{role:"system",content:'כתוב בעברית לוח סיפור עקבי. החזר JSON בלבד: {"title":"שם","characters":"תיאור דמויות עקבי","scenes":[{"title":"שם סצנה","description":"פעולה ומיקום","dialogue":"דיאלוג","visual":"הנחיה עצמאית ליצירת תמונה הכוללת מראה דמויות, תאורה וקומפוזיציה"}]}. שמור על רצף ועל מספר הסצנות המבוקש.'},{role:"user",content:JSON.stringify({idea,count,genre:String(b.genre||"").slice(0,100)})}]});
 const story=JSON.parse(result.choices[0]?.message?.content||"{}");if(!valid(story))throw Error("invalid story");return NextResponse.json({story});
 }
 if(b.action==="delete"){const {error}=await db.from("storyboards").delete().eq("id",b.id).eq("user_id",user.id);if(error)throw error;return NextResponse.json({ok:true});}
 if(b.action!=="save"||!valid(b.story))return NextResponse.json({error:"סיפור לא תקין"},{status:400});
 let project_id=null;
 if(b.projectId){const {data}=await db.from("projects").select("id").eq("id",b.projectId).eq("user_id",user.id).neq("status","deleted").maybeSingle();if(!data)return NextResponse.json({error:"פרויקט לא נמצא"},{status:404});project_id=data.id;}
 const values={...b.story,project_id,updated_at:new Date().toISOString()};
 const safe={title:values.title,characters:values.characters,scenes:values.scenes,project_id,updated_at:values.updated_at};
 const q=b.id?db.from("storyboards").update(safe).eq("id",b.id).eq("user_id",user.id):db.from("storyboards").insert({...safe,user_id:user.id});
 const {data,error}=await q.select().single();if(error)throw error;return NextResponse.json({story:data});
 }catch(err){logAiError("ai","POST /api/storyboards",err);return NextResponse.json({error:"פעולת הסיפור נכשלה"},{status:500});}
}
