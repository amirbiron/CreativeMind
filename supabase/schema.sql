-- CreativeMind AI: initial database schema
-- Run this script in Supabase SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title varchar(120) not null,
  description text not null default '',
  project_type text not null default 'general'
    check (project_type in ('general','writing','image','ideas','presentation','storyboard')),
  status text not null default 'active'
    check (status in ('active','archived','deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- D11 (docs/connected-architecture.md): בדיקה אחת של "הפרויקט הזה של הקורא", שכל מדיניות RLS קוראת לה במקום לכתוב את
-- התנאי בעצמה. היום היא בודקת בעלות בלבד; כשיגיע שיתוף פרויקטים ישתנה רק הגוף שלה. p_include_deleted שומר על ההתנהגות של
-- התנאים שהיא החליפה: בטבלאות התוכן פרויקט שנמחק (status='deleted') עדיין נחשב של המשתמש, ובהצעות (action_proposals) לא.
-- security definer, כדי שהבדיקה לא תהיה תלויה ב-RLS של projects; search_path ריק ושמות מלאים; ב-schema private, שלא חשוף ב-API.
-- EXECUTE גם ל-anon: המדיניות חלות על public (כולל anon), ובלי ההרשאה ניסיון כתיבה של אורח היה נכשל בשגיאת הרשאה על הפונקציה
-- במקום בדחייה של RLS. לאורח auth.uid() הוא null, ולכן התשובה תמיד false.
create schema if not exists private;
grant usage on schema private to anon, authenticated;
create or replace function private.can_access_project(p_project_id uuid, p_include_deleted boolean default true)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.projects pr
  where pr.id = p_project_id and pr.user_id = (select auth.uid()) and (p_include_deleted or pr.status <> 'deleted'));
$$;
revoke all on function private.can_access_project(uuid, boolean) from public;
grant execute on function private.can_access_project(uuid, boolean) to anon, authenticated;

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title varchar(160) not null default 'שיחה חדשה',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null,
  model text,
  created_at timestamptz not null default now()
);

create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  asset_type text not null check (asset_type in ('image','document','presentation','other')),
  storage_path text not null,
  file_name text not null,
  mime_type text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  task text not null,
  provider text,
  model text,
  prompt text not null,
  status text not null default 'completed' check (status in ('queued','processing','completed','failed')),
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists projects_user_updated_idx on public.projects(user_id, updated_at desc);
create index if not exists conversations_user_updated_idx on public.conversations(user_id, updated_at desc);
create index if not exists messages_conversation_created_idx on public.messages(conversation_id, created_at);
create index if not exists assets_user_created_idx on public.assets(user_id, created_at desc);
create index if not exists generations_user_created_idx on public.generations(user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.assets enable row level security;
alter table public.generations enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile" on public.profiles for select using (auth.uid() = id);
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile" on public.profiles for insert with check (auth.uid() = id);

drop policy if exists "Users manage own projects" on public.projects;
create policy "Users manage own projects" on public.projects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own conversations" on public.conversations;
create policy "Users manage own conversations" on public.conversations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users access messages in own conversations" on public.messages;
create policy "Users access messages in own conversations" on public.messages for all
using (exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()))
with check (exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()));

drop policy if exists "Users manage own assets" on public.assets;
create policy "Users manage own assets" on public.assets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own generations" on public.generations;
create policy "Users manage own generations" on public.generations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Create a profile automatically whenever a new Auth user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Private bucket for generated assets. Storage policies restrict access to each user's folder.
insert into storage.buckets (id, name, public, file_size_limit)
values ('creative-assets', 'creative-assets', false, 20971520)
on conflict (id) do nothing;

drop policy if exists "Users read own creative assets" on storage.objects;
create policy "Users read own creative assets" on storage.objects for select
using (bucket_id = 'creative-assets' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users upload own creative assets" on storage.objects;
create policy "Users upload own creative assets" on storage.objects for insert
with check (bucket_id = 'creative-assets' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users update own creative assets" on storage.objects;
create policy "Users update own creative assets" on storage.objects for update
using (bucket_id = 'creative-assets' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'creative-assets' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users delete own creative assets" on storage.objects;
create policy "Users delete own creative assets" on storage.objects for delete
using (bucket_id = 'creative-assets' and (storage.foldername(name))[1] = auth.uid()::text);

-- Phase 4: ensure conversation project belongs to the same user.
drop policy if exists "Users manage own conversations" on public.conversations;
create policy "Users manage own conversations" on public.conversations for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id and (project_id is null or private.can_access_project(project_id)));

-- Phase 5: server-controlled quota reservations; clients cannot modify counters.
create table if not exists public.image_quota_events (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table public.image_quota_events enable row level security;
revoke all on public.image_quota_events from anon, authenticated;
create index if not exists image_quota_user_time on public.image_quota_events(user_id,created_at);
create or replace function public.reserve_image_generation()
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
 if uid is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,0));
 if (select count(*) from public.image_quota_events where user_id=uid and created_at>now()-interval '24 hours')>=5
 or exists(select 1 from public.image_quota_events where user_id=uid and created_at>now()-interval '3 minutes') then return false; end if;
 insert into public.image_quota_events(user_id) values(uid);
 return true;
end; $$;
revoke all on function public.reserve_image_generation() from public, anon;
grant execute on function public.reserve_image_generation() to authenticated;

-- Phase 7: presentation studio
create table if not exists public.presentations (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid references public.projects(id) on delete set null,
 title text not null, slides jsonb not null default '[]', theme text not null default 'light',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
-- D3 (Context Manifest): מה שנשלח למודל כהקשר כשהתוצר נוצר — בריף, מסמך מקור (מזהה, גרסה, hash של מה שנשלח, שמות חלקים; בלי
-- תוכן). נכתב ביצירה בלבד: הסטודיו שולח אותו בשמירה הראשונה אחרי יצירה (השרת בודק צורה ובעלות — lib/provenance/build.ts), והריצה
-- שומרת אותו כשהיא יוצרת את המצגת (finish_workflow_step). null — נוצר לפני D3, או בלי יצירה של AI. בלי UPDATE גורף על שורות קיימות.
-- ה-coalesce בבדיקה: שדה חסר נותן NULL, ו-CHECK מקבל NULL כעובר — בלעדיו {"v":1} בלי entries היה נשמר
alter table public.presentations add column if not exists source_manifest jsonb;
alter table public.presentations drop constraint if exists presentations_source_manifest_check;
alter table public.presentations add constraint presentations_source_manifest_check
 check (source_manifest is null or (jsonb_typeof(source_manifest) = 'object'
  and coalesce(source_manifest->>'v' = '1', false) and coalesce(jsonb_typeof(source_manifest->'entries') = 'array', false)));
alter table public.presentations enable row level security;
drop policy if exists "Own presentations" on public.presentations;
create policy "Own presentations" on public.presentations for all using(auth.uid()=user_id)
with check(auth.uid()=user_id and (project_id is null or private.can_access_project(project_id)));
-- Presentation Studio V2, שלב 1 (docs/presentation-studio-v2.md): מונה שמירות, ועמודות לתוכן ולעיצוב של V2.
-- revision מושווה בתוך save_presentation תחת נעילת שורה, כמו documents.revision ו-save_document: לשונית או מכשיר עם עותק ישן לא דורסים
-- מצגת שנשמרה אחריהם. כל כתיבה למצגת קיימת מקדמת אותו — גם סבב התיקון של ריצה (finish_workflow_step) — אחרת עורך שפתוח על הגרסה
-- שלפני התיקון היה דורס אותו בלי התנגשות.
-- outline — השדות של המצגת כולה ב-DeckOutline v2 (מחשבת המפתח, המבנה, חי או לקריאה, ההנחות; lib/studio/deck-outline.ts).
-- design — העיצוב, נפרד מהתוכן: הכיוון האמנותי, ה-HTML וה-CSS של כל שקופית, וה-hash של התוכן שהעיצוב נבנה עליו. שניהם null עד
-- שהיצירה של V2 כותבת אותם (שלב 2).
alter table public.presentations add column if not exists revision integer not null default 1;
alter table public.presentations add column if not exists outline jsonb;
alter table public.presentations add column if not exists design jsonb;
alter table public.presentations drop constraint if exists presentations_outline_check;
alter table public.presentations add constraint presentations_outline_check check (outline is null or jsonb_typeof(outline) = 'object');
alter table public.presentations drop constraint if exists presentations_design_check;
alter table public.presentations add constraint presentations_design_check check (design is null or jsonb_typeof(design) = 'object');

-- שומר מצגת קיימת רק אם הקורא ראה את הגרסה העדכנית (p_base_revision = revision), באותה צורה כמו save_document: נעילת שורה, השוואה,
-- עדכון וקידום המונה, בטרנזקציה אחת. כל השדות מוחלפים במה שנשלח. source_manifest לא כאן: הוא נכתב רק כשהמצגת נוצרת (D3, למעלה).
-- מחזיר null כשהמצגת לא של הקורא, {conflict:true, revision} כשהמונה כבר התקדם, ו-{conflict:false, revision, updated_at} אחרי שמירה.
-- "is distinct from" ולא "<>": מונה בסיס null היה נותן NULL בהשוואה, וה-if היה ממשיך לשמירה בלי בדיקה.
-- בלי security definer: ה-RLS של הטבלה חל גם כאן, כולל הבדיקה שהפרויקט נגיש לקורא (private.can_access_project).
create or replace function public.save_presentation(
 p_presentation_id uuid, p_base_revision integer, p_title text, p_slides jsonb, p_theme text, p_project_id uuid,
 p_outline jsonb default null, p_design jsonb default null)
returns jsonb language plpgsql set search_path='' as $$
declare uid uuid := auth.uid(); cur public.presentations%rowtype;
begin
 if uid is null then return null; end if;
 select * into cur from public.presentations where id=p_presentation_id and user_id=uid for update;
 if not found then return null; end if;
 if cur.revision is distinct from p_base_revision then
  return jsonb_build_object('conflict', true, 'revision', cur.revision);
 end if;
 update public.presentations set title=p_title, slides=p_slides, theme=p_theme, project_id=p_project_id,
   outline=p_outline, design=p_design, revision=cur.revision+1, updated_at=now()
 where id=cur.id returning * into cur;
 return jsonb_build_object('conflict', false, 'revision', cur.revision, 'updated_at', cur.updated_at);
end; $$;
revoke all on function public.save_presentation(uuid, integer, text, jsonb, text, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_presentation(uuid, integer, text, jsonb, text, uuid, jsonb, jsonb) to authenticated;
create table if not exists public.presentation_quota_events (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now()
);
alter table public.presentation_quota_events enable row level security;
revoke all on public.presentation_quota_events from anon, authenticated;
create or replace function public.reserve_presentation_generation() returns boolean
language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
 if uid is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,7));
 if (select count(*) from public.presentation_quota_events where user_id=uid and created_at>now()-interval '24 hours')>=10 then return false; end if;
 insert into public.presentation_quota_events(user_id) values(uid); return true;
end; $$;
revoke all on function public.reserve_presentation_generation() from public, anon;
grant execute on function public.reserve_presentation_generation() to authenticated;

-- Phase 8
create table if not exists public.storyboards (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid references public.projects(id) on delete set null,
 title text not null, characters text not null default '', scenes jsonb not null default '[]',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
-- D3 — כמו במצגות (למעלה)
alter table public.storyboards add column if not exists source_manifest jsonb;
alter table public.storyboards drop constraint if exists storyboards_source_manifest_check;
alter table public.storyboards add constraint storyboards_source_manifest_check
 check (source_manifest is null or (jsonb_typeof(source_manifest) = 'object'
  and coalesce(source_manifest->>'v' = '1', false) and coalesce(jsonb_typeof(source_manifest->'entries') = 'array', false)));
alter table public.storyboards enable row level security;
drop policy if exists "Own storyboards" on public.storyboards;
create policy "Own storyboards" on public.storyboards for all using(auth.uid()=user_id)
with check(auth.uid()=user_id and (project_id is null or private.can_access_project(project_id)));
create table if not exists public.story_quota_events (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now()
);
alter table public.story_quota_events enable row level security;
revoke all on public.story_quota_events from anon, authenticated;
create or replace function public.reserve_story_generation() returns boolean
language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
 if uid is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,8));
 if (select count(*) from public.story_quota_events where user_id=uid and created_at>now()-interval '24 hours')>=10 then return false; end if;
 insert into public.story_quota_events(user_id) values(uid); return true;
