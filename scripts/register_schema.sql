-- Brickies Soccer School Register — Supabase schema
-- Project: fixture-pulse-woodstock (https://pokrvfudgpjpbcsfsdux.supabase.co)
-- Run this once in the Supabase dashboard SQL editor for that project.
-- It creates the three tables behind fixturepulse.co.uk/soccerschoolregister
-- with the same public anon read/insert/update/delete pattern as the
-- Woodstock bookings table, and seeds the 26 children and 30 Saturday
-- sessions (2 Jan - 24 Jul 2027) from the Muse Soccer School Register.
--
-- The Saturday 12:00 Register-to-Payments sync should read attendance
-- from register_attendance: a child counts as attending a month if they
-- have a row (status 'present' or 'taster') whose session_date falls in
-- that month. Children are matched to the Payments page by name.

create table if not exists public.register_children (
  id bigint generated always as identity primary key,
  name text not null unique,
  year_group text check (year_group in ('nursery','reception','yr1','yr2','yr3')),
  is_coach_child boolean not null default false,
  joined_on date,
  created_at timestamptz not null default now()
);

create table if not exists public.register_sessions (
  id bigint generated always as identity primary key,
  session_date date not null unique
);

create table if not exists public.register_attendance (
  id bigint generated always as identity primary key,
  child_id bigint not null references public.register_children(id) on delete cascade,
  session_date date not null,
  status text not null check (status in ('present','taster')),
  created_at timestamptz not null default now(),
  unique (child_id, session_date)
);

alter table public.register_children enable row level security;
alter table public.register_sessions enable row level security;
alter table public.register_attendance enable row level security;

-- Table-level grants for the anon role. RLS policies alone are not
-- enough: PostgREST checks the GRANT first and returns 42501
-- "permission denied" without it (found 27 Dec 2026 - the bookings
-- table works because it has these grants). The one-time fix for a
-- database already created from the earlier version of this file is
-- scripts/register_grants_fix.sql.
grant select, insert, update, delete on public.register_children   to anon;
grant select, insert, update, delete on public.register_sessions   to anon;
grant select, insert, update, delete on public.register_attendance to anon;
grant usage, select on all sequences in schema public to anon;

-- Public anon access, mirroring the bookings table's approach.
create policy "register_children anon read"   on public.register_children for select to anon using (true);
create policy "register_children anon insert" on public.register_children for insert to anon with check (true);
create policy "register_children anon update" on public.register_children for update to anon using (true) with check (true);
create policy "register_children anon delete" on public.register_children for delete to anon using (true);

create policy "register_sessions anon read"   on public.register_sessions for select to anon using (true);
create policy "register_sessions anon insert" on public.register_sessions for insert to anon with check (true);
create policy "register_sessions anon update" on public.register_sessions for update to anon using (true) with check (true);
create policy "register_sessions anon delete" on public.register_sessions for delete to anon using (true);

create policy "register_attendance anon read"   on public.register_attendance for select to anon using (true);
create policy "register_attendance anon insert" on public.register_attendance for insert to anon with check (true);
create policy "register_attendance anon update" on public.register_attendance for update to anon using (true) with check (true);
create policy "register_attendance anon delete" on public.register_attendance for delete to anon using (true);

-- Seed: 26 children, names exactly as stored on the Muse register.
insert into public.register_children (name, year_group, is_coach_child) values
  ('Ivy Jones - Our Kids (yr3)', 'yr3', true),
  ('Tommy Jones - our Kids (rec)', 'reception', true),
  ('Albie Lawrence - our kids (yr1)', 'yr1', true),
  ('Elsie - Lawrence - Our Kids (yr3)', 'yr3', true),
  ('Rowan (nurs)', 'nursery', false),
  ('Lennie (rec)', 'reception', false),
  ('Malakai (rec)', 'reception', false),
  ('Mylo (rec)', 'reception', false),
  ('Rafferty (rec)', 'reception', false),
  ('Albert (yr1)', 'yr1', false),
  ('Arthur (yr1)', 'yr1', false),
  ('David (yr1)', 'yr1', false),
  ('Gayson (yr1)', 'yr1', false),
  ('Henry (yr1)', 'yr1', false),
  ('Teddy (yr1)', 'yr1', false),
  ('Alfie (yr2)', 'yr2', false),
  ('Gabriel (yr2)', 'yr2', false),
  ('Jude (yr2)', 'yr2', false),
  ('Leonid (yr2)', 'yr2', false),
  ('Albie B - (yr3)', 'yr3', false),
  ('Ashton (yr3)', 'yr3', false),
  ('Franklin (yr3)', 'yr3', false),
  ('Archie', null, false),
  ('Hudson', null, false),
  ('Isla', null, false),
  ('Mason', null, false)
on conflict (name) do nothing;

-- Seed: 30 Saturday sessions, 2 Jan - 24 Jul 2027.
insert into public.register_sessions (session_date) values
  ('2027-01-02'), ('2027-01-09'), ('2027-01-16'), ('2027-01-23'), ('2027-01-30'),
  ('2027-02-06'), ('2027-02-13'), ('2027-02-20'), ('2027-02-27'),
  ('2027-03-06'), ('2027-03-13'), ('2027-03-20'), ('2027-03-27'),
  ('2027-04-03'), ('2027-04-10'), ('2027-04-17'), ('2027-04-24'),
  ('2027-05-01'), ('2027-05-08'), ('2027-05-15'), ('2027-05-22'), ('2027-05-29'),
  ('2027-06-05'), ('2027-06-12'), ('2027-06-19'), ('2027-06-26'),
  ('2027-07-03'), ('2027-07-10'), ('2027-07-17'), ('2027-07-24')
on conflict (session_date) do nothing;
