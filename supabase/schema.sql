-- ─────────────────────────────────────────────────────────────────────────────
-- Consolidated fresh-install schema for the book club app (#104).
--
-- A structure-only pg_dump of the production public schema (no data), verified
-- by building a fresh Supabase project from it. Run this once in a new
-- project's SQL editor, then supabase/seed.sql for fictional starter data.
--
-- Three manual edits were made to the raw dump so it runs cleanly on a fresh
-- Supabase project:
--   * removed the psql \restrict / \unrestrict lines (not valid in the SQL editor)
--   * CREATE SCHEMA public -> CREATE SCHEMA IF NOT EXISTS public (already exists)
--   * removed ALTER DEFAULT PRIVILEGES / GRANT ON SCHEMA lines that Supabase
--     manages itself and the editor role can't set
-- Regenerate with: pg_dump --schema=public --schema-only --no-owner <db-url>
-- ─────────────────────────────────────────────────────────────────────────────

--
-- PostgreSQL database dump
--


-- Dumped from database version 17.6
-- Dumped by pg_dump version 17.11 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA IF NOT EXISTS public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--



SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: book_interests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.book_interests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    book_id uuid NOT NULL,
    member_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    already_read boolean DEFAULT false NOT NULL,
    read_note text,
    is_interested boolean DEFAULT true NOT NULL,
    dismissed boolean DEFAULT false NOT NULL
);


--
-- Name: books; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.books (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    author text NOT NULL,
    cover_url text,
    description text,
    source text,
    suggested_by uuid,
    suggestion_note text,
    created_at timestamp with time zone DEFAULT now(),
    is_nonfiction boolean DEFAULT false,
    archived boolean DEFAULT false NOT NULL
);


--
-- Name: club_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.club_settings (
    id boolean DEFAULT true NOT NULL,
    meeting_ordinal text DEFAULT 'first'::text NOT NULL,
    meeting_weekday smallint DEFAULT 6 NOT NULL,
    runway_months smallint DEFAULT 12 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    meeting_interval_months smallint DEFAULT 1 NOT NULL,
    meeting_anchor_month smallint DEFAULT 0 NOT NULL,
    join_code text DEFAULT replace((gen_random_uuid())::text, '-'::text, ''::text) NOT NULL,
    club_name text,
    library_name text,
    library_search_url text,
    library_author_search_url text,
    setup_completed_at timestamp with time zone,
    join_request_emailed_at timestamp with time zone,
    time_zone text,
    CONSTRAINT club_settings_id_check CHECK (id),
    CONSTRAINT club_settings_meeting_anchor_month_check CHECK (((meeting_anchor_month >= 0) AND (meeting_anchor_month <= 11))),
    CONSTRAINT club_settings_meeting_interval_months_check CHECK ((meeting_interval_months = ANY (ARRAY[1, 2, 3, 4, 6, 12]))),
    CONSTRAINT club_settings_meeting_ordinal_check CHECK ((meeting_ordinal = ANY (ARRAY['first'::text, 'second'::text, 'third'::text, 'fourth'::text, 'last'::text]))),
    CONSTRAINT club_settings_meeting_weekday_check CHECK (((meeting_weekday >= 0) AND (meeting_weekday <= 6))),
    CONSTRAINT club_settings_runway_months_check CHECK (((runway_months >= 1) AND (runway_months <= 24)))
);


--
-- Name: TABLE club_settings; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.club_settings IS 'Single row (id is always true). Admin-controlled: read-only from the browser, writes go through API routes with the service role key.';


--
-- Name: discussion_questions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.discussion_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    meeting_id uuid NOT NULL,
    question_text text NOT NULL,
    asked_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: email_reminders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_reminders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    meeting_id uuid NOT NULL,
    reminder_type text NOT NULL,
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT email_reminders_reminder_type_check CHECK ((reminder_type = ANY (ARRAY['two_weeks'::text, 'two_days'::text, 'rating_prompt'::text])))
);


