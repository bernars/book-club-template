// Type-only import — erased at compile time, so the rcv.ts ↔ types.ts cycle is safe.
import type { RcvTrace } from './rcv'

export type Member = {
  id: string
  name: string
  email: string
  is_active: boolean
  is_admin: boolean
  auth_user_id: string | null
  created_at: string
  /**
   * Joined via the public join link, awaiting admin approval (#214). Optional
   * on the type because only the join flow reads it; the database column is
   * NOT NULL, so rows fetched from the API always carry it.
   */
  pending_approval?: boolean
}

export type Book = {
  id: string
  title: string
  author: string
  cover_url: string | null
  description: string | null
  source: string | null
  suggested_by: string | null
  suggestion_note: string | null
  is_nonfiction: boolean
  archived: boolean
  created_at: string
  // joined
  suggested_by_member?: Member
  interests?: BookInterest[]
}

export type Meeting = {
  id: string
  date: string
  /** Local wall-clock start time, "HH:MM:SS". Null when no time has been set. */
  start_time: string | null
  /** Set only when the date changes, never the time. Compared against
   *  meeting_rsvps.updated_at to find RSVPs given before the move. */
  date_changed_at: string | null
  book_id: string | null
  host_id: string | null
  status: 'upcoming' | 'completed' | 'cancelled'
  discussion_notes: string | null
  host_notes: string | null
  created_at: string
  // joined
  book?: Book
  host?: Member
  ratings?: MeetingRating[]
  rsvps?: MeetingRsvp[]
  discussion_questions?: Pick<DiscussionQuestion, 'id'>[]
}

export type MeetingRsvp = {
  id: string
  meeting_id: string
  member_id: string
  status: 'yes' | 'no'
  created_at: string
  updated_at: string
  // joined
  member?: Member
}

export type MeetingRating = {
  id: string
  meeting_id: string
  member_id: string
  stars: number | null
  reaction: string | null
  reaction_is_private: boolean
  created_at: string
  // joined
  member?: Member
}



export type BookInterest = {
  id: string
  book_id: string
  member_id: string
  already_read: boolean
  read_note: string | null
  is_interested: boolean
  dismissed: boolean
  created_at: string
  // joined
  member?: Member
  book?: Book
}

export type SchedulePoll = {
  id: string
  meeting_id: string
  proposed_dates: string[]
  is_open: boolean
  created_at: string
  // joined
  responses?: SchedulePollResponse[]
}

export type SchedulePollResponse = {
  id: string
  poll_id: string
  member_id: string
  available_dates: string[]
  created_at: string
  // joined
  member?: Member
}

export type VoteRound = {
  id: string
  target_meeting_id: string | null
  suggestion_opens_at: string | null
  suggestion_closes_at: string | null
  vote_opens_at: string
  vote_closes_at: string
  extended_closes_at: string | null
  status: 'suggesting' | 'voting' | 'extended' | 'complete' | 'fallback' | 'cancelled'
  winner_book_id: string | null
  /** Round-by-round RCV record, captured at close time. Null on fallback rounds
   *  (no ranked count ran) and on rounds closed before this was introduced. */
  rcv_trace: RcvTrace | null
  created_at: string
  // joined
  target_meeting?: Meeting
  nominations?: VoteRoundNomination[]
  winner?: Book
}

export type VoteRoundNomination = {
  id: string
  round_id: string
  book_id: string
  interest_count_snapshot: number
  // joined
  book?: Book
}

export type RankedVote = {
  id: string
  round_id: string
  member_id: string
  rank_1_book_id: string | null
  rank_2_book_id: string | null
  rank_3_book_id: string | null
  submitted_at: string
  updated_at: string
}

export type ShelfState = 'want_to_read' | 'currently_reading' | 'on_pause' | 'left_behind' | 'read'
export type RatingTier = 1 | 2 | 3 | 4 | 5

export type Tag = {
  id: string
  member_id: string
  name: string
  is_public: boolean
  created_at: string
}

export type ShelfEntry = {
  id: string
  member_id: string
  book_id: string
  state: ShelfState
  rating_tier: RatingTier | null
  personal_note: string | null
  is_visible_to_club: boolean
  finished_date: string | null
  created_at: string
  updated_at: string
  // joined
  book?: Book
  member?: { id: string; name: string }
  tags?: Tag[]
}

export const SHELF_STATE_LABELS: Record<ShelfState, string> = {
  want_to_read: 'Want to Read',
  currently_reading: 'Currently Reading',
  on_pause: 'On Pause',
  left_behind: 'Left Behind',
  read: 'Read',
}

export const RATING_TIER_LABELS: Record<RatingTier, string> = {
  1: 'Left it',
  2: 'It was fine',
  3: 'Good read',
  4: 'Pressed it on someone',
  5: 'Stayed with me',
}

// The club's relationship to a book. "Reading" is deliberately absent: whether
// anyone read the book is personal (the member's shelf), not a club fact (#205).
// - current-pick: the next meeting's book, the one thing to read now.
// - club-selection: any other book the club picked — a later meeting, a past
//   meeting held or cancelled. The date is the meeting's, for a month/year label.
export type ClubStatus =
  | { type: 'in-pool' }
  | { type: 'up-for-vote' }
  | { type: 'current-pick' }
  | { type: 'club-selection'; date: string }

export type DiscussionQuestion = {
  id: string
  meeting_id: string
  question_text: string
  asked_by: string
  created_at: string
  // computed/joined
  asker_name: string
  upvote_count: number
  upvoted_by_me: boolean
}

/** The club's own configuration. Exactly one row; see supabase/migration_016.sql. */
export type ClubSettings = {
  meeting_ordinal: 'first' | 'second' | 'third' | 'fourth' | 'last'
  /** 0 = Sunday, matching Date.getDay(). */
  meeting_weekday: number
  /** Months between meetings. Always a divisor of 12; see migration_017. */
  meeting_interval_months: number
  /** Which month the interval counts from (0 = January). Ignored when the interval is 1. */
  meeting_anchor_month: number
  runway_months: number
  /** The club's time zone ("America/Los_Angeles"), or null until setup asks for it. */
  time_zone: string | null
  /** The club's display name, or null to fall back to the generic default. */
  club_name: string | null
  /** The library whose catalog books link to, or null when none is configured. */
  library_name: string | null
  /** Catalog search URL template with a {query} placeholder, or null. */
  library_search_url: string | null
  /** Author-specific search URL template, or null to reuse library_search_url. */
  library_author_search_url: string | null
  /**
   * When first-run setup was finished (ISO timestamp), or null while the setup
   * wizard should still open for admins (#216). Written only by the setup
   * Finish route, never by the general settings save.
   */
  setup_completed_at: string | null
}