end; $$;
revoke all on function public.reserve_story_generation() from public, anon;
grant execute on function public.reserve_story_generation() to authenticated;

-- Phase 9
create table if not exists public.workflows (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 title text not null, goal text not null, steps jsonb not null, created_at timestamptz not null default now()
);
alter table public.workflows enable row level security;
drop policy if exists "Own workflows" on public.workflows;
create policy "Own workflows" on public.workflows for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
create table if not exists public.workflow_quota_events (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now()
);
alter table public.workflow_quota_events enable row level security;
revoke all on public.workflow_quota_events from anon, authenticated;
create or replace function public.reserve_workflow_step() returns boolean
language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
 if uid is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,9));
 if (select count(*) from public.workflow_quota_events where user_id=uid and created_at>now()-interval '24 hours')>=30 then return false; end if;
 insert into public.workflow_quota_events(user_id) values(uid); return true;
end; $$;
revoke all on function public.reserve_workflow_step() from public, anon;
grant execute on function public.reserve_workflow_step() to authenticated;

-- Release candidate: shared quota across all AI routes
create table if not exists public.global_ai_events (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now());
alter table public.global_ai_events enable row level security;
revoke all on public.global_ai_events from anon, authenticated;
create index if not exists global_ai_user_time on public.global_ai_events(user_id,created_at);
create index if not exists global_ai_time on public.global_ai_events(created_at);
create or replace function public.reserve_global_ai() returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
 if uid is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(810010::bigint);
 if (select count(*) from public.global_ai_events where user_id=uid and created_at>now()-interval '24 hours')>=50 or (select count(*) from public.global_ai_events where created_at>now()-interval '24 hours')>=500 then return false; end if;
 insert into public.global_ai_events(user_id) values(uid); return true;
end; $$;
revoke all on function public.reserve_global_ai() from public, anon;
grant execute on function public.reserve_global_ai() to authenticated;
drop policy if exists "Users manage own assets" on public.assets;
 create policy "Users manage own assets" on public.assets for all using(auth.uid()=user_id) with check(auth.uid()=user_id and (project_id is null or private.can_access_project(project_id)));
 drop policy if exists "Users manage own generations" on public.generations;
 create policy "Users manage own generations" on public.generations for all using(auth.uid()=user_id) with check(auth.uid()=user_id and (project_id is null or private.can_access_project(project_id)));
 
