/**
 * The tables a correct install has. The admin Setup checks tab uses this to
 * report whether the schema has been applied (any missing table means the
 * setup step didn't finish).
 *
 * Source of truth is supabase/schema.sql — the one file a fresh install runs.
 * This list mirrors it, and lib/expected-tables.test.ts fails if the two ever
 * drift, so adding a table to schema.sql without adding it here (or vice versa)
 * is caught in CI rather than shipping a check that lies.
 *
 * The setup CLI script (scripts/check-setup.mjs) parses schema.sql directly at
 * setup time; the app can't reliably read that file at runtime on Vercel, so it
 * imports this list instead.
 */
export const EXPECTED_TABLES = [
  'applied_migrations',
  'book_interests',
  'books',
  'club_settings',
  'cron_runs',
  'discussion_questions',
  'email_reminders',
  'email_settings',
  'meeting_ratings',
  'meeting_rsvps',
  'meetings',
  'members',
  'question_upvotes',
  'ranked_votes',
  'schedule_poll_responses',
  'schedule_polls',
  'shelf_entries',
  'shelf_entry_tags',
  'sign_in_emails',
  'tags',
  'vote_emails',
  'vote_round_nominations',
  'vote_rounds',
] as const

export type ExpectedTable = (typeof EXPECTED_TABLES)[number]

/**
 * The columns each table has in a correct install (#252). A table can exist
 * while a later migration that added a column to it never ran; checking tables
 * alone misses that. Mirrors supabase/schema.sql the same way EXPECTED_TABLES
 * does, and lib/expected-tables.test.ts fails if they drift, so a new column in
 * schema.sql can't ship without the Setup checks knowing to look for it.
 */
export const EXPECTED_COLUMNS: Record<ExpectedTable, readonly string[]> = {
  applied_migrations: ['id', 'applied_at'],
  book_interests: ['id', 'book_id', 'member_id', 'created_at', 'already_read', 'read_note', 'is_interested', 'dismissed'],
  books: ['id', 'title', 'author', 'cover_url', 'description', 'source', 'suggested_by', 'suggestion_note', 'created_at', 'is_nonfiction', 'archived'],
  club_settings: [
    'id', 'meeting_ordinal', 'meeting_weekday', 'runway_months', 'updated_at', 'meeting_interval_months',
    'meeting_anchor_month', 'join_code', 'club_name', 'library_name', 'library_search_url',
    'library_author_search_url', 'setup_completed_at', 'join_request_emailed_at', 'time_zone',
  ],
  cron_runs: ['job', 'last_run_at', 'last_status'],
  discussion_questions: ['id', 'meeting_id', 'question_text', 'asked_by', 'created_at'],
  email_reminders: ['id', 'meeting_id', 'reminder_type', 'sent_at', 'created_at'],
  email_settings: ['id', 'resend_api_key', 'from_email', 'reply_to_email', 'alert_email', 'updated_at', 'tested_at'],
  meeting_ratings: ['id', 'meeting_id', 'member_id', 'stars', 'reaction', 'created_at', 'reaction_is_private'],
  meeting_rsvps: ['id', 'meeting_id', 'member_id', 'status', 'created_at', 'updated_at'],
  meetings: ['id', 'date', 'book_id', 'host_id', 'status', 'discussion_notes', 'created_at', 'host_notes', 'start_time', 'date_changed_at'],
  members: ['id', 'name', 'email', 'is_active', 'created_at', 'auth_user_id', 'is_admin', 'pending_approval'],
  question_upvotes: ['id', 'question_id', 'member_id', 'created_at'],
  ranked_votes: ['id', 'round_id', 'member_id', 'rank_1_book_id', 'rank_2_book_id', 'rank_3_book_id', 'submitted_at', 'updated_at'],
  schedule_poll_responses: ['id', 'poll_id', 'member_id', 'available_dates', 'created_at'],
  schedule_polls: ['id', 'meeting_id', 'proposed_dates', 'is_open', 'created_at'],
  shelf_entries: [
    'id', 'member_id', 'book_id', 'state', 'rating_tier', 'personal_note', 'is_visible_to_club',
    'created_at', 'updated_at', 'finished_date',
  ],
  shelf_entry_tags: ['shelf_entry_id', 'tag_id', 'created_at'],
  sign_in_emails: ['member_id', 'sent_minute', 'sent_at'],
  tags: ['id', 'member_id', 'name', 'is_public', 'created_at'],
  vote_emails: ['id', 'round_id', 'email_type', 'sent_at'],
  vote_round_nominations: ['id', 'round_id', 'book_id', 'interest_count_snapshot'],
  vote_rounds: [
    'id', 'target_meeting_id', 'suggestion_opens_at', 'suggestion_closes_at', 'vote_opens_at', 'vote_closes_at',
    'extended_closes_at', 'status', 'winner_book_id', 'created_at', 'rcv_trace',
  ],
}

/**
 * The database updates a correct install has had, by number (#199). Each file
 * in supabase/migrations/ records its own number in the applied_migrations
 * table, and Setup checks names any of these a database is missing. Updates
 * before 028 aren't tracked: schema.sql already includes them, and the
 * table and column checks above cover what they did.
 *
 * lib/expected-tables.test.ts fails if this list, the files in
 * supabase/migrations/, and the numbers schema.sql records ever disagree.
 */
export const EXPECTED_MIGRATIONS: readonly string[] = ['028', '029', '030', '031', '032']