--
-- Name: meeting_ratings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.meeting_ratings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    meeting_id uuid NOT NULL,
    member_id uuid NOT NULL,
    stars integer,
    reaction text,
    created_at timestamp with time zone DEFAULT now(),
    reaction_is_private boolean DEFAULT false NOT NULL,
    CONSTRAINT meeting_ratings_stars_check CHECK (((stars >= 1) AND (stars <= 5)))
);


--
-- Name: meeting_rsvps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.meeting_rsvps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    meeting_id uuid NOT NULL,
    member_id uuid NOT NULL,
    status text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT meeting_rsvps_status_check CHECK ((status = ANY (ARRAY['yes'::text, 'no'::text])))
);


--
-- Name: meetings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.meetings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    date date NOT NULL,
    book_id uuid,
    host_id uuid,
    status text DEFAULT 'upcoming'::text NOT NULL,
    discussion_notes text,
    created_at timestamp with time zone DEFAULT now(),
    host_notes text,
    start_time time without time zone,
    date_changed_at timestamp with time zone,
    CONSTRAINT meetings_status_check CHECK ((status = ANY (ARRAY['upcoming'::text, 'completed'::text, 'cancelled'::text])))
);


--
-- Name: members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    auth_user_id uuid,
    is_admin boolean DEFAULT false NOT NULL,
    pending_approval boolean DEFAULT false NOT NULL
);


--
-- Name: question_upvotes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.question_upvotes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    question_id uuid NOT NULL,
    member_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: ranked_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ranked_votes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_id uuid NOT NULL,
    member_id uuid NOT NULL,
    rank_1_book_id uuid,
    rank_2_book_id uuid,
    rank_3_book_id uuid,
    submitted_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: schedule_poll_responses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_poll_responses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    poll_id uuid NOT NULL,
    member_id uuid NOT NULL,
    available_dates date[] NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: schedule_polls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_polls (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    meeting_id uuid NOT NULL,
    proposed_dates date[] NOT NULL,
    is_open boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: shelf_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shelf_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    member_id uuid NOT NULL,
    book_id uuid NOT NULL,
    state text NOT NULL,
    rating_tier integer,
    personal_note text,
    is_visible_to_club boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_date date,
    CONSTRAINT shelf_entries_rating_tier_check CHECK (((rating_tier >= 1) AND (rating_tier <= 5))),
    CONSTRAINT shelf_entries_state_check CHECK ((state = ANY (ARRAY['want_to_read'::text, 'currently_reading'::text, 'on_pause'::text, 'left_behind'::text, 'read'::text])))
);


--
-- Name: shelf_entry_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shelf_entry_tags (
    shelf_entry_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    member_id uuid NOT NULL,
    name text NOT NULL,
    is_public boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: vote_emails; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vote_emails (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_id uuid NOT NULL,
    email_type text NOT NULL,
    sent_at timestamp with time zone DEFAULT now(),
    CONSTRAINT vote_emails_email_type_check CHECK ((email_type = ANY (ARRAY['suggestion_opens'::text, 'vote_opens'::text, 'quorum_warning'::text, 'winner'::text])))
);


--
-- Name: vote_round_nominations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vote_round_nominations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_id uuid NOT NULL,
    book_id uuid NOT NULL,
    interest_count_snapshot integer DEFAULT 0 NOT NULL
);


--
-- Name: vote_rounds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vote_rounds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_meeting_id uuid,
    suggestion_opens_at timestamp with time zone,
    suggestion_closes_at timestamp with time zone,
    vote_opens_at timestamp with time zone NOT NULL,
    vote_closes_at timestamp with time zone NOT NULL,
    extended_closes_at timestamp with time zone,
    status text DEFAULT 'voting'::text NOT NULL,
    winner_book_id uuid,
    created_at timestamp with time zone DEFAULT now(),
    rcv_trace jsonb,
    CONSTRAINT vote_rounds_status_check CHECK ((status = ANY (ARRAY['suggesting'::text, 'voting'::text, 'extended'::text, 'complete'::text, 'fallback'::text])))
);


--
-- Name: COLUMN vote_rounds.rcv_trace; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vote_rounds.rcv_trace IS 'Round-by-round RCV trace ({ total_votes, majority_threshold, rounds[] }) captured at close time. NULL on fallback rounds and on rounds closed before migration 013.';


