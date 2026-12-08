import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
type Context = { params: Promise<{id:string}> };
export async function PATCH(req:NextRequest, ctx:Context) {
  const db=await createSupabaseServerClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) return NextResponse.json({error:"יש להתחבר"}, {status:401});
  const {id}=await ctx.params;
  const body=await req.json().catch(()=>null);
  if(!body || typeof body!=="object") return NextResponse.json({error:"בקשה לא תקינה"},{status:400});
  const patch:Record<string,string>={updated_at:new Date().toISOString()};
  if(typeof body.title==="string" && body.title.trim()) patch.title=body.title.trim().slice(0,120);
  if(typeof body.description==="string") patch.description=body.description.slice(0,2000);
  if(["active","archived"].includes(body.status)) patch.status=body.status;
  const {data,error}=await db.from("projects").update(patch).eq("id",id).eq("user_id",user.id).select().maybeSingle();
  if(error || !data) return NextResponse.json({error:"לא ניתן לעדכן את הפרויקט"},{status:404});
  return NextResponse.json({project:data});
}
export async function DELETE(_:NextRequest,ctx:Context) {
  const db=await createSupabaseServerClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) return NextResponse.json({error:"יש להתחבר"},{status:401});
  const {id}=await ctx.params;
  const {error}=await db.from("projects").update({status:"deleted",updated_at:new Date().toISOString()}).eq("id",id).eq("user_id",user.id);
  return NextResponse.json(error?{error:"המחיקה נכשלה"}:{ok:true},{status:error?500:200});
}
