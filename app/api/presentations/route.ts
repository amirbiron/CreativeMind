import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import OpenAI from "openai";
import {logAiError,textRequest} from "@/lib/ai/model";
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
 const {data:allowed,error}=await db.rpc("reserve_presentation_generation");
 if(error)throw error;if(!allowed)return NextResponse.json({error:"מכסת יצירת המצגות נוצלה"},{status:429});
 const {data:globalAllowed,error:globalError}=await db.rpc("reserve_global_ai");
 if(globalError)throw globalError;
 if(!globalAllowed)return NextResponse.json({error:"מכסת השימוש הכללית נוצלה"},{status:429});
 const ai=new OpenAI({apiKey:process.env.OPENAI_API_KEY});
 const result=await ai.chat.completions.create({...textRequest(4000),response_format:{type:"json_object"},messages:[{role:"system",content:'צור מצגת בעברית. החזר JSON בלבד במבנה {"title":"כותרת","slides":[{"title":"כותרת שקופית","bullets":["נקודה קצרה"],"notes":"הערות מרצה"}]}. עד 5 נקודות קצרות בכל שקופית.'},{role:"user",content:JSON.stringify({topic,count,audience:String(b.audience||"").slice(0,300)})}]});
 const deck=JSON.parse(result.choices[0]?.message?.content||"{}");
 if(!valid(deck))throw Error("invalid deck");
 return NextResponse.json({deck});
 }
 if(b.action!=="save"||!valid(b.deck))return NextResponse.json({error:"מצגת לא תקינה"},{status:400});
 let project_id=null;
 if(b.projectId){const {data}=await db.from("projects").select("id").eq("id",b.projectId).eq("user_id",user.id).neq("status","deleted").maybeSingle();if(!data)return NextResponse.json({error:"פרויקט לא נמצא"},{status:404});project_id=data.id;}
 const values={title:b.deck.title,slides:b.deck.slides,theme:["light","dark","warm"].includes(b.theme)?b.theme:"light",project_id,updated_at:new Date().toISOString()};
 const q=b.id?db.from("presentations").update(values).eq("id",b.id).eq("user_id",user.id):db.from("presentations").insert({...values,user_id:user.id});
 const {data,error}=await q.select().single();if(error)throw error;return NextResponse.json({presentation:data});
 }catch(err){logAiError("ai","POST /api/presentations",err);return NextResponse.json({error:"פעולת המצגת נכשלה"},{status:500});}
}
// המבנה של מצגת, כפי שה-AI מחזיר אותה וכפי שהיא נשמרת במסד
type Slide={title:string;bullets:string[];notes:string};
type Deck={title:string;slides:Slide[]};

// אובייקט כלשהו (לא null) שאפשר לקרוא ממנו שדות לפי שם
function isRecord(v:unknown):v is Record<string,unknown>{
 return typeof v==="object"&&v!==null;
}

function isSlide(s:unknown):s is Slide{
 if(!isRecord(s))return false;
 const {title,bullets,notes}=s;
 return typeof title==="string"&&title.length<=200
  &&Array.isArray(bullets)&&bullets.length<=8&&bullets.every(x=>typeof x==="string"&&x.length<=500)
  &&typeof notes==="string"&&notes.length<=3000;
}

// בודקת שהנתונים (מה-AI או מהדפדפן) הם מצגת תקינה; אחרי בדיקה מוצלחת TypeScript יודע שזה Deck
function valid(d:unknown):d is Deck{
 if(!isRecord(d))return false;
 const {title,slides}=d;
 return typeof title==="string"&&title.trim().length>0&&title.length<=200
  &&Array.isArray(slides)&&slides.length>=1&&slides.length<=30&&slides.every(isSlide);
}