--
-- Name: book_interests book_interests_book_id_member_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_interests
    ADD CONSTRAINT book_interests_book_id_member_id_key UNIQUE (book_id, member_id);


--
-- Name: book_interests book_interests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_interests
    ADD CONSTRAINT book_interests_pkey PRIMARY KEY (id);


--
-- Name: books books_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_pkey PRIMARY KEY (id);


--
-- Name: books books_title_author_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_title_author_key UNIQUE (title, author);


--
-- Name: club_settings club_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.club_settings
    ADD CONSTRAINT club_settings_pkey PRIMARY KEY (id);


--
-- Name: discussion_questions discussion_questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.discussion_questions
    ADD CONSTRAINT discussion_questions_pkey PRIMARY KEY (id);


--
-- Name: email_reminders email_reminders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_reminders
    ADD CONSTRAINT email_reminders_pkey PRIMARY KEY (id);


--
-- Name: meeting_ratings meeting_ratings_meeting_id_member_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_ratings
    ADD CONSTRAINT meeting_ratings_meeting_id_member_id_key UNIQUE (meeting_id, member_id);


--
-- Name: meeting_ratings meeting_ratings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_ratings
    ADD CONSTRAINT meeting_ratings_pkey PRIMARY KEY (id);


--
-- Name: meeting_rsvps meeting_rsvps_meeting_id_member_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_rsvps
    ADD CONSTRAINT meeting_rsvps_meeting_id_member_id_key UNIQUE (meeting_id, member_id);


--
-- Name: meeting_rsvps meeting_rsvps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_rsvps
    ADD CONSTRAINT meeting_rsvps_pkey PRIMARY KEY (id);


--
-- Name: meetings meetings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_pkey PRIMARY KEY (id);


--
-- Name: members members_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.members
    ADD CONSTRAINT members_email_key UNIQUE (email);


--
-- Name: members members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.members
    ADD CONSTRAINT members_pkey PRIMARY KEY (id);


--
-- Name: question_upvotes question_upvotes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.question_upvotes
    ADD CONSTRAINT question_upvotes_pkey PRIMARY KEY (id);


--
-- Name: question_upvotes question_upvotes_question_id_member_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.question_upvotes
    ADD CONSTRAINT question_upvotes_question_id_member_id_key UNIQUE (question_id, member_id);


--
-- Name: ranked_votes ranked_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ranked_votes
    ADD CONSTRAINT ranked_votes_pkey PRIMARY KEY (id);


--
-- Name: ranked_votes ranked_votes_round_id_member_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ranked_votes
    ADD CONSTRAINT ranked_votes_round_id_member_id_key UNIQUE (round_id, member_id);


--
-- Name: schedule_poll_responses schedule_poll_responses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_poll_responses
    ADD CONSTRAINT schedule_poll_responses_pkey PRIMARY KEY (id);


--
-- Name: schedule_poll_responses schedule_poll_responses_poll_id_member_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_poll_responses
    ADD CONSTRAINT schedule_poll_responses_poll_id_member_id_key UNIQUE (poll_id, member_id);


--
-- Name: schedule_polls schedule_polls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_polls
    ADD CONSTRAINT schedule_polls_pkey PRIMARY KEY (id);


--
-- Name: shelf_entries shelf_entries_member_id_book_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shelf_entries
    ADD CONSTRAINT shelf_entries_member_id_book_id_key UNIQUE (member_id, book_id);


--
-- Name: shelf_entries shelf_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shelf_entries
    ADD CONSTRAINT shelf_entries_pkey PRIMARY KEY (id);


--
-- Name: shelf_entry_tags shelf_entry_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shelf_entry_tags
    ADD CONSTRAINT shelf_entry_tags_pkey PRIMARY KEY (shelf_entry_id, tag_id);


--
-- Name: tags tags_member_id_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_member_id_name_key UNIQUE (member_id, name);


--
-- Name: tags tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_pkey PRIMARY KEY (id);