-- סטודיו המסמכים: מסמכי Markdown, גרסאות ושמירה אטומית.
-- revision מושווה בתוך save_document תחת נעילת שורה, כך שלשונית או מכשיר עם עותק ישן לא דורסים טקסט חדש יותר.
-- תקרות האורך מסרבות ולא חותכות: 200,000 תווים הם בערך פי 5 מהמסמך האמיתי הארוך ביותר שנמדד (37,085).
create table if not exists public.documents (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid references public.projects(id) on delete set null,
 title text not null check (char_length(title) between 1 and 200),
 content text not null default '' check (char_length(content) <= 200000),
 revision integer not null default 1,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists documents_user_updated_idx on public.documents(user_id, updated_at desc, id desc);
create index if not exists documents_project_idx on public.documents(project_id);
alter table public.documents enable row level security;
drop policy if exists "Own documents" on public.documents;
create policy "Own documents" on public.documents for all using(auth.uid()=user_id)
with check(auth.uid()=user_id and (project_id is null or private.can_access_project(project_id)));

-- גרסה היא תמונת מצב שלא משתנה: מדיניות לקריאה, להוספה ולמחיקה בלבד, בלי עדכון.
-- created_at לפי clock_timestamp() כדי ששתי גרסאות שנכתבות באותה טרנזקציה ישמרו על הסדר שלהן.
create table if not exists public.document_versions (
 id uuid primary key default gen_random_uuid(),
 document_id uuid not null references public.documents(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 title text not null check (char_length(title) between 1 and 200),
 content text not null check (char_length(content) <= 200000),
 reason text not null check (reason in ('manual','before_ai','before_restore','before_overwrite','conflict_copy','auto')),
 created_at timestamptz not null default clock_timestamp()
);
-- 'auto' — גרסה אוטומטית (checkpoint_document, למטה). במסד שנוצר לפני שהסיבה נוספה, הבדיקה מוחלפת כאן
alter table public.document_versions drop constraint if exists document_versions_reason_check;
alter table public.document_versions add constraint document_versions_reason_check
 check (reason in ('manual','before_ai','before_restore','before_overwrite','conflict_copy','auto'));
create index if not exists document_versions_doc_created_idx on public.document_versions(document_id, created_at desc, id desc);
alter table public.document_versions enable row level security;
drop policy if exists "Read own document versions" on public.document_versions;
create policy "Read own document versions" on public.document_versions for select using(auth.uid()=user_id);
drop policy if exists "Add own document versions" on public.document_versions;
create policy "Add own document versions" on public.document_versions for insert
with check(auth.uid()=user_id and exists(select 1 from public.documents d where d.id=document_id and d.user_id=auth.uid()));
drop policy if exists "Delete own document versions" on public.document_versions;
create policy "Delete own document versions" on public.document_versions for delete using(auth.uid()=user_id);

-- נשמרות 50 הגרסאות האחרונות של כל מסמך, ובנפרד 20 הגרסאות האוטומטיות האחרונות ('auto'), כדי שגרסאות אוטומטיות לא ידחקו
-- החוצה גרסאות שנשמרו ביד (החלטת אמיר, 10.12; התקרות גם ב-lib/documents/limits.ts). כל הוספה מקצצת רק את הסוג שלה. טריגר אחד,
-- כך שכל מסלול שמוסיף גרסה מקצץ באותה דרך.
create or replace function public.prune_document_versions() returns trigger
language plpgsql set search_path='' as $$
begin
 delete from public.document_versions
 where id in (select v.id from public.document_versions v
              where v.document_id=new.document_id and (v.reason = 'auto') = (new.reason = 'auto')
              order by v.created_at desc, v.id desc offset case when new.reason = 'auto' then 20 else 50 end);
 return null;
end; $$;
drop trigger if exists prune_document_versions on public.document_versions;
create trigger prune_document_versions after insert on public.document_versions
for each row execute procedure public.prune_document_versions();

-- שומר כותרת ותוכן אם הקורא ראה את הגרסה העדכנית. תמונות מצב אופציונליות, באותה טרנזקציה:
-- p_snapshot_reason שומר את הטקסט שעומד להתחלף, ו-p_version_reason את הטקסט שנשמר עכשיו.
-- מחזיר null כשהמסמך לא של הקורא, ו-{conflict:true, revision} כש-revision כבר התקדם.
create or replace function public.save_document(
 p_document_id uuid, p_base_revision integer, p_title text, p_content text,
 p_version_reason text default null, p_snapshot_reason text default null)
returns jsonb language plpgsql set search_path='' as $$
declare uid uuid := auth.uid(); cur public.documents%rowtype;
begin
 if uid is null then return null; end if;
 select * into cur from public.documents where id=p_document_id and user_id=uid for update;
 if not found then return null; end if;
 if cur.revision <> p_base_revision then
  return jsonb_build_object('conflict', true, 'revision', cur.revision);
 end if;
 if p_snapshot_reason is not null then
  insert into public.document_versions(document_id, user_id, title, content, reason)
  values (cur.id, uid, cur.title, cur.content, p_snapshot_reason);
 end if;
 update public.documents set title=p_title, content=p_content, revision=cur.revision+1, updated_at=now()
 where id=cur.id returning * into cur;
 if p_version_reason is not null then
  insert into public.document_versions(document_id, user_id, title, content, reason)
  values (cur.id, uid, cur.title, cur.content, p_version_reason);
 end if;
 return jsonb_build_object('conflict', false, 'revision', cur.revision, 'updated_at', cur.updated_at);
end; $$;
revoke all on function public.save_document(uuid, integer, text, text, text, text) from public, anon;
grant execute on function public.save_document(uuid, integer, text, text, text, text) to authenticated;

-- גרסה אוטומטית (checkpoint): צילום של המסמך כפי שהוא שמור עכשיו, כגרסה מסוג 'auto' — רק כשהוא שונה מהגרסה האחרונה (מכל סוג).
-- העורך קורא לה אחרי 10 דקות בלי עריכה וביציאה מהעורך (lib/documents/use-document.ts). היא לא משנה את המסמך ולא את revision,
-- ולכן לא יוצרת "התנגשות" מדומה בלשונית אחרת, כמו ששמירה (save_document) הייתה יוצרת. הנעילה על השורה מסדרת אותה מול שמירה
-- ומול צילום מקביל מלשונית אחרת, כך שאותו טקסט לא נשמר פעמיים. מחזיר null כשהמסמך לא של הקורא, ו-{created} אחרת.
create or replace function public.checkpoint_document(p_document_id uuid)
returns jsonb language plpgsql set search_path='' as $$
declare uid uuid := auth.uid(); cur public.documents%rowtype; last_title text; last_content text;
begin
 if uid is null then return null; end if;
 select * into cur from public.documents where id=p_document_id and user_id=uid for update;
 if not found then return null; end if;
 select v.title, v.content into last_title, last_content from public.document_versions v
  where v.document_id=cur.id order by v.created_at desc, v.id desc limit 1;
 if found and last_title = cur.title and last_content = cur.content then
  return jsonb_build_object('created', false);
 end if;
 insert into public.document_versions(document_id, user_id, title, content, reason)
 values (cur.id, uid, cur.title, cur.content, 'auto');
 return jsonb_build_object('created', true);
end; $$;
revoke all on function public.checkpoint_document(uuid) from public, anon;
grant execute on function public.checkpoint_document(uuid) to authenticated;

-- שחזור גרסה: הטקסט הנוכחי של הקורא נשמר קודם כ-'before_restore', ואז הגרסה הופכת למסמך.
-- מחזיר null כשהמסמך או הגרסה לא של הקורא.
create or replace function public.restore_document_version(
 p_document_id uuid, p_version_id uuid, p_base_revision integer, p_title text, p_content text)
returns jsonb language plpgsql set search_path='' as $$
declare uid uuid := auth.uid(); cur public.documents%rowtype; ver public.document_versions%rowtype;
begin
 if uid is null then return null; end if;
 select * into cur from public.documents where id=p_document_id and user_id=uid for update;
 if not found then return null; end if;
 select * into ver from public.document_versions where id=p_version_id and document_id=cur.id and user_id=uid;
 if not found then return null; end if;
 if cur.revision <> p_base_revision then
  return jsonb_build_object('conflict', true, 'revision', cur.revision);
 end if;
 insert into public.document_versions(document_id, user_id, title, content, reason)
 values (cur.id, uid, p_title, p_content, 'before_restore');
 update public.documents set title=ver.title, content=ver.content, revision=cur.revision+1, updated_at=now()
 where id=cur.id returning * into cur;
 return jsonb_build_object('conflict', false, 'revision', cur.revision, 'updated_at', cur.updated_at,
  'title', cur.title, 'content', cur.content);
end; $$;
revoke all on function public.restore_document_version(uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.restore_document_version(uuid, uuid, integer, text, text) to authenticated;

-- שיחות עם זיכרון: סדר ההודעות, ומועד העדכון של שיחה.
-- seq הוא מספור רץ שקובע את סדר ההודעות בשיחה. השאלה והתשובה נשמרות באותה פקודה, ולכן מקבלות את אותו created_at
-- בדיוק (now() הוא שעת תחילת הטרנזקציה); מיון לפי שעה לא מבטיח ששאלה תבוא לפני התשובה שלה. מספור identity ניתן
-- לשורות לפי סדר ההוספה גם בתוך פקודה אחת. הודעות שכבר קיימות ממוספרות פעם אחת: לפי השעה, ובשעה זהה — השאלה לפני
-- התשובה, כי כך הן נשמרו תמיד (משתמש ואז עוזר, באותה פקודה). GENERATED ALWAYS: לקוח לא יכול לקבוע את הסדר בעצמו.
do $$
begin
 if not exists (select 1 from information_schema.columns
                where table_schema='public' and table_name='messages' and column_name='seq') then
  alter table public.messages add column seq bigint;
  update public.messages m set seq=o.n
  from (select id, row_number() over (
          order by created_at, case role when 'system' then 0 when 'user' then 1 else 2 end, id) as n
        from public.messages) o
  where o.id=m.id;
  alter table public.messages alter column seq set not null;
  alter table public.messages alter column seq add generated always as identity;
  perform pg_catalog.setval(pg_catalog.pg_get_serial_sequence('public.messages','seq'),
                            coalesce((select max(seq) from public.messages), 0) + 1, false);
 end if;
end $$;
create index if not exists messages_conversation_seq_idx on public.messages(conversation_id, seq);

-- כל הודעה חדשה מעדכנת את updated_at של השיחה שלה, כדי שרשימות השיחות ימוינו לפי הפעילות האחרונה.
-- טריגר אחד, כך שכל מסלול שמוסיף הודעה מעדכן באותה דרך. רץ בהרשאות הכותב: ה-RLS של הודעות כבר דורש שהשיחה שלו.
create or replace function public.touch_conversation() returns trigger
language plpgsql set search_path='' as $$
begin
 update public.conversations set updated_at=now() where id=new.conversation_id;
 return null;
end; $$;
drop trigger if exists touch_conversation on public.messages;
create trigger touch_conversation after insert on public.messages
for each row execute procedure public.touch_conversation();

-- שלב 4: בריף הפרויקט וצורת הפנייה.
-- בריף הפרויקט: שישה שדות קבועים שהמשתמש עורך בעמוד הפרויקט, ושה-Copilot מקבל כנתון מאומת (lib/projects/brief.ts).
-- עמודה לכל שדה, כדי שהתקרה תיאכף גם כאן. 1,000 תווים לשדה: אין עדיין בריפים אמיתיים למדוד, ולכן תקרה נדיבה שתימדד
-- מחדש כשיהיו. brief_version הוא המונה שמושווה ב-save_project_brief, כך שלשונית עם עותק ישן לא דורסת בריף חדש יותר.
alter table public.projects add column if not exists brief_goal text not null default '';
alter table public.projects add column if not exists brief_audience text not null default '';
alter table public.projects add column if not exists brief_message text not null default '';
alter table public.projects add column if not exists brief_tone text not null default '';
alter table public.projects add column if not exists brief_constraints text not null default '';
alter table public.projects add column if not exists brief_rejected text not null default '';
alter table public.projects add column if not exists brief_version integer not null default 0;
do $$
begin
 if not exists (select 1 from pg_constraint where conname='projects_brief_length' and conrelid='public.projects'::regclass) then
  alter table public.projects add constraint projects_brief_length check (
   char_length(brief_goal) <= 1000 and char_length(brief_audience) <= 1000 and char_length(brief_message) <= 1000
   and char_length(brief_tone) <= 1000 and char_length(brief_constraints) <= 1000 and char_length(brief_rejected) <= 1000);
 end if;
end $$;

-- שומר את הבריף אם הקורא ראה את הגרסה העדכנית. כל השדות יחד, בעדכון אחד תחת נעילת שורה.
-- מחזיר null כשהפרויקט לא של הקורא או מחוק, ו-{conflict:true, version} כש-brief_version כבר התקדם.
create or replace function public.save_project_brief(
 p_project_id uuid, p_base_version integer,
 p_goal text, p_audience text, p_message text, p_tone text, p_constraints text, p_rejected text)
returns jsonb language plpgsql set search_path='' as $$
declare uid uuid := auth.uid(); cur public.projects%rowtype;
begin
 if uid is null then return null; end if;
 select * into cur from public.projects where id=p_project_id and user_id=uid and status<>'deleted' for update;
 if not found then return null; end if;
 if cur.brief_version <> p_base_version then
  return jsonb_build_object('conflict', true, 'version', cur.brief_version);
 end if;
 update public.projects set brief_goal=p_goal, brief_audience=p_audience, brief_message=p_message, brief_tone=p_tone,
  brief_constraints=p_constraints, brief_rejected=p_rejected, brief_version=cur.brief_version+1, updated_at=now()
 where id=cur.id returning * into cur;
 return jsonb_build_object('conflict', false, 'version', cur.brief_version);
end; $$;
revoke all on function public.save_project_brief(uuid, integer, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_project_brief(uuid, integer, text, text, text, text, text, text) to authenticated;

-- צורת הפנייה של המשתמש: 'male', ‏'female', או null — לא נבחרה, ואז ה-Copilot כותב בלשון ניטרלית.
alter table public.profiles add column if not exists address_form text check (address_form in ('male','female'));

-- שלב 6: הצעות פעולה של ה-Copilot (המפרט V2, "כלים ואישורים"; Copilot-Master-Specification סעיף 6 ו-8).
-- כלי שדורש אישור לא רץ כשהמודל קורא לו: נוצרת כאן הצעה, והמשתמש מאשר או דוחה אותה בממשק. האישור נקשר לבעלים,
-- לשיחה, לפרויקט, לפרמטרים המדויקים (args_hash) ולתוקף (expires_at). claim_action_proposal מעביר הצעה ל-executing
-- תחת נעילת שורה, ולכן אישור כפול מבצע פעם אחת. הלקוח לא מעדכן ולא מוחק שורות ישירות: רק דרך הפונקציות למטה.
create table if not exists public.action_proposals (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 conversation_id uuid not null references public.conversations(id) on delete cascade,
 project_id uuid references public.projects(id) on delete set null,
 message_id uuid references public.messages(id) on delete set null,
 tool text not null check (tool in ('open_studio','save_document','update_brief','generate_image','propose_plan','run_workflow')),
 args jsonb not null check (jsonb_typeof(args) = 'object'),
 args_hash text not null check (args_hash ~ '^[0-9a-f]{64}$'),
 server_context jsonb not null default '{}'::jsonb check (jsonb_typeof(server_context) = 'object'),
 status text not null default 'pending' check (status in ('pending','executing','done','failed','rejected','expired')),
 result jsonb,
 error_code text check (char_length(error_code) <= 64),
 expires_at timestamptz not null,
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 finished_at timestamptz
);
-- טוקן הביצוע: claim מייצר טוקן חד-פעמי ומחזיר אותו רק למי שקרא לו (הנתיב בשרת), ובטבלה נשמר רק ה-sha256 שלו. finish ו-release
-- דורשים את הטוקן, ולכן רק מי שתפס את הביצוע יכול לסיים או לשחרר אותו. בלעדיו משתמש יכול היה לקרוא ל-release ישירות (הדפדפן
-- מחזיק את הסשן) בזמן שהשרת מבצע, לאשר שוב, ולקבל ביצוע כפול. ה-hash גלוי בקריאה של השורה, ואי אפשר לגזור ממנו את הטוקן
alter table public.action_proposals add column if not exists exec_token_hash bytea;
-- שלב 7: שני כלים חדשים — propose_plan (תוכנית מה-Director) ו-run_workflow (הפעלת ריצה). במסד קיים האילוץ נוצר עם הרשימה
-- הישנה (שם ברירת המחדל של Postgres לאילוץ שבתוך העמודה), ולכן מוחלף כאן
alter table public.action_proposals drop constraint if exists action_proposals_tool_check;
alter table public.action_proposals add constraint action_proposals_tool_check
 check (tool in ('open_studio','save_document','update_brief','generate_image','propose_plan','run_workflow'));
create index if not exists action_proposals_conversation_idx on public.action_proposals(conversation_id, created_at desc, id desc);
create index if not exists action_proposals_message_idx on public.action_proposals(message_id);
alter table public.action_proposals enable row level security;
drop policy if exists "Own proposals read" on public.action_proposals;
create policy "Own proposals read" on public.action_proposals for select using (auth.uid() = user_id);
-- יצירה בשרת, בסשן של המשתמש: רק בשבילו, רק בשיחה שלו, עם הפרויקט של השיחה, וכהצעה פתוחה בלי תוצאה.
-- message_id ביצירה — רק הודעת עוזר מאותה שיחה (אותם תנאים של attach_action_proposals). הצעה שנוצרת באמצע תור נוצרת בלי הודעה
-- ומקושרת כשהתור נשמר; הצעת המשך (run_workflow שנוצרת מאישור של propose_plan, שלב 7) נוצרת כבר מקושרת להודעה של ההצעה שיצרה
-- אותה — בכתיבה אחת, כדי שלא תישאר הצעה בלי הודעה (שלא מוצגת) אם הקישור נכשל אחרי היצירה
drop policy if exists "Own proposals create" on public.action_proposals;
create policy "Own proposals create" on public.action_proposals for insert with check (
 auth.uid() = user_id and status = 'pending' and result is null and error_code is null
 and (message_id is null or exists (select 1 from public.messages m
  where m.id = message_id and m.role = 'assistant' and m.conversation_id = action_proposals.conversation_id))
 and decided_at is null and finished_at is null and exec_token_hash is null
 and expires_at > now() and expires_at <= now() + interval '7 days'
 and exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()
  and c.project_id is not distinct from action_proposals.project_id)
 and (project_id is null or private.can_access_project(project_id, false)));
revoke update, delete on public.action_proposals from anon, authenticated;

-- אישור: מעביר הצעה פתוחה, בתוקף, שה-hash של הפרמטרים שלה הוא מה שהמשתמש ראה, ל-executing — ומחזיר את מה שצריך כדי
-- לבצע, ואת טוקן הביצוע. כל מצב אחר מוחזר כמו שהוא, בלי לשנות כלום (חוץ מהצעה שפג תוקפה, שמסומנת expired). null — לא של הקורא.
create or replace function public.claim_action_proposal(p_id uuid, p_args_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); cur public.action_proposals%rowtype; token text;
begin
 if uid is null then return null; end if;
 select * into cur from public.action_proposals where id = p_id and user_id = uid for update;
 if not found then return null; end if;
 if cur.status <> 'pending' then return jsonb_build_object('claimed', false, 'status', cur.status); end if;
 if cur.expires_at <= now() then
  update public.action_proposals set status = 'expired', decided_at = now() where id = cur.id;
  return jsonb_build_object('claimed', false, 'status', 'expired');
 end if;
 if cur.args_hash is distinct from p_args_hash then
  return jsonb_build_object('claimed', false, 'status', 'pending', 'mismatch', true);
 end if;
 token := pg_catalog.gen_random_uuid()::text;
 update public.action_proposals set status = 'executing', decided_at = now(),
  exec_token_hash = pg_catalog.sha256(pg_catalog.convert_to(token, 'UTF8')) where id = cur.id;
 return jsonb_build_object('claimed', true, 'tool', cur.tool, 'args', cur.args, 'server_context', cur.server_context,
  'project_id', cur.project_id, 'conversation_id', cur.conversation_id, 'exec_token', token);
end; $$;
revoke all on function public.claim_action_proposal(uuid, text) from public, anon;
grant execute on function public.claim_action_proposal(uuid, text) to authenticated;

-- סיום ביצוע: רק מ-executing, רק של הקורא, ורק עם טוקן הביצוע מ-claim. מחזיר true כשהשורה עודכנה.
-- הגרסה בלי טוקן (שלב 6 לפני התיקון) נמחקת: create or replace עם רשימת פרמטרים אחרת יוצר פונקציה נוספת, והישנה הייתה נשארת
drop function if exists public.finish_action_proposal(uuid, boolean, jsonb, text);
create or replace function public.finish_action_proposal(p_id uuid, p_token text, p_ok boolean, p_result jsonb, p_error_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
 if uid is null or p_token is null then return false; end if;
 update public.action_proposals
  set status = case when p_ok then 'done' else 'failed' end, result = p_result, error_code = p_error_code, finished_at = now(),
   exec_token_hash = null
  where id = p_id and user_id = uid and status = 'executing'
   and exec_token_hash = pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8'));
 return found;
end; $$;
revoke all on function public.finish_action_proposal(uuid, text, boolean, jsonb, text) from public, anon;
grant execute on function public.finish_action_proposal(uuid, text, boolean, jsonb, text) to authenticated;

-- שחרור: ביצוע שנעצר לפני שקרה משהו שאי אפשר לחזור ממנו (מכסת התמונות, המכסה הכללית, או ספק התמונות שנכשל בלי שנשמר
-- תוצר) מחזיר את ההצעה ל-pending, כדי שהמשתמש יוכל לאשר שוב אחר כך — במקום שהכרטיס "יישרף" על מכסה. רק מ-executing,
-- רק של הקורא, ורק עם טוקן הביצוע: כך משתמש לא יכול לשחרר הצעה שהשרת עדיין מבצע ולאשר אותה שוב. מחזיר true כשהשורה עודכנה
drop function if exists public.release_action_proposal(uuid);
create or replace function public.release_action_proposal(p_id uuid, p_token text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
 if uid is null or p_token is null then return false; end if;
 update public.action_proposals set status = 'pending', decided_at = null, exec_token_hash = null
  where id = p_id and user_id = uid and status = 'executing'
   and exec_token_hash = pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8'));
 return found;
end; $$;
revoke all on function public.release_action_proposal(uuid, text) from public, anon;
grant execute on function public.release_action_proposal(uuid, text) to authenticated;

-- דחייה: הצעה פתוחה הופכת ל-rejected ולא מפעילה כלום. מחזיר את הסטטוס אחרי הפעולה, או null כשהיא לא של הקורא
create or replace function public.reject_action_proposal(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); cur public.action_proposals%rowtype;
begin
 if uid is null then return null; end if;
 select * into cur from public.action_proposals where id = p_id and user_id = uid for update;
 if not found then return null; end if;
 if cur.status <> 'pending' then return cur.status; end if;
 update public.action_proposals set status = 'rejected', decided_at = now() where id = cur.id;
 return 'rejected';
end; $$;
revoke all on function public.reject_action_proposal(uuid) from public, anon;
grant execute on function public.reject_action_proposal(uuid) to authenticated;

-- קישור ההצעות של תור להודעת העוזר שנשמרה: רק הצעות של הקורא, באותה שיחה של ההודעה, שעוד לא קושרו
create or replace function public.attach_action_proposals(p_ids uuid[], p_message_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); n integer;
begin
 if uid is null then return 0; end if;
 update public.action_proposals ap set message_id = p_message_id
  where ap.id = any(p_ids) and ap.user_id = uid and ap.message_id is null
  and exists (select 1 from public.messages m join public.conversations c on c.id = m.conversation_id
   where m.id = p_message_id and m.role = 'assistant' and m.conversation_id = ap.conversation_id and c.user_id = uid);
 get diagnostics n = row_count;
 return n;
end; $$;
revoke all on function public.attach_action_proposals(uuid[], uuid) from public, anon;
grant execute on function public.attach_action_proposals(uuid[], uuid) to authenticated;

-- כמה תמונות נשארו היום לקורא, לפי אותם כללים של reserve_image_generation (5 ב-24 שעות, ויצירה אחת ב-3 דקות).
-- לכרטיס האישור של generate_image; הטבלה עצמה סגורה ללקוח
create or replace function public.image_quota_remaining()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); used integer; busy boolean;
begin
 if uid is null then return null; end if;
 select count(*) into used from public.image_quota_events where user_id = uid and created_at > now() - interval '24 hours';
 select exists(select 1 from public.image_quota_events where user_id = uid and created_at > now() - interval '3 minutes') into busy;
 return jsonb_build_object('remaining', greatest(0, 5 - used), 'busy', busy);
end; $$;
revoke all on function public.image_quota_remaining() from public, anon;
grant execute on function public.image_quota_remaining() to authenticated;

-- שלב 7: התקציב היומי של ה-AI לפי עלות, במיליוניות דולר (lib/ai/budget.ts, ‏lib/ai/cost.ts). מחליף את reserve_global_ai, שספר
-- קריאות. לפני כל קריאה למודל נשמרת בצד הערכה (reserved_micros); אחרי התשובה השרת סוגר את השורה לפי העלות בפועל
-- (actual_micros). הספירה היא על 24 השעות האחרונות, כמו במכסות הקיימות: מה שנסגר — לפי העלות בפועל; מה שעוד פתוח — לפי ההערכה.
-- התקרות (אמיר, 9.12.2026): ‏$1 למשתמש, ‏$10 לכל המשתמשים יחד. הן כאן ולא בפרמטר, כי הפונקציה פתוחה למשתמש מחובר.
-- אדמין (ADMIN_USER_IDS בשרת) לא מגיע לכאן בכלל.
-- reserve_global_ai ו-global_ai_events נשארים במסד בלי שימוש משלב 7, כדי שהגרסה הקודמת של האתר תמשיך לעבוד עד שהחדשה עולה.
create table if not exists public.ai_cost_events (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check (kind in ('chat','document','presentation','storyboard','image','workflow','director','writer','review','inspiration','art_direction','slide_design')),
 reserved_micros bigint not null check (reserved_micros between 1000 and 1000000),
 actual_micros bigint check (actual_micros is null or actual_micros between 0 and 10000000),
 created_at timestamptz not null default now(),
 settled_at timestamptz
);
alter table public.ai_cost_events enable row level security;
revoke all on public.ai_cost_events from anon, authenticated;
-- 'inspiration' (פיצ'ר ההשראה) נוסף אחרי שהטבלה כבר קיימת בייצור: במסד שנוצר לפני כן, הבדיקה מוחלפת כאן
alter table public.ai_cost_events drop constraint if exists ai_cost_events_kind_check;
alter table public.ai_cost_events add constraint ai_cost_events_kind_check
 check (kind in ('chat','document','presentation','storyboard','image','workflow','director','writer','review','inspiration','art_direction','slide_design'));
create index if not exists ai_cost_user_time on public.ai_cost_events(user_id, created_at);
create index if not exists ai_cost_time on public.ai_cost_events(created_at);

-- שמירה בצד: בודקת את התקרה של המשתמש ואת התקרה הכללית ומוסיפה שורה — הכול תחת נעילה אחת, כך ששתי בקשות מקבילות לא
-- עוברות שתיהן את הבדיקה (U1). הנעילה כללית ולא לפי משתמש, כי גם התקרה הכללית נבדקת כאן. ההערכה חייבת להיות חיובית ובטווח:
-- הערכה שלילית מהדפדפן הייתה מורידה את הסכום. מחזיר {ok, id} או {ok: false, reason: 'user' | 'global'}
create or replace function public.reserve_ai_budget(p_kind text, p_estimate bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); spent bigint; total bigint; rid uuid;
begin
 if uid is null then raise exception 'not authenticated'; end if;
 if p_kind is null or p_kind not in ('chat','document','presentation','storyboard','image','workflow','director','writer','review','inspiration','art_direction','slide_design')
  or p_estimate is null or p_estimate < 1000 or p_estimate > 1000000 then
  raise exception 'invalid budget reservation';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(810011::bigint);
 select coalesce(sum(coalesce(e.actual_micros, e.reserved_micros)), 0) into spent
  from public.ai_cost_events e where e.user_id = uid and e.created_at > now() - interval '24 hours';
 if spent + p_estimate > 1000000 then return jsonb_build_object('ok', false, 'reason', 'user'); end if;
 select coalesce(sum(coalesce(e.actual_micros, e.reserved_micros)), 0) into total
  from public.ai_cost_events e where e.created_at > now() - interval '24 hours';
 if total + p_estimate > 10000000 then return jsonb_build_object('ok', false, 'reason', 'global'); end if;
 insert into public.ai_cost_events(user_id, kind, reserved_micros) values (uid, p_kind, p_estimate) returning id into rid;
 return jsonb_build_object('ok', true, 'id', rid);
end; $$;
revoke all on function public.reserve_ai_budget(text, bigint) from public, anon;
grant execute on function public.reserve_ai_budget(text, bigint) to authenticated;

-- סגירה לפי העלות בפועל: פעם אחת לכל שורה, רק של הקורא. מחזיר true כשהשורה עודכנה. המזהה מגיע רק לשרת (הטבלה סגורה
-- לקריאה), ולכן הדפדפן לא יכול לסגור שורה של השרת בסכום נמוך
create or replace function public.settle_ai_budget(p_id uuid, p_actual bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
 if uid is null or p_actual is null or p_actual < 0 or p_actual > 10000000 then return false; end if;
 update public.ai_cost_events set actual_micros = p_actual, settled_at = now()
  where id = p_id and user_id = uid and actual_micros is null;
 return found;
end; $$;
revoke all on function public.settle_ai_budget(uuid, bigint) from public, anon;
grant execute on function public.settle_ai_budget(uuid, bigint) to authenticated;

-- כמה מהתקציב נוצל ב-24 השעות האחרונות, לתצוגה (למשל הערכת העלות בכרטיס של תוכנית). התקרה מוחזרת מכאן, ממקור אחד
create or replace function public.ai_budget_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); spent bigint;
begin
 if uid is null then return null; end if;
 select coalesce(sum(coalesce(e.actual_micros, e.reserved_micros)), 0) into spent
  from public.ai_cost_events e where e.user_id = uid and e.created_at > now() - interval '24 hours';
 return jsonb_build_object('spent_micros', spent, 'limit_micros', 1000000);
end; $$;
revoke all on function public.ai_budget_status() from public, anon;
grant execute on function public.ai_budget_status() to authenticated;

-- שלב 7: ריצות של תבניות זרימה — run ו-step עם מצב שמור בשרת (מפרט התשתית, סעיף 6). הריצה מתקדמת שלב אחרי שלב: הדפדפן קורא
-- לנתיב שמבצע שלב אחד (executeNextStep ב-lib/runs), והמצב נשמר כאן — כך שרענון של הדף או חזרה מחר ממשיכים מאותה נקודה. כתיבה
-- רק דרך הפונקציות למטה: למשתמש יש קריאה בלבד (RLS), ואין לו insert / update / delete.
create table if not exists public.workflow_runs (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid not null references public.projects(id) on delete cascade,
 conversation_id uuid references public.conversations(id) on delete set null,
 proposal_id uuid unique references public.action_proposals(id) on delete set null,
 template text not null check (template in ('launch','deck_from_document')),
 plan jsonb not null check (jsonb_typeof(plan) = 'object'),
 prompt_versions jsonb not null default '[]'::jsonb check (jsonb_typeof(prompt_versions) = 'array'),
 estimate_micros bigint not null default 0 check (estimate_micros >= 0),
 status text not null default 'queued' check (status in ('queued','running','awaiting_approval','succeeded','failed','cancelled')),
 error_code text check (char_length(error_code) <= 64),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 finished_at timestamptz
);
create index if not exists workflow_runs_project_idx on public.workflow_runs(project_id, created_at desc, id desc);
create index if not exists workflow_runs_user_idx on public.workflow_runs(user_id, created_at desc, id desc);
alter table public.workflow_runs enable row level security;
revoke insert, update, delete on public.workflow_runs from anon, authenticated;
drop policy if exists "Own workflow runs" on public.workflow_runs;
create policy "Own workflow runs" on public.workflow_runs for select using (auth.uid() = user_id);

-- שלב בריצה. depends_on — המפתחות של השלבים שצריכים להסתיים (succeeded או skipped) לפניו. condition = 'review_revise' — שלב
-- שרץ רק כשהביקורת ביקשה תיקון (סבב תיקון אחד); כשהביקורת עברה הוא מסומן skipped. requires_approval — שלב שעוצר אחרי שהצליח,
-- עד שהמשתמש בוחר (שמות). dispatched — יצא לספק חיצוני (תמונה): אם ה-lease פג במצב הזה, התוצאה לא ידועה, ואין ניסיון חוזר אוטומטי
create table if not exists public.workflow_steps (
 id uuid primary key default gen_random_uuid(),
 run_id uuid not null references public.workflow_runs(id) on delete cascade,
 seq integer not null check (seq between 1 and 20),
 key text not null check (key ~ '^[a-z][a-z0-9_]{0,31}$'),
 kind text not null check (kind in ('names','presentation','image','review','fix')),
 depends_on text[] not null default '{}',
 condition text check (condition is null or condition = 'review_revise'),
 requires_approval boolean not null default false,
 input jsonb not null default '{}'::jsonb check (jsonb_typeof(input) = 'object'),
 status text not null default 'queued' check (status in ('queued','running','dispatched','awaiting_approval','succeeded','failed','skipped','cancelled','outcome_unknown')),
 output jsonb,
 approval jsonb,
 artifact_type text check (artifact_type is null or artifact_type in ('document','presentation','asset')),
 artifact_id uuid,
 attempt integer not null default 0,
 lease_owner uuid,
 lease_until timestamptz,
 cost_micros bigint check (cost_micros is null or cost_micros >= 0),
 error_code text check (char_length(error_code) <= 64),
 started_at timestamptz,
 finished_at timestamptz,
 unique (run_id, key),
 unique (run_id, seq)
);
alter table public.workflow_steps enable row level security;
revoke insert, update, delete on public.workflow_steps from anon, authenticated;
drop policy if exists "Own workflow steps" on public.workflow_steps;
create policy "Own workflow steps" on public.workflow_steps for select
 using (exists (select 1 from public.workflow_runs r where r.id = run_id and r.user_id = auth.uid()));

-- יצירת ריצה, מתוך ביצוע של הצעת run_workflow שהמשתמש אישר: רק מי שתפס את הביצוע (טוקן הביצוע מ-claim_action_proposal), רק
-- בפרויקט של ההצעה שעדיין שלו. ניסיון חוזר על אותה הצעה מחזיר את אותה ריצה (proposal_id ייחודי), ולא יוצר שנייה
create or replace function public.create_workflow_run(p_proposal_id uuid, p_token text, p_template text, p_plan jsonb, p_steps jsonb, p_estimate bigint, p_versions jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); prop record; rid uuid; st jsonb;
begin
 if uid is null then raise exception 'not authenticated'; end if;
 select ap.* into prop from public.action_proposals ap where ap.id = p_proposal_id and ap.user_id = uid for update;
 if not found or prop.tool <> 'run_workflow' or prop.status <> 'executing' or prop.project_id is null or p_token is null
  or prop.exec_token_hash is distinct from pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8'))
  or not exists (select 1 from public.projects p where p.id = prop.project_id and p.user_id = uid) then
  raise exception 'invalid run proposal';
 end if;
 select r.id into rid from public.workflow_runs r where r.proposal_id = p_proposal_id;
 if found then return rid; end if;
 if p_steps is null or jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) < 1 or jsonb_array_length(p_steps) > 12 then
  raise exception 'invalid steps';
 end if;
 insert into public.workflow_runs(user_id, project_id, conversation_id, proposal_id, template, plan, prompt_versions, estimate_micros)
  values (uid, prop.project_id, prop.conversation_id, p_proposal_id, p_template, p_plan, coalesce(p_versions, '[]'::jsonb), greatest(coalesce(p_estimate, 0), 0))
  returning id into rid;
 for st in select value from pg_catalog.jsonb_array_elements(p_steps) loop
  insert into public.workflow_steps(run_id, seq, key, kind, depends_on, condition, requires_approval, input)
   values (rid, (st->>'seq')::integer, st->>'key', st->>'kind',
    coalesce(array(select pg_catalog.jsonb_array_elements_text(coalesce(st->'depends_on', '[]'::jsonb))), '{}'::text[]),
    st->>'condition', coalesce((st->>'requires_approval')::boolean, false), coalesce(st->'input', '{}'::jsonb));
 end loop;
 return rid;
end; $$;
revoke all on function public.create_workflow_run(uuid, text, text, jsonb, jsonb, bigint, jsonb) from public, anon;
grant execute on function public.create_workflow_run(uuid, text, text, jsonb, jsonb, bigint, jsonb) to authenticated;

-- תפיסת השלב הבא (executeNextStep): נועלת את שורת הריצה, כך ששתי קריאות במקביל לאותה ריצה (שתי לשוניות) לא תופסות שתיהן שלב —
-- השנייה מחכה, ואז רואה שלב שרץ ומקבלת busy. קודם מטפלת ב-lease שפג: שלב של מודל בלבד חוזר לתור (עד שני ניסיונות); שלב שיצא
-- לספק חיצוני (dispatched) מסומן outcome_unknown, בלי ניסיון חוזר אוטומטי (מפרט התשתית, סעיף 6: "אל תנסה שוב אוטומטית פעולה
-- חיצונית שתוצאתה אינה ידועה"). מחזירה {status} — claimed (עם השלב), busy, awaiting_approval, succeeded, failed, cancelled או blocked;
-- null — הריצה לא של הקורא
create or replace function public.claim_workflow_step(p_run_id uuid, p_lease_owner uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); run record; nxt record;
begin
 if uid is null or p_lease_owner is null then return null; end if;
 select r.* into run from public.workflow_runs r where r.id = p_run_id and r.user_id = uid for update;
 if not found then return null; end if;
 if run.status in ('succeeded','failed','cancelled','awaiting_approval') then return jsonb_build_object('status', run.status); end if;
 update public.workflow_steps s set
   status = case when s.status = 'dispatched' then 'outcome_unknown' when s.attempt >= 2 then 'failed' else 'queued' end,
   error_code = case when s.status = 'dispatched' then 'outcome_unknown' when s.attempt >= 2 then 'timeout' else null end,
   finished_at = case when s.status = 'dispatched' or s.attempt >= 2 then now() else null end,
   lease_owner = null, lease_until = null
  where s.run_id = p_run_id and s.status in ('running','dispatched') and s.lease_until < now();
 if exists (select 1 from public.workflow_steps s where s.run_id = p_run_id and s.status in ('failed','outcome_unknown')) then
  update public.workflow_runs set status = 'failed', updated_at = now(), finished_at = now(),
   error_code = (select s.error_code from public.workflow_steps s where s.run_id = p_run_id and s.status in ('failed','outcome_unknown') order by s.seq limit 1)
   where id = p_run_id;
  return jsonb_build_object('status', 'failed');
 end if;
 if exists (select 1 from public.workflow_steps s where s.run_id = p_run_id and s.status in ('running','dispatched')) then
  return jsonb_build_object('status', 'busy');
 end if;
 select s.* into nxt from public.workflow_steps s
  where s.run_id = p_run_id and s.status = 'queued'
   and not exists (select 1 from unnest(s.depends_on) d
    where not exists (select 1 from public.workflow_steps x where x.run_id = p_run_id and x.key = d and x.status in ('succeeded','skipped')))
  order by s.seq limit 1;
 if not found then
  if not exists (select 1 from public.workflow_steps s where s.run_id = p_run_id and s.status not in ('succeeded','skipped')) then
   update public.workflow_runs set status = 'succeeded', updated_at = now(), finished_at = now() where id = p_run_id;
   return jsonb_build_object('status', 'succeeded');
  end if;
  return jsonb_build_object('status', 'blocked');
 end if;
 update public.workflow_steps set status = 'running', attempt = attempt + 1, lease_owner = p_lease_owner,
  lease_until = now() + interval '5 minutes', started_at = now(), error_code = null
  where id = nxt.id;
 update public.workflow_runs set status = 'running', updated_at = now() where id = p_run_id;
 return jsonb_build_object('status', 'claimed', 'step', jsonb_build_object('id', nxt.id, 'key', nxt.key, 'kind', nxt.kind, 'input', nxt.input, 'attempt', nxt.attempt + 1));
end; $$;
revoke all on function public.claim_workflow_step(uuid, uuid) from public, anon;
grant execute on function public.claim_workflow_step(uuid, uuid) to authenticated;

-- לפני קריאה לספק חיצוני (תמונה): השלב עובר ל-dispatched. רק מי שמחזיק את ה-lease
create or replace function public.mark_workflow_step_dispatched(p_step_id uuid, p_lease_owner uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
 if uid is null then return false; end if;
 update public.workflow_steps s set status = 'dispatched', lease_until = now() + interval '5 minutes'
  from public.workflow_runs r
  where s.id = p_step_id and r.id = s.run_id and r.user_id = uid and s.lease_owner = p_lease_owner and s.status = 'running';
 return found;
end; $$;
revoke all on function public.mark_workflow_step_dispatched(uuid, uuid) from public, anon;
grant execute on function public.mark_workflow_step_dispatched(uuid, uuid) to authenticated;

-- סיום שלב — והתוצר שלו באותה טרנזקציה: מסמך (שמות) ומצגת נוצרים כאן, כך שאם השרת נפל לפני הסיום, לא נשמר כלום וניסיון חוזר לא
-- יוצר כפילות. מצגת עם id — עדכון של המצגת שהריצה יצרה (סבב התיקון). תמונה כבר נוצרה בשירות התמונות (קובץ ושורה), וכאן רק
-- נרשמת — אחרי בדיקה שהיא של הקורא. ביקורת שעברה (verdict = 'pass') מדלגת על סבב התיקון. ריצה שבוטלה לא חוזרת לחיים: השלב נרשם,
-- והסטטוס שלה נשאר cancelled. מחזירה true כשהשלב עודכן (רק מי שמחזיק את ה-lease)
-- D6: נוסף p_skip_reason (שלב שמדולג עם סיבה) והעדכון של מצגת הפך למותנה. החתימה השתנתה, ולכן הגרסה הקודמת נמחקת — בלי זה
-- שתיהן היו נשארות במסד (overload), וקריאה בלי הפרמטר החדש הייתה מגיעה לישנה
drop function if exists public.finish_workflow_step(uuid, uuid, boolean, jsonb, text, bigint, jsonb);
create or replace function public.finish_workflow_step(p_step_id uuid, p_lease_owner uuid, p_ok boolean, p_output jsonb, p_error_code text, p_cost bigint, p_artifact jsonb, p_skip_reason text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); st record; run record; art_id uuid; art_type text; code text; skip text := nullif(p_skip_reason, '');
begin
 if uid is null then return false; end if;
 select s.* into st from public.workflow_steps s join public.workflow_runs r on r.id = s.run_id
  where s.id = p_step_id and r.user_id = uid and s.lease_owner = p_lease_owner and s.status in ('running','dispatched')
  for update of s;
 if not found then return false; end if;
 select r.* into run from public.workflow_runs r where r.id = st.run_id for update;
 if p_cost is not null and p_cost < 0 then raise exception 'invalid cost'; end if;
 if p_ok then
  if skip is null and p_artifact is not null then
   art_type := p_artifact->>'type';
   if art_type = 'document' then
    insert into public.documents(user_id, project_id, title, content)
     values (uid, run.project_id, p_artifact->>'title', p_artifact->>'content') returning id into art_id;
   elsif art_type = 'presentation' and p_artifact ? 'id' then
    -- D6: עדכון מותנה — רק אם המצגת עדיין בדיוק מה שהשלב קרא (base: הכותרת והשקופיות). אחרת היא נערכה בזמן שהמודל עבד:
    -- לא דורסים, והשלב מדולג (deck_changed). בלי base — שגיאה, כדי שאין מסלול עדכון לא מותנה (coalesce: לשדה חסר אין טיפוס)
    if coalesce(jsonb_typeof(p_artifact->'base'), '') <> 'object' then raise exception 'invalid artifact'; end if;
    -- revision מתקדם כמו בכל שמירה (save_presentation): עורך שפתוח על הגרסה שלפני התיקון יקבל התנגשות, ולא ידרוס את התיקון.
    -- outline — השדות של המצגת כולה (Presentation Studio V2): אובייקט, או null (הבדיקה presentations_outline_check)
    update public.presentations set title = p_artifact->>'title', slides = p_artifact->'slides',
      outline = case when jsonb_typeof(p_artifact->'outline') = 'object' then p_artifact->'outline' end, revision = revision + 1, updated_at = now()
     where id = (p_artifact->>'id')::uuid and user_id = uid and project_id = run.project_id
       and title = p_artifact->'base'->>'title' and slides = p_artifact->'base'->'slides' returning id into art_id;
    if art_id is null then
     if not exists (select 1 from public.presentations p where p.id = (p_artifact->>'id')::uuid and p.user_id = uid and p.project_id = run.project_id) then
      raise exception 'presentation not found';
     end if;
     skip := 'deck_changed'; art_type := null;
    end if;
   elsif art_type = 'presentation' then
    -- ה-manifest (D3) נשמר רק ביצירה; עדכון של מצגת קיימת (סבב התיקון, למעלה) לא נוגע בו
    insert into public.presentations(user_id, project_id, title, slides, outline, source_manifest)
     values (uid, run.project_id, p_artifact->>'title', p_artifact->'slides',
      case when jsonb_typeof(p_artifact->'outline') = 'object' then p_artifact->'outline' end,
      case when jsonb_typeof(p_artifact->'source_manifest') = 'object' then p_artifact->'source_manifest' end) returning id into art_id;
   elsif art_type = 'asset' then
    select a.id into art_id from public.assets a where a.id = (p_artifact->>'id')::uuid and a.user_id = uid;
    if art_id is null then raise exception 'asset not found'; end if;
   else
    raise exception 'invalid artifact';
   end if;
  end if;
  if skip is not null then
   -- שלב שלא בוצע מסיבה שיש לה הסבר (RUN_SKIP_MESSAGES ב-lib/runs/steps.ts): skipped עם הסיבה ב-error_code. גם שאר סבב התיקון
   -- (condition = 'review_revise', למשל הביקורת השנייה) מדולג עם אותה סיבה — כמו כשהביקורת עוברת — כדי שהריצה תסתיים ולא תבקר
   -- גרסה שהמשתמש ערך בעצמו (D6; החלטה של אמיר: השלב מדולג והריצה מסתיימת)
   update public.workflow_steps set status = 'skipped', output = p_output, artifact_type = null, artifact_id = null,
     cost_micros = p_cost, error_code = left(skip, 64), lease_owner = null, lease_until = null, finished_at = now()
    where id = p_step_id;
   update public.workflow_steps set status = 'skipped', error_code = left(skip, 64), finished_at = now()
    where run_id = st.run_id and condition = 'review_revise' and status = 'queued';
  else
   update public.workflow_steps set
     status = case when st.requires_approval then 'awaiting_approval' else 'succeeded' end,
     output = p_output, artifact_type = art_type, artifact_id = art_id, cost_micros = p_cost, error_code = null,
     lease_owner = null, lease_until = null, finished_at = case when st.requires_approval then null else now() end
    where id = p_step_id;
   if st.kind = 'review' and coalesce(p_output->>'verdict', '') = 'pass' then
    update public.workflow_steps set status = 'skipped', finished_at = now()
     where run_id = st.run_id and condition = 'review_revise' and status = 'queued';
   end if;
  end if;
  if run.status <> 'cancelled' then
   if skip is null and st.requires_approval then
    update public.workflow_runs set status = 'awaiting_approval', updated_at = now() where id = run.id;
   elsif not exists (select 1 from public.workflow_steps s where s.run_id = run.id and s.status not in ('succeeded','skipped')) then
    update public.workflow_runs set status = 'succeeded', updated_at = now(), finished_at = now() where id = run.id;
   else
    update public.workflow_runs set status = 'running', updated_at = now() where id = run.id;
   end if;
  end if;
 else
  code := left(coalesce(nullif(p_error_code, ''), 'internal'), 64);
  update public.workflow_steps set status = 'failed', output = p_output, error_code = code, cost_micros = p_cost,
    lease_owner = null, lease_until = null, finished_at = now()
   where id = p_step_id;
  if run.status <> 'cancelled' then
   update public.workflow_runs set status = 'failed', error_code = code, updated_at = now(), finished_at = now() where id = run.id;
  end if;
 end if;
 return true;
end; $$;
revoke all on function public.finish_workflow_step(uuid, uuid, boolean, jsonb, text, bigint, jsonb, text) from public, anon;
grant execute on function public.finish_workflow_step(uuid, uuid, boolean, jsonb, text, bigint, jsonb, text) to authenticated;

-- אישור של נקודת עצירה (שלב שמות: השם שנבחר): רק כשהשלב והריצה מחכים לאישור. הריצה חוזרת ל-running, והשלב הבא יכול לרוץ
create or replace function public.approve_workflow_step(p_step_id uuid, p_approval jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); rid uuid;
begin
 if uid is null or p_approval is null or jsonb_typeof(p_approval) <> 'object' or pg_catalog.pg_column_size(p_approval) > 4000 then return false; end if;
 update public.workflow_steps s set approval = p_approval, status = 'succeeded', finished_at = now()
  from public.workflow_runs r
  where s.id = p_step_id and r.id = s.run_id and r.user_id = uid and s.status = 'awaiting_approval' and r.status = 'awaiting_approval'
  returning s.run_id into rid;
 if rid is null then return false; end if;
 update public.workflow_runs set status = 'running', updated_at = now() where id = rid;
 return true;
end; $$;
revoke all on function public.approve_workflow_step(uuid, jsonb) from public, anon;
grant execute on function public.approve_workflow_step(uuid, jsonb) to authenticated;

-- עצירה: שלבים שעוד לא התחילו מבוטלים. שלב שכבר רץ לא נעצר — הקריאה שלו כבר יצאה ("ביטול מונע התחלת שלבים חדשים ואינו
-- מבטיח ביטול קריאה שכבר נשלחה", מפרט התשתית, סעיף 6) — ותוצאתו תירשם, אבל הריצה נשארת cancelled. מחזירה את הסטטוס אחרי הפעולה
create or replace function public.cancel_workflow_run(p_run_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); st text;
begin
 if uid is null then return null; end if;
 select r.status into st from public.workflow_runs r where r.id = p_run_id and r.user_id = uid for update;
 if not found then return null; end if;
 if st in ('succeeded','cancelled') then return st; end if;
 update public.workflow_runs set status = 'cancelled', updated_at = now(), finished_at = now() where id = p_run_id;
 update public.workflow_steps set status = 'cancelled', finished_at = now() where run_id = p_run_id and status in ('queued','awaiting_approval');
 return 'cancelled';
end; $$;
revoke all on function public.cancel_workflow_run(uuid) from public, anon;
grant execute on function public.cancel_workflow_run(uuid) to authenticated;

-- ניסיון חוזר, בלחיצה של המשתמש: שלב שנכשל או שתוצאתו לא ידועה חוזר לתור, והריצה ל-running. זו ההחלטה של המשתמש — אחרי
-- outcome_unknown ייתכן שתמונה כבר נוצרה, והכרטיס בעמוד הריצה אומר את זה לפני הלחיצה
create or replace function public.retry_workflow_step(p_step_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); rid uuid;
begin
 if uid is null then return false; end if;
 update public.workflow_steps s set status = 'queued', error_code = null, attempt = 0, lease_owner = null, lease_until = null,
   started_at = null, finished_at = null
  from public.workflow_runs r
  where s.id = p_step_id and r.id = s.run_id and r.user_id = uid and s.status in ('failed','outcome_unknown') and r.status = 'failed'
  returning s.run_id into rid;
 if rid is null then return false; end if;
 update public.workflow_runs set status = 'running', error_code = null, finished_at = null, updated_at = now() where id = rid;
 return true;
end; $$;
revoke all on function public.retry_workflow_step(uuid) from public, anon;
grant execute on function public.retry_workflow_step(uuid) to authenticated;

-- פיצ'ר ההשראה (החלטות של אמיר, 10.12.2026; התוכנית והמימוש — שני פתקים ב-Ck): כפתור "תן לי השראה" במסך הבית ובעמוד פרויקט,
-- שמחזיר בדיוק 3 רעיונות. הפרטים: lib/inspiration/ ו-docs/ai-and-chat.md.

-- הפרופיל היצירתי: שדה טקסט חופשי אחד בהגדרות, אופציונלי. ריק — לא מולא. עד 10,000 תווים (החלטה של אמיר, 13.12.2026; קודם
-- 2,000), אותה תקרה כמו CREATIVE_PROFILE_MAX ב-lib/profile/creative.ts. creative_profile_version מושווה ב-save_creative_profile,
-- כמו brief_version בבריף, כדי שלשונית עם עותק ישן לא תדרוס טקסט חדש יותר (U5).
alter table public.profiles add column if not exists creative_profile text not null default '';
alter table public.profiles add column if not exists creative_profile_version integer not null default 0;
-- הבדיקה מוחלפת בכל הרצה, ולא נוספת רק כשהיא חסרה: במסד בייצור כבר יש בדיקה באותו שם עם 2,000, ו"הוסף אם חסר" היה משאיר
-- אותה — והשמירה של טקסט ארוך מ-2,000 הייתה נכשלת במסד למרות שהקוד מאשר אותו
alter table public.profiles drop constraint if exists profiles_creative_profile_length;
alter table public.profiles add constraint profiles_creative_profile_length check (char_length(creative_profile) <= 10000);

-- שומר את הפרופיל היצירתי אם הקורא ראה את הגרסה העדכנית, תחת נעילת שורה. שורת פרופיל שחסרה (משתמש מלפני הטריגר
-- handle_new_user) נוצרת כאן. מחזיר null בלי משתמש מחובר, ו-{conflict, version} אחרת.
create or replace function public.save_creative_profile(p_base_version integer, p_text text)
returns jsonb language plpgsql set search_path='' as $$
declare uid uuid := auth.uid(); cur public.profiles%rowtype;
begin
 if uid is null then return null; end if;
 insert into public.profiles(id) values (uid) on conflict (id) do nothing;
 select * into cur from public.profiles where id=uid for update;
 if cur.creative_profile_version <> p_base_version then
  return jsonb_build_object('conflict', true, 'version', cur.creative_profile_version);
 end if;
 update public.profiles set creative_profile=p_text, creative_profile_version=cur.creative_profile_version+1, updated_at=now()
 where id=uid returning * into cur;
 return jsonb_build_object('conflict', false, 'version', cur.creative_profile_version);
end; $$;
revoke all on function public.save_creative_profile(integer, text) from public, anon;
grant execute on function public.save_creative_profile(integer, text) to authenticated;

-- רעיונות שהוצעו. שורה לכל רעיון, שלוש לכל לחיצה, מוצמדות להודעת העוזר שהציגה אותן. משמשות לשלושה דברים: "כבר הוצע"
-- (5 האחרונים נשלחים למודל עם התגיות, כדי שלא יחזור עליהם), המשוב ("עוד מהכיוון הזה" / "לא בכיוון"), והמדף (saved_at).
-- הפרויקט נגזר מהשיחה בתוך save_inspiration_turn, לא מהלקוח (K12). התקרות כמו בבדיקה בקוד (parseInspiration ב-lib/inspiration/ideas.ts),
-- שמסרבת לרעיון ארוך מדי ולא חותכת אותו. question — השאלה שבסוף התשובה, זהה בשלוש השורות של אותה לחיצה.
-- הלקוח לא מוסיף ולא מוחק שורות: יצירה רק דרך save_inspiration_turn, ועדכון רק של feedback ו-saved_at (הרשאה ברמת עמודה).
create table if not exists public.ideas (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid references public.projects(id) on delete set null,
 conversation_id uuid not null references public.conversations(id) on delete cascade,
 message_id uuid not null references public.messages(id) on delete cascade,
 position smallint not null check (position between 1 and 3),
 title text not null check (char_length(title) between 1 and 80),
 pitch text not null check (char_length(pitch) between 1 and 600),
 why_you text not null check (char_length(why_you) between 1 and 300),
 first_step text not null check (char_length(first_step) between 1 and 300),
 adds text check (adds is null or char_length(adds) between 1 and 300),
 requires text check (requires is null or char_length(requires) between 1 and 300),
 domain text not null check (char_length(domain) between 1 and 80),
 medium text not null check (char_length(medium) between 1 and 80),
 emotion text not null check (char_length(emotion) between 1 and 80),
 question text not null check (char_length(question) between 1 and 300),
 feedback text check (feedback is null or feedback in ('more','less')),
 saved_at timestamptz,
 created_at timestamptz not null default now(),
 unique (message_id, position)
);
create index if not exists ideas_user_scope_idx on public.ideas(user_id, project_id, created_at desc);
create index if not exists ideas_saved_idx on public.ideas(user_id, saved_at desc) where saved_at is not null;
alter table public.ideas enable row level security;
drop policy if exists "Own ideas read" on public.ideas;
create policy "Own ideas read" on public.ideas for select using (auth.uid() = user_id);
drop policy if exists "Own ideas update" on public.ideas;
create policy "Own ideas update" on public.ideas for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke insert, update, delete on public.ideas from anon, authenticated;
grant update (feedback, saved_at) on public.ideas to authenticated;

-- תור השראה, בכתיבה אחת (D7): השאלה והתשובה כהודעות בשיחה (התשובה — הרעיונות כטקסט, כדי שהעוזר יראה אותם בהיסטוריה
-- ויוכל לפתח אותם), שלושת הרעיונות מוצמדים לתשובה, ושם השיחה — רק אם זה התור הראשון בה (נבדק תחת נעילת השיחה, כדי ששתי
-- לשוניות לא יחליטו שתיהן שזה הראשון). security definer, כי הלקוח לא מוסיף רעיונות בעצמו; לכן הבעלות על השיחה נבדקת כאן
-- במפורש, והפרויקט נלקח מהשיחה. בדיוק 3 רעיונות — אחרת שגיאה. מחזיר null כשהשיחה לא של הקורא, ואחרת את ההודעות והרעיונות.
create or replace function public.save_inspiration_turn(p_conversation_id uuid, p_prompt text, p_answer text, p_model text, p_title text, p_question text, p_ideas jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); conv public.conversations%rowtype; first_turn boolean; q public.messages%rowtype; a public.messages%rowtype;
begin
 if uid is null then return null; end if;
 select * into conv from public.conversations where id = p_conversation_id and user_id = uid for update;
 if not found then return null; end if;
 if coalesce(jsonb_typeof(p_ideas), '') <> 'array' or jsonb_array_length(p_ideas) <> 3 then raise exception 'invalid ideas'; end if;
 first_turn := not exists (select 1 from public.messages m where m.conversation_id = conv.id);
 insert into public.messages(conversation_id, role, content) values (conv.id, 'user', p_prompt) returning * into q;
 insert into public.messages(conversation_id, role, content, model) values (conv.id, 'assistant', p_answer, p_model) returning * into a;
 if first_turn and coalesce(p_title, '') <> '' then
  update public.conversations set title = left(p_title, 160) where id = conv.id;
 end if;
 insert into public.ideas(user_id, project_id, conversation_id, message_id, position, title, pitch, why_you, first_step, adds, requires,
   domain, medium, emotion, question)
 select uid, conv.project_id, conv.id, a.id, e.n::smallint, e.v->>'title', e.v->>'pitch', e.v->>'why_you', e.v->>'first_step',
   nullif(e.v->>'adds', ''), nullif(e.v->>'requires', ''), e.v->'tags'->>'domain', e.v->'tags'->>'medium', e.v->'tags'->>'emotion', p_question
 from jsonb_array_elements(p_ideas) with ordinality as e(v, n);
 return jsonb_build_object(
  'messages', jsonb_build_array(
    jsonb_build_object('id', q.id, 'role', q.role, 'content', q.content, 'created_at', q.created_at),
    jsonb_build_object('id', a.id, 'role', a.role, 'content', a.content, 'created_at', a.created_at)),
  -- שדות מפורשים (K6): בלי user_id, ‏conversation_id ו-project_id
  'ideas', (select jsonb_agg(jsonb_build_object('id', i.id, 'message_id', i.message_id, 'position', i.position, 'title', i.title,
    'pitch', i.pitch, 'why_you', i.why_you, 'first_step', i.first_step, 'adds', i.adds, 'requires', i.requires, 'domain', i.domain,
    'medium', i.medium, 'emotion', i.emotion, 'question', i.question, 'feedback', i.feedback, 'saved_at', i.saved_at) order by i.position)
   from public.ideas i where i.message_id = a.id));
end; $$;
revoke all on function public.save_inspiration_turn(uuid, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.save_inspiration_turn(uuid, text, text, text, text, text, jsonb) to authenticated;
