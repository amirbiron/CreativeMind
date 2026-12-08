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
with check (auth.uid() = user_id and (project_id is null or exists
(select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())));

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
alter table public.presentations enable row level security;
drop policy if exists "Own presentations" on public.presentations;
create policy "Own presentations" on public.presentations for all using(auth.uid()=user_id)
with check(auth.uid()=user_id and (project_id is null or exists(select 1 from public.projects p where p.id=project_id and p.user_id=auth.uid())));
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
alter table public.storyboards enable row level security;
drop policy if exists "Own storyboards" on public.storyboards;
create policy "Own storyboards" on public.storyboards for all using(auth.uid()=user_id)
with check(auth.uid()=user_id and (project_id is null or exists(select 1 from public.projects p where p.id=project_id and p.user_id=auth.uid())));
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
 create policy "Users manage own assets" on public.assets for all using(auth.uid()=user_id) with check(auth.uid()=user_id and (project_id is null or exists(select 1 from public.projects p where p.id=project_id and p.user_id=auth.uid())));
 drop policy if exists "Users manage own generations" on public.generations;
 create policy "Users manage own generations" on public.generations for all using(auth.uid()=user_id) with check(auth.uid()=user_id and (project_id is null or exists(select 1 from public.projects p where p.id=project_id and p.user_id=auth.uid())));
 