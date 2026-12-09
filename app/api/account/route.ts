import {NextRequest,NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {logAiError} from "@/lib/ai/model";
import {parseAddressForm} from "@/lib/profile/address";

/**
 * פרטי החשבון: שם תצוגה, וצורת הפנייה (שלב 4 במפרט V2) — זכר, נקבה, או לא נבחרה (null). ‏PATCH מעדכן רק את השדות
 * שנשלחו (name חובה, כמו קודם; addressForm רק אם הוא בגוף הבקשה), כדי שבקשה שלא יודעת על השדה החדש לא תמחק אותו.
 */
export async function GET(){try{const db=await createSupabaseServerClient();const {data:{user}}=await db.auth.getUser();if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});const {data,error}=await db.from("profiles").select("display_name,address_form").eq("id",user.id).maybeSingle();if(error)throw error;return NextResponse.json({email:user.email,name:data?.display_name||"",addressForm:parseAddressForm(data?.address_form)??null});}catch(err){logAiError("account","GET /api/account",err);return NextResponse.json({error:"טעינה נכשלה"},{status:500});}}
export async function PATCH(req:NextRequest){try{const db=await createSupabaseServerClient();const {data:{user}}=await db.auth.getUser();if(!user)return NextResponse.json({error:"יש להתחבר"},{status:401});const b=await req.json().catch(()=>null);if(typeof b!=="object"||b===null||Array.isArray(b))return NextResponse.json({error:"בקשה לא תקינה"},{status:400});if(typeof b.name!=="string"||b.name.length>100)return NextResponse.json({error:"שם לא תקין"},{status:400});const row:Record<string,unknown>={id:user.id,display_name:b.name.trim(),updated_at:new Date().toISOString()};if("addressForm" in b){const form=parseAddressForm(b.addressForm);if(form===undefined)return NextResponse.json({error:"צורת פנייה לא תקינה"},{status:400});row.address_form=form;}const {error}=await db.from("profiles").upsert(row);if(error)throw error;return NextResponse.json({ok:true});}catch(err){logAiError("account","PATCH /api/account",err);return NextResponse.json({error:"שמירה נכשלה"},{status:500});}}
