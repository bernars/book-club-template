-- ─────────────────────────────────────────────────────────────────────────────
-- Row-Level Security Policies for Book Club App
--
-- Role model:
--   - SELECT policies use `to anon` so unsigned-in visitors can read pool data
--   - All writes (INSERT/UPDATE/DELETE) use `to authenticated` — signing in is
--     required to express interest, RSVP, rate a meeting, vote, or respond to
--     a poll. createBrowserClient (@supabase/ssr) automatically attaches the
--     user JWT when a session exists, switching the role from anon to
--     authenticated. `to anon` write policies are invisible to signed-in members.
--   - Admin-controlled tables (meetings, members, club_settings) are read-only
--     from the browser;
--     all writes go through API routes using the service role key, which bypasses
--     RLS entirely.
--
-- !! IMPORTANT: This file is a reference doc, not an execution log. !!
-- It is NOT re-run when policies change. Any new or modified policy must
-- also be applied via a numbered migration file (migration_NNN.sql) run
-- once in the Supabase SQL editor. Updating only this file will leave the
-- live database out of sync. This has caused multiple silent failures:
--   - Missing UPDATE policy on book_interests → fixed in migration_009
--   - Missing INSERT policy on book_interests → fixed in migration_011
--   - All write policies using wrong role (anon vs authenticated) → fixed in migration_012
-- ─────────────────────────────────────────────────────────────────────────────

-- Enable RLS on all tables
alter table members                 enable row level security;
alter table books                   enable row level security;
alter table meetings                enable row level security;
alter table meeting_ratings         enable row level security;
alter table meeting_rsvps           enable row level security;
alter table book_interests          enable row level security;
alter table schedule_polls          enable row level security;
alter table schedule_poll_responses enable row level security;
alter table email_reminders         enable row level security;
alter table discussion_questions    enable row level security;
alter table question_upvotes        enable row level security;
alter table cron_runs               enable row level security;
alter table email_settings          enable row level security;
alter table sign_in_emails          enable row level security;

