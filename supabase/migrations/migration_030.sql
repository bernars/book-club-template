-- migration_030.sql
-- Record the sign-in emails the app sends, so it can limit them (#106).
--
-- Supabase limits how often its own sign-in emails go out, but not the links
-- the app asks it to create and then emails itself. The app counts these rows
-- to allow one email a minute per member and 30 an hour for the club.
--
-- The primary key is what stops two requests at the same moment from both
-- sending: only one can insert a row for that member and minute. The app
-- deletes rows once they're a day old.
--
-- Server-only: RLS is enabled with no policies, and the browser roles have no
-- grants.
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.sign_in_emails (
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  sent_minute timestamptz NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, sent_minute)
);

ALTER TABLE public.sign_in_emails ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.sign_in_emails FROM anon, authenticated;
GRANT ALL ON TABLE public.sign_in_emails TO service_role;

INSERT INTO public.applied_migrations (id) VALUES ('030') ON CONFLICT (id) DO NOTHING;
