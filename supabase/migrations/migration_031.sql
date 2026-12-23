-- migration_031.sql
-- Record when a test email last went out with the saved email settings (#106).
--
-- The setup wizard won't show the invite link until one has, because members
-- can't sign in to an app that can't email them a link. Empty means the current
-- domain and key haven't been tried successfully yet.
--
-- Safe to run more than once.

ALTER TABLE public.email_settings ADD COLUMN IF NOT EXISTS tested_at timestamptz;

INSERT INTO public.applied_migrations (id) VALUES ('031') ON CONFLICT (id) DO NOTHING;
