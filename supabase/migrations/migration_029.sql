-- migration_029.sql
-- Let the app store its own email settings (#106).
--
-- The Resend key and the club's email addresses could only be set in Vercel,
-- where a change needs a redeploy before it takes effect. The setup wizard will
-- save them here instead. A setting left empty falls back to the matching
-- Vercel environment variable, so an existing club needs no changes.
--
-- Server-only: this table holds a secret key. RLS is enabled with no policies,
-- and the browser roles have no grants on it either. It's separate from
-- club_settings because signed-in members' browsers can read that table.
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.email_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  resend_api_key text,
  from_email text,
  reply_to_email text,
  alert_email text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.email_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.email_settings FROM anon, authenticated;
GRANT ALL ON TABLE public.email_settings TO service_role;

INSERT INTO public.applied_migrations (id) VALUES ('029') ON CONFLICT (id) DO NOTHING;