--
-- Name: vote_emails vote_emails_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vote_emails
    ADD CONSTRAINT vote_emails_pkey PRIMARY KEY (id);


--
-- Name: vote_round_nominations vote_round_nominations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vote_round_nominations
    ADD CONSTRAINT vote_round_nominations_pkey PRIMARY KEY (id);


--
-- Name: vote_round_nominations vote_round_nominations_round_id_book_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vote_round_nominations
    ADD CONSTRAINT vote_round_nominations_round_id_book_id_key UNIQUE (round_id, book_id);


--
-- Name: vote_rounds vote_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vote_rounds
    ADD CONSTRAINT vote_rounds_pkey PRIMARY KEY (id);


--
-- Name: meetings_date_upcoming_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX meetings_date_upcoming_unique ON public.meetings USING btree (date) WHERE (status = 'upcoming'::text);


--
-- Name: members_auth_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX members_auth_user_id_idx ON public.members USING btree (auth_user_id) WHERE (auth_user_id IS NOT NULL);


--
-- Name: book_interests book_interests_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_interests
    ADD CONSTRAINT book_interests_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(id) ON DELETE CASCADE;


--
-- Name: book_interests book_interests_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_interests
    ADD CONSTRAINT book_interests_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE;


--
-- Name: books books_suggested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_suggested_by_fkey FOREIGN KEY (suggested_by) REFERENCES public.members(id) ON DELETE SET NULL;


--
-- Name: discussion_questions discussion_questions_asked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.discussion_questions
    ADD CONSTRAINT discussion_questions_asked_by_fkey FOREIGN KEY (asked_by) REFERENCES public.members(id) ON DELETE CASCADE;


--
-- Name: discussion_questions discussion_questions_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.discussion_questions
    ADD CONSTRAINT discussion_questions_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.meetings(id) ON DELETE CASCADE;


--
-- Name: email_reminders email_reminders_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_reminders
    ADD CONSTRAINT email_reminders_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.meetings(id) ON DELETE CASCADE;


--
-- Name: meeting_ratings meeting_ratings_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_ratings
    ADD CONSTRAINT meeting_ratings_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.meetings(id) ON DELETE CASCADE;


--
-- Name: meeting_ratings meeting_ratings_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_ratings
    ADD CONSTRAINT meeting_ratings_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE;


--
-- Name: meeting_rsvps meeting_rsvps_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_rsvps
    ADD CONSTRAINT meeting_rsvps_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.meetings(id) ON DELETE CASCADE;


--
-- Name: meeting_rsvps meeting_rsvps_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_rsvps
    ADD CONSTRAINT meeting_rsvps_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE;


--
-- Name: meetings meetings_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(id) ON DELETE SET NULL;


--
-- Name: meetings meetings_host_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meetings
    ADD CONSTRAINT meetings_host_id_fkey FOREIGN KEY (host_id) REFERENCES public.members(id) ON DELETE SET NULL;


--
-- Name: members members_auth_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.members
    ADD CONSTRAINT members_auth_user_id_fkey FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: question_upvotes question_upvotes_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.question_upvotes
    ADD CONSTRAINT question_upvotes_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE;


--
-- Name: question_upvotes question_upvotes_question_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.question_upvotes
    ADD CONSTRAINT question_upvotes_question_id_fkey FOREIGN KEY (question_id) REFERENCES public.discussion_questions(id) ON DELETE CASCADE;


--
-- Name: ranked_votes ranked_votes_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ranked_votes
    ADD CONSTRAINT ranked_votes_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE;


--
-- Name: ranked_votes ranked_votes_rank_1_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ranked_votes
    ADD CONSTRAINT ranked_votes_rank_1_book_id_fkey FOREIGN KEY (rank_1_book_id) REFERENCES public.books(id) ON DELETE SET NULL;


--
-- Name: ranked_votes ranked_votes_rank_2_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ranked_votes
    ADD CONSTRAINT ranked_votes_rank_2_book_id_fkey FOREIGN KEY (rank_2_book_id) REFERENCES public.books(id) ON DELETE SET NULL;


