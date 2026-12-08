import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
export const runtime="nodejs";
export async function GET(){
 try{
 const db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 const {data,error}=await db.from("assets").select("id,file_name,storage_path,metadata,project_id,created_at").eq("user_id",user.id).eq("asset_type","image").order("created_at",{ascending:false}).limit(100);
 if(error)throw error;
 const images=await Promise.all((data||[]).map(async a=>{const {data:s}=await db.storage.from("creative-assets").createSignedUrl(a.storage_path,3600);return {...a,url:s?.signedUrl||null};}));
 return NextResponse.json({images});
 }catch{return NextResponse.json({error:"טעינת הגלריה נכשלה"},{status:500});}
}
export async function POST(req:NextRequest){
 try{
 const db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"מפתח AI חסר"},{status:503});
 const body=await req.json();
 const prompt=typeof body.prompt==="string"?body.prompt.trim():"";
 const styles:Record<string,string>={natural:"טבעי",photo:"צילום מציאותי",illustration:"איור",minimal:"מינימליסטי",watercolor:"צבעי מים"};
 const style=Object.hasOwnProperty.call(styles,body.style)?body.style:"natural";
 const sizes:Record<string,string>={square:"1024x1024",landscape:"1536x1024",portrait:"1024x1536"};
 const size=sizes[body.ratio]||sizes.square;
 if(!prompt||prompt.length>4000)return NextResponse.json({error:"יש להזין תיאור עד 4000 תווים"},{status:400});
 let projectId=null;
 if(body.projectId){
 const {data}=await db.from("projects").select("id").eq("id",body.projectId).eq("user_id",user.id).neq("status","deleted").maybeSingle();
 if(!data)return NextResponse.json({error:"הפרויקט לא נמצא"},{status:404});
 projectId=data.id;
 }
 const {data:allowed,error:quotaError}=await db.rpc("reserve_image_generation");
 if(quotaError)throw quotaError;
 if(!allowed)return NextResponse.json({error:"מכסת התמונות היומית נוצלה או שקיימת יצירה פעילה. נסו שוב מאוחר יותר."},{status:429});
 const {data:globalAllowed,error:globalError}=await db.rpc("reserve_global_ai");
 if(globalError)throw globalError;
 if(!globalAllowed)return NextResponse.json({error:"מכסת השימוש הכללית נוצלה"},{status:429});
 const response=await fetch("https://api.openai.com/v1/images/generations",{method:"POST",headers:{Authorization:"Bearer "+process.env.OPENAI_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({model:process.env.OPENAI_IMAGE_MODEL||"gpt-image-1",prompt:prompt+"\nסגנון: "+styles[style],size,n:1,quality:"medium"}),signal:AbortSignal.timeout(180000)});
 if(!response.ok)return NextResponse.json({error:"שירות יצירת התמונות לא הצליח להשלים את הבקשה"},{status:502});
 const result=await response.json();
 const encoded=result.data?.[0]?.b64_json;
 if(typeof encoded!=="string")throw Error("missing image");
 const name=crypto.randomUUID()+".png";
 const path=user.id+"/"+name;
 const {error:uploadError}=await db.storage.from("creative-assets").upload(path,Buffer.from(encoded,"base64"),{contentType:"image/png",upsert:false});
 if(uploadError)throw uploadError;
 const {error:insertError}=await db.from("assets").insert({user_id:user.id,project_id:projectId,asset_type:"image",storage_path:path,file_name:name,mime_type:"image/png",metadata:{prompt,style,ratio:body.ratio||"square",size}});
 if(insertError){await db.storage.from("creative-assets").remove([path]);throw insertError;}
 return NextResponse.json({ok:true});
 }catch{return NextResponse.json({error:"יצירת התמונה או שמירתה נכשלה"},{status:500});}
}
