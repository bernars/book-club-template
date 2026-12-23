-- migration_028.sql
-- Record which database updates this database has had (#199).
--
-- Migrations 021 and 022 were never run on the live database, and nothing
-- noticed for two months (#252). From here on, each migration in this folder
-- ends by recording its own number in applied_migrations, and Admin →
-- Diagnostics → Setup checks names any expected update that's missing.
--
-- Service-role only: RLS is enabled with no policies, denying all browser access.
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.applied_migrations (
  id text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.applied_migrations ENABLE ROW LEVEL SECURITY;

-- Every migration ends with this line, using its own number.
INSERT INTO public.applied_migrations (id) VALUES ('028') ON CONFLICT (id) DO NOTHING;