--
-- Name: ranked_votes ranked_votes_rank_3_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ranked_votes
    ADD CONSTRAINT ranked_votes_rank_3_book_id_fkey FOREIGN KEY (rank_3_book_id) REFERENCES public.books(id) ON DELETE SET NULL;


--
-- Name: ranked_votes ranked_votes_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ranked_votes
    ADD CONSTRAINT ranked_votes_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.vote_rounds(id) ON DELETE CASCADE;


--
-- Name: schedule_poll_responses schedule_poll_responses_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_poll_responses
    ADD CONSTRAINT schedule_poll_responses_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE;


--
-- Name: schedule_poll_responses schedule_poll_responses_poll_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_poll_responses
    ADD CONSTRAINT schedule_poll_responses_poll_id_fkey FOREIGN KEY (poll_id) REFERENCES public.schedule_polls(id) ON DELETE CASCADE;


--
-- Name: schedule_polls schedule_polls_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_polls
    ADD CONSTRAINT schedule_polls_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.meetings(id) ON DELETE CASCADE;


--
-- Name: shelf_entries shelf_entries_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shelf_entries
    ADD CONSTRAINT shelf_entries_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(id) ON DELETE CASCADE;


--
-- Name: shelf_entries shelf_entries_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shelf_entries
    ADD CONSTRAINT shelf_entries_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE;


--
-- Name: shelf_entry_tags shelf_entry_tags_shelf_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shelf_entry_tags
    ADD CONSTRAINT shelf_entry_tags_shelf_entry_id_fkey FOREIGN KEY (shelf_entry_id) REFERENCES public.shelf_entries(id) ON DELETE CASCADE;


--
-- Name: shelf_entry_tags shelf_entry_tags_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shelf_entry_tags
    ADD CONSTRAINT shelf_entry_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE CASCADE;


--
-- Name: tags tags_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE;


--
-- Name: vote_emails vote_emails_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vote_emails
    ADD CONSTRAINT vote_emails_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.vote_rounds(id) ON DELETE CASCADE;


--
-- Name: vote_round_nominations vote_round_nominations_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vote_round_nominations
    ADD CONSTRAINT vote_round_nominations_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(id) ON DELETE CASCADE;


--
-- Name: vote_round_nominations vote_round_nominations_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vote_round_nominations
    ADD CONSTRAINT vote_round_nominations_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.vote_rounds(id) ON DELETE CASCADE;


--
-- Name: vote_rounds vote_rounds_target_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vote_rounds
    ADD CONSTRAINT vote_rounds_target_meeting_id_fkey FOREIGN KEY (target_meeting_id) REFERENCES public.meetings(id) ON DELETE SET NULL;


--
-- Name: vote_rounds vote_rounds_winner_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vote_rounds
    ADD CONSTRAINT vote_rounds_winner_book_id_fkey FOREIGN KEY (winner_book_id) REFERENCES public.books(id) ON DELETE SET NULL;


--
-- Name: club_settings Club settings are viewable by members; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Club settings are viewable by members" ON public.club_settings FOR SELECT TO authenticated USING (true);


--
-- Name: book_interests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.book_interests ENABLE ROW LEVEL SECURITY;

--
-- Name: book_interests book_interests: member writes own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "book_interests: member writes own" ON public.book_interests TO authenticated USING ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid())))) WITH CHECK ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid()))));


--
-- Name: books; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.books ENABLE ROW LEVEL SECURITY;

--
-- Name: books books: authenticated can read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "books: authenticated can read" ON public.books FOR SELECT TO authenticated USING (true);


--
-- Name: club_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.club_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: discussion_questions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.discussion_questions ENABLE ROW LEVEL SECURITY;

--
-- Name: discussion_questions discussion_questions: authenticated can read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "discussion_questions: authenticated can read" ON public.discussion_questions FOR SELECT TO authenticated USING (true);


--
-- Name: email_reminders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_reminders ENABLE ROW LEVEL SECURITY;

--
-- Name: email_reminders email_reminders: no anon access; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "email_reminders: no anon access" ON public.email_reminders FOR SELECT TO anon USING (false);


--
-- Name: meeting_ratings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.meeting_ratings ENABLE ROW LEVEL SECURITY;

