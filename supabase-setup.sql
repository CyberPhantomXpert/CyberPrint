-- CyberPrint - Supabase setup (free tier)
-- Run the WHOLE file at once: SQL Editor -> New query -> paste -> Run.
-- Safe to re-run.

-- 1. Jobs table --------------------------------------------------------------
create extension if not exists pgcrypto;

create table if not exists public.jobs (
  id           uuid primary key,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  customer_name text,
  file_name    text not null,
  file_path    text,                     -- set to null once the file is deleted
  file_type    text,
  file_deleted boolean not null default false,
  page_count   int  not null default 1 check (page_count between 1 and 500),
  copies       int  not null default 1 check (copies between 1 and 50),
  color_mode   text not null default 'bw'  check (color_mode in ('bw','color')),
  paper_size   text not null default 'A4',
  orientation  text not null default 'portrait' check (orientation in ('portrait','landscape')),
  status       text not null default 'pending',
  printed_at   timestamptz,              -- set by the print agent when it finishes
  print_error  text,                     -- set by the print agent on failure
  page_range   text,                     -- e.g. '2-5', set if customer selected a range
  batch_id     uuid,                     -- shared UUID for multi-document print requests
  batch_index  int not null default 1,   -- sequence order in the batch (1, 2, 3...)
  batch_total_files int not null default 1, -- total count of documents in the batch
  note         text,
  -- Set by the database trigger from public.shop_pricing, never by the browser.
  total_price  int not null default 0
);

-- upgrades, in case you already ran an earlier version of this file
alter table public.jobs add column if not exists file_deleted boolean not null default false;
alter table public.jobs add column if not exists printed_at   timestamptz;
alter table public.jobs add column if not exists print_error  text;
alter table public.jobs add column if not exists page_range   text;
alter table public.jobs add column if not exists batch_id     uuid;
alter table public.jobs add column if not exists batch_index  int default 1;
alter table public.jobs add column if not exists batch_total_files int default 1;
create index if not exists idx_jobs_batch_id on public.jobs(batch_id);
alter table public.jobs alter column file_path drop not null;

-- 1a. One authoritative price list. The customer may read it, but only the
-- operator can change it. Existing installations using the previous generated
-- price column are migrated to a trigger-managed value below.
create table if not exists public.shop_pricing (
  id          boolean primary key default true check (id),
  price_bw    int not null check (price_bw > 0 and price_bw <= 10000),
  price_color int not null check (price_color > 0 and price_color <= 10000),
  updated_at  timestamptz not null default now()
);

insert into public.shop_pricing (id, price_bw, price_color)
values (true, 5, 10)
on conflict (id) do nothing;

-- PostgreSQL generated columns cannot safely be switched to a lookup-backed
-- expression. Recreate this derived value so it is always priced server-side.
alter table public.jobs drop column if exists total_price;
alter table public.jobs add column total_price int not null default 0;

create or replace function public.set_job_total_price() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bw_price int;
  color_price int;
begin
  select price_bw, price_color into bw_price, color_price
  from public.shop_pricing where id = true;
  if bw_price is null or color_price is null then
    raise exception 'shop pricing is not configured';
  end if;
  new.total_price := new.page_count * new.copies *
    case when new.color_mode = 'color' then color_price else bw_price end;
  return new;
end;
$$;

drop trigger if exists trg_jobs_price on public.jobs;
create trigger trg_jobs_price before insert or update of page_count, copies, color_mode
  on public.jobs for each row execute function public.set_job_total_price();

update public.jobs
set total_price = page_count * copies *
  case when color_mode = 'color' then (select price_color from public.shop_pricing where id = true)
       else (select price_bw from public.shop_pricing where id = true) end;

-- 2. Keep updated_at fresh on every change -----------------------------------
create or replace function public.touch_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end; $$ language plpgsql;

drop trigger if exists trg_jobs_touch on public.jobs;
create trigger trg_jobs_touch before update on public.jobs
  for each row execute function public.touch_updated_at();

