create extension if not exists pgcrypto;
create table if not exists public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  timestamp text not null,
  goal text,
  focus integer,
  "durationMin" integer,
  score double precision,
  reason text,
  unique (user_id,timestamp)
);
alter table public.focus_sessions enable row level security;
drop policy if exists "user can read own sessions" on public.focus_sessions;
create policy "user can read own sessions" on public.focus_sessions for select to authenticated using (auth.uid() = user_id);
drop policy if exists "user can insert own sessions" on public.focus_sessions;
create policy "user can insert own sessions" on public.focus_sessions for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "user can update own sessions" on public.focus_sessions;
create policy "user can update own sessions" on public.focus_sessions for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- Fresh Supabase project recommended. Audit and drop all legacy permissive policies before migration.
revoke all on public.focus_sessions from anon;
grant select, insert, update on public.focus_sessions to authenticated;