--
-- Name: meeting_ratings meeting_ratings: member writes own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "meeting_ratings: member writes own" ON public.meeting_ratings TO authenticated USING ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid())))) WITH CHECK ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid()))));


--
-- Name: meeting_rsvps; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.meeting_rsvps ENABLE ROW LEVEL SECURITY;

--
-- Name: meeting_rsvps meeting_rsvps: authenticated can read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "meeting_rsvps: authenticated can read" ON public.meeting_rsvps FOR SELECT TO authenticated USING (true);


--
-- Name: meeting_rsvps meeting_rsvps: member writes own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "meeting_rsvps: member writes own" ON public.meeting_rsvps TO authenticated USING ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid())))) WITH CHECK ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid()))));


--
-- Name: meetings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.meetings ENABLE ROW LEVEL SECURITY;

--
-- Name: meetings meetings: authenticated can read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "meetings: authenticated can read" ON public.meetings FOR SELECT TO authenticated USING (true);


--
-- Name: shelf_entries member reads own shelf; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "member reads own shelf" ON public.shelf_entries FOR SELECT USING ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid()))));


--
-- Name: shelf_entries member writes own shelf; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "member writes own shelf" ON public.shelf_entries USING ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid()))));


--
-- Name: members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

--
-- Name: members members: member reads own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "members: member reads own" ON public.members FOR SELECT TO authenticated USING ((auth_user_id = auth.uid()));


--
-- Name: question_upvotes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.question_upvotes ENABLE ROW LEVEL SECURITY;

--
-- Name: question_upvotes question_upvotes: authenticated can read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "question_upvotes: authenticated can read" ON public.question_upvotes FOR SELECT TO authenticated USING (true);


--
-- Name: ranked_votes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ranked_votes ENABLE ROW LEVEL SECURITY;

--
-- Name: ranked_votes ranked_votes: member reads own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "ranked_votes: member reads own" ON public.ranked_votes FOR SELECT TO authenticated USING ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid()))));


--
-- Name: schedule_poll_responses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_poll_responses ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_poll_responses schedule_poll_responses: authenticated can read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "schedule_poll_responses: authenticated can read" ON public.schedule_poll_responses FOR SELECT TO authenticated USING (true);


--
-- Name: schedule_poll_responses schedule_poll_responses: member writes own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "schedule_poll_responses: member writes own" ON public.schedule_poll_responses TO authenticated USING ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid())))) WITH CHECK ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid()))));


--
-- Name: schedule_polls; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_polls ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_polls schedule_polls: authenticated can read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "schedule_polls: authenticated can read" ON public.schedule_polls FOR SELECT TO authenticated USING (true);


--
-- Name: shelf_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.shelf_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: shelf_entry_tags; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.shelf_entry_tags ENABLE ROW LEVEL SECURITY;

--
-- Name: shelf_entry_tags shelf_entry_tags: member can read public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "shelf_entry_tags: member can read public" ON public.shelf_entry_tags FOR SELECT USING (((tag_id IN ( SELECT tags.id
   FROM public.tags
  WHERE (tags.is_public = true))) AND (shelf_entry_id IN ( SELECT shelf_entries.id
   FROM public.shelf_entries
  WHERE (shelf_entries.is_visible_to_club = true))) AND (EXISTS ( SELECT 1
   FROM public.members
  WHERE (members.auth_user_id = auth.uid())))));


--
-- Name: shelf_entry_tags shelf_entry_tags: owner can manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "shelf_entry_tags: owner can manage" ON public.shelf_entry_tags USING ((shelf_entry_id IN ( SELECT shelf_entries.id
   FROM public.shelf_entries
  WHERE (shelf_entries.member_id = ( SELECT members.id
           FROM public.members
          WHERE (members.auth_user_id = auth.uid()))))));


--
-- Name: tags; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;

--
-- Name: tags tags: member can read public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "tags: member can read public" ON public.tags FOR SELECT USING (((is_public = true) AND (EXISTS ( SELECT 1
   FROM public.members
  WHERE (members.auth_user_id = auth.uid())))));