-- 3. Agent status table (heartbeat from the counter PC) -----------------------
create table if not exists public.agent_status (
  id         text primary key,
  last_seen  timestamptz not null default now(),
  printer    text,
  note       text
);

-- 4. Enable Row Level Security (RLS) -----------------------------------------
alter table public.jobs enable row level security;
alter table public.agent_status enable row level security;
alter table public.shop_pricing enable row level security;

-- Add the one Supabase user used by both the dashboard and the local print
-- agent. See README.md for the one-line setup command after creating it.
create table if not exists public.operators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.operators enable row level security;

create or replace function public.is_operator() returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.operators where user_id = auth.uid());
$$;

-- Customers may create only a pending request for a document stored under its
-- own UUID prefix. They cannot read, approve, alter, or cancel any job.
drop policy if exists "anon can create jobs" on public.jobs;
drop policy if exists "customers can create pending jobs" on public.jobs;
create policy "customers can create pending jobs" on public.jobs
  for insert to anon with check (
    status = 'pending'
    and customer_name is null
    and (note is null or note = 'FILE_DROP')
    and file_path like (id::text || '/%')
    and file_type in ('application/pdf', 'image/jpeg', 'image/png')
  );

drop policy if exists "anon can read pc share jobs" on public.jobs;
drop policy if exists "anon can track jobs" on public.jobs;
drop policy if exists "operator can read jobs" on public.jobs;
drop policy if exists "operator can update jobs" on public.jobs;
drop policy if exists "operators can manage jobs" on public.jobs;
create policy "operators can manage jobs" on public.jobs
  for all to authenticated
  using (public.is_operator())
  with check (public.is_operator());

-- The print agent signs in as this same operator user.
drop policy if exists "operator can read agent status" on public.agent_status;
drop policy if exists "agent can insert status" on public.agent_status;
drop policy if exists "agent can update status" on public.agent_status;
drop policy if exists "operators can manage agent status" on public.agent_status;
create policy "operators can manage agent status" on public.agent_status
  for all to authenticated
  using (public.is_operator())
  with check (public.is_operator());

drop policy if exists "customers can read pricing" on public.shop_pricing;
create policy "customers can read pricing" on public.shop_pricing
  for select to anon, authenticated using (true);
drop policy if exists "operators can manage pricing" on public.shop_pricing;
create policy "operators can manage pricing" on public.shop_pricing
  for all to authenticated
  using (public.is_operator())
  with check (public.is_operator());

-- 5. Private storage bucket and its access rules -----------------------------
insert into storage.buckets (id, name, public)
values ('jobs','jobs', false)
on conflict (id) do nothing;

update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png']
where id = 'jobs';

drop policy if exists "anon can upload job files" on storage.objects;
create policy "anon can upload job files" on storage.objects
  for insert to anon with check (
    bucket_id = 'jobs'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
  );

drop policy if exists "anon can update job files" on storage.objects;
drop policy if exists "anon can remove failed uploads" on storage.objects;
create policy "anon can remove failed uploads" on storage.objects
  for delete to anon using (
    bucket_id = 'jobs'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
  );

drop policy if exists "operator can read job files" on storage.objects;
drop policy if exists "operator can delete job files" on storage.objects;
drop policy if exists "anyone can read pc_shares" on storage.objects;
drop policy if exists "operators can manage job files" on storage.objects;
create policy "operators can manage job files" on storage.objects
  for all to authenticated
  using (bucket_id = 'jobs' and public.is_operator())
  with check (bucket_id = 'jobs' and public.is_operator());

-- 6. Tidy old status values, then lock the status rule -----------------------
update public.jobs set status = 'approved'
  where status not in ('pending','approved','printing','printed','rejected','cancelled','failed');

alter table public.jobs drop constraint if exists jobs_status_check;
alter table public.jobs add  constraint jobs_status_check
  check (status in ('pending','approved','printing','printed','rejected','cancelled','failed'));