-- ── members ──────────────────────────────────────────────────────────────────
-- Read-only from the browser. All writes go through API routes (service role).
-- A member reads only their own row (migration_026): rows carry email,
-- auth_user_id and admin flags. Other members reach pages by name, through
-- server components (#232, #240).

create policy "members: member reads own"
  on members for select
  to authenticated
  using (auth_user_id = auth.uid());

-- ── books ─────────────────────────────────────────────────────────────────────
-- Sign-in required to read or suggest. Edits and deletes are admin-only
-- (service role via API routes). Suggesting a book goes through
-- POST /api/books (supabaseAdmin) — the INSERT policy below is not currently
-- exercised but kept for accuracy.

create policy "books: authenticated can read"
  on books for select
  to authenticated
  using (true);

-- ── meetings ─────────────────────────────────────────────────────────────────
-- Read-only from the browser.
-- Creating, updating (book assignment, mark complete, etc.) and deleting
-- are all done through admin API routes using the service role key.
-- Exception: host sign-up updates host_id — that goes through an API route too.

create policy "meetings: authenticated can read"
  on meetings for select
  to authenticated
  using (true);

-- ── meeting_ratings ───────────────────────────────────────────────────────────
-- A member reads and writes only their own ratings (migration_026): a rating
-- can carry a private reaction. The club's ratings reach pages through server
-- components, with private reactions blanked (#232, #240).

-- Owner-scoped (migration_020). FOR ALL, so it also covers reading your own.
create policy "meeting_ratings: member writes own"
  on meeting_ratings for all
  to authenticated
  using      (member_id = (select id from members where auth_user_id = auth.uid()))
  with check (member_id = (select id from members where auth_user_id = auth.uid()));

-- ── meeting_rsvps ─────────────────────────────────────────────────────────────
-- Members can read all RSVPs, submit and update their own.
-- Writes require sign-in (authenticated role).

alter table meeting_rsvps enable row level security;

create policy "meeting_rsvps: authenticated can read"
  on meeting_rsvps for select
  to authenticated
  using (true);

-- Owner-scoped writes (migration_020): a member may only write their own row.
create policy "meeting_rsvps: member writes own"
  on meeting_rsvps for all
  to authenticated
  using      (member_id = (select id from members where auth_user_id = auth.uid()))
  with check (member_id = (select id from members where auth_user_id = auth.uid()));

-- ── schedule_polls ────────────────────────────────────────────────────────────
-- Read-only from the browser. Admin creates polls via API routes.

create policy "schedule_polls: authenticated can read"
  on schedule_polls for select
  to authenticated
  using (true);

-- ── schedule_poll_responses ───────────────────────────────────────────────────
-- Members can read all responses, submit and update their own.
-- Writes require sign-in (authenticated role).

create policy "schedule_poll_responses: authenticated can read"
  on schedule_poll_responses for select
  to authenticated
  using (true);

-- Owner-scoped writes (migration_020): a member may only write their own row.
create policy "schedule_poll_responses: member writes own"
  on schedule_poll_responses for all
  to authenticated
  using      (member_id = (select id from members where auth_user_id = auth.uid()))
  with check (member_id = (select id from members where auth_user_id = auth.uid()));

-- ── book_interests ────────────────────────────────────────────────────────────
-- A member reads and writes only their own interests (migration_026): a row can
-- carry a read note. Interest names and counts reach pages through server
-- components (#232, #240).

-- Owner-scoped (migration_020). FOR ALL, so it also covers reading your own.
create policy "book_interests: member writes own"
  on book_interests for all
  to authenticated
  using      (member_id = (select id from members where auth_user_id = auth.uid()))
  with check (member_id = (select id from members where auth_user_id = auth.uid()));

-- ── ranked_votes ──────────────────────────────────────────────────────────────
-- Ballots are written only by the service-role API (POST
-- /api/vote-rounds/[id]/vote, which enforces the voting window). A member reads
-- only their own ballot (migration_026), so ballots stay secret until the round
-- closes.

create policy "ranked_votes: member reads own"
  on ranked_votes for select
  to authenticated
  using (member_id = (select id from members where auth_user_id = auth.uid()));

-- ── shelf_entries ─────────────────────────────────────────────────────────────
-- A member reads and writes only their own shelf. Other members' visible
-- entries reach pages through server components, without their notes
-- (#232, #240); migration_026 removed the browser read of them.

create policy "member reads own shelf"
  on shelf_entries for select
  using (member_id = (select id from members where auth_user_id = auth.uid()));

-- No separate WITH CHECK: Postgres applies USING to new rows too.
create policy "member writes own shelf"
  on shelf_entries for all
  using (member_id = (select id from members where auth_user_id = auth.uid()));

-- ── email_reminders ───────────────────────────────────────────────────────────
-- Server-only table. No browser access needed.

create policy "email_reminders: no anon access"
  on email_reminders for select
  to anon
  using (false);

-- ── club_settings ─────────────────────────────────────────────────────────────
-- Admin-controlled (migration_016). One row. Read-only from the browser; writes
-- go through an admin-gated API route with the service role key. In practice
-- server components read it through supabaseAdmin, which bypasses RLS entirely.

create policy "Club settings are viewable by members"
  on club_settings for select
  to authenticated
  using (true);

-- ── discussion_questions ──────────────────────────────────────────────────────
-- Read-only from the browser. getDiscussionQuestions (lib/data.ts) reads this
-- table (and joined question_upvotes) as the authenticated role. All writes go
-- through API routes using the service role key, which bypasses RLS. Added in
-- migration_018 — these two tables predated the numbered-migration discipline
-- and shipped with RLS disabled (rls_disabled_in_public advisor).

create policy "discussion_questions: authenticated can read"
  on discussion_questions for select
  to authenticated
  using (true);

-- ── question_upvotes ──────────────────────────────────────────────────────────
-- Read-only from the browser (joined into the getDiscussionQuestions read).
-- All writes go through API routes using the service role key.

create policy "question_upvotes: authenticated can read"
  on question_upvotes for select
  to authenticated
  using (true);

-- ── cron_runs ─────────────────────────────────────────────────────────────────
-- Service-role only, by design — there are intentionally NO policies here.
-- The scheduled jobs (reminders, vote-cron) upsert their last-run heartbeat, and
-- the admin Setup checks API reads it; both use the service role, which bypasses
-- RLS. With RLS enabled and no policies, the browser (anon + authenticated) is
-- denied all access. Documented here on purpose: a policy-less table is exactly
-- the kind that a policy-migration sweep skips (it has nothing to migrate), which
-- is how discussion_questions/question_upvotes once shipped exposed. Added in
-- migration_022 (#105).

-- ── email_settings ────────────────────────────────────────────────────────────
-- Server-only, by design: there are intentionally NO policies here, and the anon
-- and authenticated roles have no grants either. It holds the club's Resend key.
-- Only lib/email-config.ts reads it, with the service role. Added in
-- migration_029 (#106).

-- ── sign_in_emails ────────────────────────────────────────────────────────────
-- Server-only, by design: there are intentionally NO policies here, and the anon
-- and authenticated roles have no grants either. Only lib/sign-in-email.ts uses
-- it, with the service role, to limit sign-in emails. Added in migration_030
-- (#106).