--
-- Name: tags tags: owner can read all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "tags: owner can read all" ON public.tags FOR SELECT USING ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid()))));


--
-- Name: tags tags: owner can write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "tags: owner can write" ON public.tags USING ((member_id = ( SELECT members.id
   FROM public.members
  WHERE (members.auth_user_id = auth.uid()))));


--
-- Name: vote_emails; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.vote_emails ENABLE ROW LEVEL SECURITY;

--
-- Name: vote_emails vote_emails: no anon access; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "vote_emails: no anon access" ON public.vote_emails FOR SELECT TO anon USING (false);


--
-- Name: vote_round_nominations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.vote_round_nominations ENABLE ROW LEVEL SECURITY;

--
-- Name: vote_round_nominations vote_round_nominations: authenticated can read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "vote_round_nominations: authenticated can read" ON public.vote_round_nominations FOR SELECT TO authenticated USING (true);


--
-- Name: vote_rounds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.vote_rounds ENABLE ROW LEVEL SECURITY;

--
-- Name: vote_rounds vote_rounds: authenticated can read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "vote_rounds: authenticated can read" ON public.vote_rounds FOR SELECT TO authenticated USING (true);


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--



--
-- Name: TABLE book_interests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.book_interests TO anon;
GRANT ALL ON TABLE public.book_interests TO authenticated;
GRANT ALL ON TABLE public.book_interests TO service_role;


--
-- Name: TABLE books; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.books TO anon;
GRANT ALL ON TABLE public.books TO authenticated;
GRANT ALL ON TABLE public.books TO service_role;


--
-- Name: TABLE club_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.club_settings TO anon;
GRANT ALL ON TABLE public.club_settings TO authenticated;
GRANT ALL ON TABLE public.club_settings TO service_role;


--
-- Name: TABLE discussion_questions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.discussion_questions TO anon;
GRANT ALL ON TABLE public.discussion_questions TO authenticated;
GRANT ALL ON TABLE public.discussion_questions TO service_role;


--
-- Name: TABLE email_reminders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.email_reminders TO anon;
GRANT ALL ON TABLE public.email_reminders TO authenticated;
GRANT ALL ON TABLE public.email_reminders TO service_role;


--
-- Name: TABLE meeting_ratings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.meeting_ratings TO anon;
GRANT ALL ON TABLE public.meeting_ratings TO authenticated;
GRANT ALL ON TABLE public.meeting_ratings TO service_role;


--
-- Name: TABLE meeting_rsvps; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.meeting_rsvps TO anon;
GRANT ALL ON TABLE public.meeting_rsvps TO authenticated;
GRANT ALL ON TABLE public.meeting_rsvps TO service_role;


--
-- Name: TABLE meetings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.meetings TO anon;
GRANT ALL ON TABLE public.meetings TO authenticated;
GRANT ALL ON TABLE public.meetings TO service_role;


--
-- Name: TABLE members; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.members TO anon;
GRANT ALL ON TABLE public.members TO authenticated;
GRANT ALL ON TABLE public.members TO service_role;


--
-- Name: TABLE question_upvotes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.question_upvotes TO anon;
GRANT ALL ON TABLE public.question_upvotes TO authenticated;
GRANT ALL ON TABLE public.question_upvotes TO service_role;


--
-- Name: TABLE ranked_votes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.ranked_votes TO anon;
GRANT ALL ON TABLE public.ranked_votes TO authenticated;
GRANT ALL ON TABLE public.ranked_votes TO service_role;


--
-- Name: TABLE schedule_poll_responses; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.schedule_poll_responses TO anon;
GRANT ALL ON TABLE public.schedule_poll_responses TO authenticated;
GRANT ALL ON TABLE public.schedule_poll_responses TO service_role;


--
-- Name: TABLE schedule_polls; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.schedule_polls TO anon;
GRANT ALL ON TABLE public.schedule_polls TO authenticated;
GRANT ALL ON TABLE public.schedule_polls TO service_role;


