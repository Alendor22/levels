-- Apply in Supabase SQL editor. No public access to narration assets.
create table if not exists public.audio_products (
 sku text primary key, title text not null, price_cents integer check(price_cents>=0), active boolean not null default false, stripe_price_id text unique
);
create table if not exists public.audio_entitlements (
 user_id uuid not null references auth.users(id) on delete cascade,
 sku text not null references public.audio_products(sku), granted_at timestamptz not null default now(), primary key(user_id,sku)
);
create table if not exists public.narration_assets (
 focus_level integer not null check(focus_level between 1 and 35), segment integer not null check(segment between 1 and 9), object_path text not null unique, approved_at timestamptz not null default now(), primary key(focus_level,segment)
);
alter table public.audio_products enable row level security;
alter table public.audio_entitlements enable row level security;
alter table public.narration_assets enable row level security;
create policy "active catalog" on public.audio_products for select using(active);
create policy "own entitlements" on public.audio_entitlements for select to authenticated using(auth.uid()=user_id);
insert into public.audio_products(sku,title)
select 'narration-focus-'||n, 'Onyx narration — Focus '||n from generate_series(1,35) n on conflict do nothing;
insert into public.audio_products(sku,title) values ('noise-advanced','Advanced colored noise'),('soundscapes','Natural soundscapes'),('harmonics-advanced','Advanced harmonics'),('phase-advanced','Advanced phase modulation'),('duration-extended','Extended sessions') on conflict do nothing;
insert into storage.buckets(id,name,public) values ('levels-narration','levels-narration',false) on conflict(id) do update set public=false;
