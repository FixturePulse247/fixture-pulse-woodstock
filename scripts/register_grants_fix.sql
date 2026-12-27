-- Brickies Soccer School Register - one-time permission fix
-- Project: fixture-pulse-woodstock (https://pokrvfudgpjpbcsfsdux.supabase.co)
--
-- Run this once in the Supabase dashboard SQL editor for that project.
--
-- Why: register_schema.sql created the RLS policies for the anon role but
-- not the table-level GRANTs. PostgREST checks the table GRANT first, so
-- every anon request to the three register tables fails with
-- 42501 "permission denied for table ..." (verified 27 Dec 2026), while
-- the older bookings table - which has the grants - reads fine.
-- Until this is run, the live register page cannot load or save its data
-- and the Saturday Register-to-Payments sync cannot read attendance.
-- The GRANTs below mirror what the bookings table already has; the RLS
-- policies from register_schema.sql then control row access as intended.

grant select, insert, update, delete on public.register_children   to anon;
grant select, insert, update, delete on public.register_sessions   to anon;
grant select, insert, update, delete on public.register_attendance to anon;

-- Identity columns: the live page inserts new children/sessions, so anon
-- also needs usage on the id sequences.
grant usage, select on all sequences in schema public to anon;