--
-- Name: TABLE shelf_entries; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.shelf_entries TO anon;
GRANT ALL ON TABLE public.shelf_entries TO authenticated;
GRANT ALL ON TABLE public.shelf_entries TO service_role;


--
-- Name: TABLE shelf_entry_tags; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.shelf_entry_tags TO anon;
GRANT ALL ON TABLE public.shelf_entry_tags TO authenticated;
GRANT ALL ON TABLE public.shelf_entry_tags TO service_role;


--
-- Name: TABLE tags; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tags TO anon;
GRANT ALL ON TABLE public.tags TO authenticated;
GRANT ALL ON TABLE public.tags TO service_role;


--
-- Name: TABLE vote_emails; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.vote_emails TO anon;
GRANT ALL ON TABLE public.vote_emails TO authenticated;
GRANT ALL ON TABLE public.vote_emails TO service_role;


--
-- Name: TABLE vote_round_nominations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.vote_round_nominations TO anon;
GRANT ALL ON TABLE public.vote_round_nominations TO authenticated;
GRANT ALL ON TABLE public.vote_round_nominations TO service_role;


--
-- Name: TABLE vote_rounds; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.vote_rounds TO anon;
GRANT ALL ON TABLE public.vote_rounds TO authenticated;
GRANT ALL ON TABLE public.vote_rounds TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--



--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--



--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--



--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--



--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--



--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--



--
-- Name: cron_runs; Type: TABLE; Schema: public; Owner: -
--
-- Added after the base dump (migration_022): records when each scheduled job
-- last ran, so the admin Setup checks tab can report cron health. Service-role
-- only — RLS is enabled with no policies, denying all browser access.
--

CREATE TABLE public.cron_runs (
    job text PRIMARY KEY,
    last_run_at timestamptz NOT NULL DEFAULT now(),
    last_status text NOT NULL DEFAULT 'ok'
);

ALTER TABLE public.cron_runs ENABLE ROW LEVEL SECURITY;


--
-- Name: applied_migrations; Type: TABLE; Schema: public; Owner: -
--
-- Added after the base dump (migration_028, #199): the database updates this
-- database has had. Each file in supabase/migrations/ records its own number
-- here, and Admin → Diagnostics → Setup checks names any expected update that's
-- missing. Service-role only: RLS is enabled with no policies.
--

CREATE TABLE public.applied_migrations (
    id text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.applied_migrations ENABLE ROW LEVEL SECURITY;

-- This file already includes every update through the one below, so a fresh
-- install records them as applied. Add each new migration's number here when
-- its change is added to this file (lib/expected-tables.test.ts checks this).
INSERT INTO public.applied_migrations (id) VALUES
    ('028'),
    ('029'),
    ('030'),
    ('031'),
    ('032')
ON CONFLICT (id) DO NOTHING;


--
-- Name: email_settings; Type: TABLE; Schema: public; Owner: -
--
-- Added after the base dump (migration_029, #106): the Resend key and the
-- club's email addresses. tested_at (migration_031) is when a test email last
-- went out with them. Holds a secret, so it's server-only: RLS is enabled
-- with no policies, and the browser roles have no grants. An empty setting
-- falls back to its environment variable (lib/email-config.ts).
--

CREATE TABLE public.email_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    resend_api_key text,
    from_email text,
    reply_to_email text,
    alert_email text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    tested_at timestamptz
);

ALTER TABLE public.email_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.email_settings FROM anon, authenticated;
GRANT ALL ON TABLE public.email_settings TO service_role;


--
-- Name: sign_in_emails; Type: TABLE; Schema: public; Owner: -
--
-- Added after the base dump (migration_030, #106): the sign-in emails the app
-- has sent in the last day, so it can limit them. The primary key stops two
-- requests at the same moment from both sending. Server-only: RLS is enabled
-- with no policies, and the browser roles have no grants.
--

CREATE TABLE public.sign_in_emails (
    member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
    sent_minute timestamptz NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (member_id, sent_minute)
);

ALTER TABLE public.sign_in_emails ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.sign_in_emails FROM anon, authenticated;
GRANT ALL ON TABLE public.sign_in_emails TO service_role;


--
-- PostgreSQL database dump complete
--


