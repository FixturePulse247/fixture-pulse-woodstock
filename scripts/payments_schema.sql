-- Brickies Soccer School Payments - Supabase schema
-- Project: fixture-pulse-woodstock (https://pokrvfudgpjpbcsfsdux.supabase.co)
-- Run this once in the Supabase dashboard SQL editor for that project.
-- Creates the monthly payments table behind thepulsenetwork.co.uk/soccerschoolpayments
-- with the same public anon read/insert/update/delete pattern as the
-- register tables. Children, sessions and attendance stay in the
-- register_* tables and are read live by the payments page.

create table if not exists public.payments_monthly (
  id bigint generated always as identity primary key,
  child_id bigint not null references public.register_children(id) on delete cascade,
  month text not null,
  paid boolean not null default false,
  paid_at timestamptz,
  amount_pence integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (child_id, month)
);

alter table public.payments_monthly enable row level security;

grant select, insert, update, delete on public.payments_monthly to anon;
grant usage, select on all sequences in schema public to anon;

create policy "payments_monthly anon read"   on public.payments_monthly for select to anon using (true);
create policy "payments_monthly anon insert" on public.payments_monthly for insert to anon with check (true);
create policy "payments_monthly anon update" on public.payments_monthly for update to anon using (true) with check (true);
create policy "payments_monthly anon delete" on public.payments_monthly for delete to anon using (true);
