import OpenAI from "openai";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const db = await createSupabaseServerClient();
    const {data:{user}} = await db.auth.getUser();
    if (!user) return NextResponse.json({error:"יש להתחבר לפני יצירה."},{status:401});
    const { prompt, task } = await request.json();

    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000) {
      return NextResponse.json({ error: "יש להזין בקשה." }, { status: 400 });
    }

    if (!process.env.OPENAI_API_KEY) {
      return NextResponse.json(
        { error: "מנוע ה-AI עדיין לא הוגדר. יש להוסיף OPENAI_API_KEY בקובץ הסביבה." },
        { status: 503 }
      );
    }

 const {data:globalAllowed,error:globalError}=await db.rpc("reserve_global_ai");
 if(globalError)throw globalError;
 if(!globalAllowed)return NextResponse.json({error:"מכסת השימוש הכללית נוצלה"},{status:429});
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const response = await openai.chat.completions.create({
      model: process.env.OPENAI_TEXT_MODEL || "gpt-4o-mini",
      max_tokens: 2000,
      messages: [
        { role: "system", content: "אתה CreativeMind AI. השב בעברית. " + (task === "writing" ? "התמקד בכתיבה" : task === "ideas" ? "התמקד בסיעור מוחות" : "סייע ביצירה") },
        { role: "user", content: prompt.trim() }
      ],
      temperature: 0.8
    });

    return NextResponse.json({ text: response.choices[0]?.message?.content ?? "" });
  } catch {
    return NextResponse.json({ error: "אירעה שגיאה בעיבוד הבקשה." }, { status: 500 });
  }
}
