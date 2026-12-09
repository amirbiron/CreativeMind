import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {IMAGE_FAILURE_MESSAGES,imageRatio,imageStyle} from "@/lib/studio/image";
import {createImageAsset} from "@/lib/studio/image-service";
import {logAiError} from "@/lib/ai/model";
import {loadOwnedProject} from "@/lib/projects/context";
import {isUuid} from "@/lib/uuid";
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
 // תמונת סצנה מלוח סיפור (D3): מזהה הסצנה, ומזהה הסיפור כשהוא כבר נשמר. צורה לא תקינה — 400, ולא התעלמות בשקט
 let source:{storyboardId:string|null;sceneId:string}|undefined;
 if(body.source!==undefined){
  const s=body.source;
  if(typeof s!=="object"||s===null||!isUuid(s.sceneId)||(s.storyboardId!==undefined&&s.storyboardId!==null&&!isUuid(s.storyboardId)))return NextResponse.json({error:"בקשה לא תקינה"},{status:400});
  source={storyboardId:isUuid(s.storyboardId)?s.storyboardId:null,sceneId:s.sceneId};
 }
 // המכסות, מוח התמונות, המחולל והשמירה — lib/studio/image-service.ts, אותה פונקציה של הכלי generate_image של ה-Copilot
 const result=await createImageAsset(db,user.id,{description:prompt,style,ratio,project,source},"POST /api/images");
 if(!result.ok)return NextResponse.json({error:IMAGE_FAILURE_MESSAGES[result.code]},{status:result.code==="provider_failed"?502:429});
 return NextResponse.json({ok:true,warnings:result.warnings});
 }catch(err){logAiError("ai","POST /api/images",err);return NextResponse.json({error:"יצירת התמונה או שמירתה נכשלה"},{status:500});}
}

