import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import OpenAI from "openai";
import type {SupabaseClient} from "@supabase/supabase-js";
import {fallbackImagePrompt,imageGenerationBody,imageGenerationsUrl,imageModel,imageProviderProfile,imageRatio,imageStyle,type ImageRatio,type ImageStyle} from "@/lib/studio/image";
import {IMAGE_FALLBACK_NOTE,engineerImagePrompt} from "@/lib/studio/image-prompt";
import {logAiError} from "@/lib/ai/model";
import {loadOwnedProject,projectForModel,type ProjectContext} from "@/lib/projects/context";
import {briefOrEmpty} from "@/lib/projects/brief-db";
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
/**
 * יצירת תמונה. משלב 5 עוברת כל בקשה — גם תמונת סצנה מלוח סיפור — דרך מוח התמונות (lib/studio/image-prompt.ts): מודל
 * הטקסט הופך את התיאור להנחיה באנגלית לפי פרופיל הספק, וההנחיה נשמרת עם התמונה (metadata.engineered_prompt). התיאור
 * המקורי נשמר כמו קודם ב-metadata.prompt: עליו נשענים "שימוש חוזר בהנחיה" בגלריה, וההתאמה בין סצנה לתמונה שלה בלוח הסיפור.
 *
 * כשהמוח נכשל (שגיאה, תשובה לא תקינה, הנחיה ארוכה מהתקרה של הספק, או מודל תמונות בלי פרופיל) — התמונה נוצרת מהתיאור
 * המקורי, כמו לפני שלב 5, והתשובה כוללת הערה (warnings). המכסה של התמונה כבר נוצלה בשלב הזה, ולכן לא מפילים את הבקשה.
 */
export async function POST(req:NextRequest){
 try{
 const db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});
 if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"מפתח AI חסר"},{status:503});
 const body=await req.json();
 const prompt=typeof body.prompt==="string"?body.prompt.trim():"";
 // הסגנון, היחס וגוף הבקשה לספק — lib/studio/image.ts, אותו מקור שה-runner של ערכת הבדיקות בונה ממנו
 const style=imageStyle(body.style);
 const ratio=imageRatio(body.ratio);
 if(!prompt||prompt.length>4000)return NextResponse.json({error:"יש להזין תיאור עד 4000 תווים"},{status:400});
 // הבעלות (user_id, ולא מחוק) והמזהה נבדקים ב-loadOwnedProject — אותה פונקציה של שאר הסטודיו. הכותרת והתיאור נשלחים למוח
 const project=body.projectId?await loadOwnedProject(db,user.id,body.projectId):null;
 if(body.projectId&&!project)return NextResponse.json({error:"הפרויקט לא נמצא"},{status:404});
 const {data:allowed,error:quotaError}=await db.rpc("reserve_image_generation");
 if(quotaError)throw quotaError;
 if(!allowed)return NextResponse.json({error:"מכסת התמונות היומית נוצלה או שקיימת יצירה פעילה. נסו שוב מאוחר יותר."},{status:429});
 const {data:globalAllowed,error:globalError}=await db.rpc("reserve_global_ai");
 if(globalError)throw globalError;
 if(!globalAllowed)return NextResponse.json({error:"מכסת השימוש הכללית נוצלה"},{status:429});
 const ai=new OpenAI({apiKey:process.env.OPENAI_API_KEY});
 const engineered=await engineeredPrompt(ai,db,user.id,{description:prompt,style,ratio,project});
 const warnings=engineered?[]:[IMAGE_FALLBACK_NOTE];
 const request=imageGenerationBody({prompt:engineered??fallbackImagePrompt(prompt,style),ratio});
 // אותו שרת של המוח (ai.baseURL), כדי ש-OPENAI_BASE_URL יחול גם כאן (lib/studio/image.ts, imageGenerationsUrl)
 const response=await fetch(imageGenerationsUrl(ai.baseURL),{method:"POST",headers:{Authorization:"Bearer "+process.env.OPENAI_API_KEY,"Content-Type":"application/json"},body:JSON.stringify(request),signal:AbortSignal.timeout(180000)});
 if(!response.ok)return NextResponse.json({error:"שירות יצירת התמונות לא הצליח להשלים את הבקשה"},{status:502});
 const result=await response.json();
 const encoded=result.data?.[0]?.b64_json;
 if(typeof encoded!=="string")throw Error("missing image");
 const name=crypto.randomUUID()+".png";
 const path=user.id+"/"+name;
 const {error:uploadError}=await db.storage.from("creative-assets").upload(path,Buffer.from(encoded,"base64"),{contentType:"image/png",upsert:false});
 if(uploadError)throw uploadError;
 const metadata={prompt,style,ratio,size:request.size,...(engineered?{engineered_prompt:engineered}:{})};
 const {error:insertError}=await db.from("assets").insert({user_id:user.id,project_id:project?.id??null,asset_type:"image",storage_path:path,file_name:name,mime_type:"image/png",metadata});
 if(insertError){await db.storage.from("creative-assets").remove([path]);throw insertError;}
 return NextResponse.json({ok:true,warnings});
 }catch(err){logAiError("ai","POST /api/images",err);return NextResponse.json({error:"יצירת התמונה או שמירתה נכשלה"},{status:500});}
}

/**
 * ההנחיה של מוח התמונות, או null כשצריך לחזור לתיאור המקורי. כל סיבה לחזרה נרשמת בלוג — בלי התיאור ובלי ההנחיה (K7) —
 * כי בלי זה הכשל נראה למשתמש רק כהערה, ואין ממנו עקבות בשרת.
 */
async function engineeredPrompt(ai:OpenAI,db:SupabaseClient,userId:string,input:{description:string;style:ImageStyle;ratio:ImageRatio;project:ProjectContext|null}):Promise<string|null>{
 const model=imageModel();
 const profile=imageProviderProfile(model);
 if(!profile){console.error(`[ai] POST /api/images: אין פרופיל ספק למודל ${model} — התמונה נוצרת מהתיאור המקורי`);return null;}
 // הפרויקט עם הבריף; כשל בקריאת הבריף נרשם בלוג, והמוח עובד בלעדיו (briefOrEmpty)
 const project=input.project&&projectForModel(input.project,await briefOrEmpty(db,userId,input.project.id,err=>logAiError("brief","POST /api/images",err)));
 const result=await engineerImagePrompt(ai,{description:input.description,style:input.style,ratio:input.ratio,project,model,profile},"POST /api/images (engineer)",err=>logAiError("ai","POST /api/images (engineer)",err));
 if(!result.ok){console.error(`[ai] POST /api/images: ההנחיה של המוח לא התקבלה (${result.reason}) — התמונה נוצרת מהתיאור המקורי`);return null;}
 return result.prompt;
}
