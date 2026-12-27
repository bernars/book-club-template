-- migration_032.sql
-- The club's time zone (#313), so the app knows what day it is for the club.
--
-- Clubs that have already finished setup get Pacific Time, which is what the
-- app used before. An admin can change it in Admin Settings. A club still in
-- setup stays empty, and the schedule step suggests the organizer's own.
--
-- Safe to run more than once.

ALTER TABLE public.club_settings ADD COLUMN IF NOT EXISTS time_zone text;

UPDATE public.club_settings
SET time_zone = 'America/Los_Angeles'
WHERE time_zone IS NULL AND setup_completed_at IS NOT NULL;

INSERT INTO public.applied_migrations (id) VALUES ('032') ON CONFLICT (id) DO NOTHING;
