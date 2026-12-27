/**
 * Server-side data functions.
 * Uses the admin Supabase client (service role) — server-only.
 * Do not import from client components.
 *
 * Write functions return { error: string | null }.
 * Callers must check the error — Promise<void> is not permitted here.
 */
import { votesNeeded } from './vote-minimum'
import type { Resend } from 'resend'
import { supabaseAdmin } from './supabase-admin'
import { EMAIL_NOT_SET_UP, getEmailSender } from './email-config'
import { appBaseUrl } from './app-url'
import { runRCV } from './rcv'
import type { RcvTrace } from './rcv'
import {
  buildMeetingDateChangedEmail,
  buildMeetingCancelledEmail,
  buildQuorumWarningEmail,
  buildSuggestionOpensEmail,
  buildVoteOpensEmail,
  buildWinnerEmail,
} from './email-templates'
import { isVoteRoundExpired, nthWeekdayOfMonth, isMeetingMonth, DEFAULT_CLUB_SETTINGS } from './utils'
import { clubToday } from './club-date'
import type { VoteRound, RankedVote, VoteRoundNomination, Book, Member, ShelfEntry, Tag, Meeting, MeetingRating, SchedulePoll, ClubSettings } from './types'
import type { MemberProfile } from './data'

// What these queries return is passed to client components, and so reaches
// every visitor's browser, signed in or not (#232). Select only what's safe to
// publish: members by id and name, never a whole row (emails, auth ids, admin
// flags), and none of the notes the app shows only to their author.

/** Shelf entry columns for other members' entries: everything but personal_note. */
const CLUB_SHELF_ENTRY_COLUMNS =
  'id, member_id, book_id, state, rating_tier, is_visible_to_club, created_at, updated_at, finished_date'

/** Rating columns. A private reaction is blanked by hidePrivateReactions before it leaves here. */
const RATING_COLUMNS = 'id, meeting_id, member_id, stars, reaction, reaction_is_private, created_at'

/** A private reaction is never shown to anyone, so it's never sent. */
function hidePrivateReactions<T extends { reaction: string | null; reaction_is_private: boolean }>(ratings: T[] | null | undefined): T[] {
  return (ratings ?? []).map(r => (r.reaction_is_private ? { ...r, reaction: null } : r))
}

/** Other members' entries, typed as ShelfEntry with no note: the note isn't selected. */
function withoutNotes(rows: unknown[] | null): ShelfEntry[] {
  return ((rows ?? []) as Omit<ShelfEntry, 'personal_note'>[]).map(r => ({ ...r, personal_note: null }))
}

/**
 * A meeting as anyone may see it: private reactions blanked, and no food notes,
 * which only signed-in members get (lib/host-notes.ts). Every function here that
 * returns meetings to a page must use this.
 */
function toPublicMeeting(meeting: Meeting): Meeting {
  return {
    ...meeting,
    host_notes: null,
    ...(meeting.ratings && { ratings: hidePrivateReactions(meeting.ratings) }),
  }
}

// ── Meetings ────────────────────────────────────────────────────────────────────

/** Postgres's code for a column that doesn't exist. */
const UNDEFINED_COLUMN = '42703'

/**
 * The club's schedule settings, falling back to the defaults when the row is
 * missing. A fresh install generates sensible meetings before anyone opens
 * settings, and a failed read degrades to the defaults rather than to no
 * meetings at all.
 */
export async function getClubSettings(): Promise<ClubSettings> {
  const columns =
    'meeting_ordinal, meeting_weekday, meeting_interval_months, meeting_anchor_month, runway_months, club_name, library_name, library_search_url, library_author_search_url, setup_completed_at'
  const read = (select: string) => supabaseAdmin.from('club_settings').select(select).maybeSingle()

  let { data, error } = await read(`${columns}, time_zone`)

  // A club that updates its code before running migration_032 has no time_zone
  // column yet. Without this, the failed read would fall back to the defaults
  // and reopen setup.
  if (error?.code === UNDEFINED_COLUMN) {
    console.error('club_settings has no time_zone column. Run the database updates in Setup checks.')
    ;({ data, error } = await read(columns))
    if (data) data = { ...(data as unknown as ClubSettings), time_zone: null } as unknown as typeof data
  }

  if (error) {
    console.error('Error reading club settings, using defaults:', error)
    return DEFAULT_CLUB_SETTINGS
  }
  return (data as unknown as ClubSettings | null) ?? DEFAULT_CLUB_SETTINGS
}

/** Today's date where the club is, as YYYY-MM-DD. */
export async function getClubToday(): Promise<string> {
  return clubToday(await getClubSettings())
}

/**
 * Idempotent: creates upcoming meeting slots following the club's configured
 * schedule (see club_settings), for as many months ahead as it specifies.
 *
 * Starts from NEXT month so skipped current-month meetings aren't recreated,
 * and skips any month that already has an upcoming meeting — which is what
 * makes changing the schedule safe. A meeting already moved by hand or by a
 * date poll is never rewritten; only empty months get filled.
 *
 * Uses supabaseAdmin because meetings is admin-controlled (no anon INSERT policy).
 */
export async function ensureFutureMeetings(): Promise<{ error: string | null }> {
  const settings = await getClubSettings()

  const [year, month] = clubToday(settings).split('-').map(Number)

  const slots: string[] = []
  for (let i = 1; i <= settings.runway_months; i++) {
    const d = new Date(year, month - 1 + i, 1)
    // A club meeting less often than monthly skips the months in between.
    if (
      !isMeetingMonth(
        d.getFullYear(),
        d.getMonth(),
        settings.meeting_anchor_month,
        settings.meeting_interval_months
      )
    ) {
      continue
    }
    slots.push(
      nthWeekdayOfMonth(
        d.getFullYear(),
        d.getMonth(),
        settings.meeting_ordinal,
        settings.meeting_weekday
      )
    )
  }

  if (slots.length === 0) return { error: null }

  const { data: existing, error: readError } = await supabaseAdmin
    .from('meetings')
    .select('date')
    .gte('date', slots[0])
    .eq('status', 'upcoming')

  if (readError) {
    console.error('Error reading existing meetings:', readError)
    return { error: readError.message }
  }

  const existingMonths = new Set(
    (existing ?? []).map(m => (m.date as string).substring(0, 7))
  )

  const toInsert = slots
    .filter(s => !existingMonths.has(s.substring(0, 7)))
    .map(date => ({ date, status: 'upcoming' }))

  if (toInsert.length === 0) return { error: null }

  const { error: insertError } = await supabaseAdmin.from('meetings').insert(toInsert)
  if (insertError) {
    console.error('Error creating future meetings:', insertError)
    return { error: insertError.message }
  }
  return { error: null }
}

/**
 * Finish first-run setup (#216): create the upcoming meetings, then record that
 * setup is finished so the wizard stops opening.
 *
 * Meetings come first so a failure at either step leaves setup unfinished and
 * the organizer can simply retry. That's safe because ensureFutureMeetings skips
 * any month that already has an upcoming meeting, so a retry can't duplicate
 * them. (Two Finish requests at the same instant could race; the wizard
 * disables its button while one is in flight.)
 *
 * Upserts only setup_completed_at, so the rest of the settings row is untouched
 * (and a row is created with defaults if, unusually, none exists yet).
 */
export async function completeSetup(): Promise<{ error: string | null; completedAt: string | null }> {
  const { error: meetingsError } = await ensureFutureMeetings()
  if (meetingsError) return { error: meetingsError, completedAt: null }

  const completedAt = new Date().toISOString()
  const { error } = await supabaseAdmin
    .from('club_settings')
    .upsert({ id: true, setup_completed_at: completedAt }, { onConflict: 'id' })
  if (error) {
    console.error('Error recording setup as finished:', error)
    return { error: error.message, completedAt: null }
  }
  return { error: null, completedAt }
}

// ── Shelf helpers ───────────────────────────────────────────────────────────────

/**
 * Returns all club-visible shelf entries across all books, with member info joined.
 * Used by server components (books page). Client components use the version in data.ts.
 */
export async function getAllClubShelfEntries(): Promise<ShelfEntry[]> {
  const { data, error } = await supabaseAdmin
    .from('shelf_entries')
    .select(`${CLUB_SHELF_ENTRY_COLUMNS}, member:members(id, name)`)
    .eq('is_visible_to_club', true)
    .order('updated_at', { ascending: false })

  if (error) {
    console.error('Error fetching all club shelf entries:', error)
    return []
  }
  return withoutNotes(data)
}

/**
 * Returns club-visible shelf entries for a specific book, with member info joined.
 * Used by server components (book detail page). Client components use the version in data.ts.
 */
export async function getClubShelfEntriesForBook(bookId: string): Promise<ShelfEntry[]> {
  const { data, error } = await supabaseAdmin
    .from('shelf_entries')
    .select(`${CLUB_SHELF_ENTRY_COLUMNS}, member:members(id, name)`)
    .eq('book_id', bookId)
    .eq('is_visible_to_club', true)
    .order('updated_at', { ascending: false })

  if (error) {
    console.error('Error fetching club shelf entries for book:', error)
    return []
  }
  return withoutNotes(data)
}

/**
 * Returns visible shelf entries for a member's public profile.
 * Uses supabaseAdmin to bypass RLS — safe because the member profile page
 * is auth-gated. Private tags are stripped before returning.
 */
export async function getVisibleShelfForMember(memberId: string): Promise<ShelfEntry[]> {
  const { data, error } = await supabaseAdmin
    .from('shelf_entries')
    .select(`${CLUB_SHELF_ENTRY_COLUMNS}, book:books(*), shelf_entry_tags(tags(id, member_id, name, is_public, created_at))`)
    .eq('member_id', memberId)
    .eq('is_visible_to_club', true)
    .order('updated_at', { ascending: false })

  if (error) {
    console.error('Error fetching visible shelf:', error)
    return []
  }

  return (data ?? []).map((entry: Record<string, unknown>) => {
    const { shelf_entry_tags, ...rest } = entry
    return {
      ...rest,
      personal_note: null,
      tags: ((shelf_entry_tags as { tags: Tag }[] | null) ?? [])
        .map(r => r.tags)
        .filter(t => t?.is_public),
    }
  }) as unknown as ShelfEntry[]
}

/**
 * Returns the appropriate finished_date for a shelf entry being marked as "read".
 *
 * Rule: if the book has a past club meeting, use that meeting's date (most recent
 * one, if there are multiple). Future meeting dates are never used — if April's
 * meeting is still upcoming, the member finished the book today, not then.
 * Falls back to today for books with no past meeting (personal reads, etc.).
 */
export async function resolveFinishedDate(bookId: string): Promise<string> {
  const today = await getClubToday()
  const { data } = await supabaseAdmin
    .from('meetings')
    .select('date')
    .eq('book_id', bookId)
    .lt('date', today)
    .order('date', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data?.date ?? today
}

export type VoteEmailType = 'suggestion_opens' | 'vote_opens' | 'quorum_warning' | 'winner'

export type SendVoteEmailResult =
  | { ok: true; sent: true; recipients: number }
  | { ok: true; skipped: true; reason: string }
  | { ok: false; error: string }

// ── Reminders API route (app/api/reminders) ────────────────────────────────────

/** Log that a reminder email was sent for a meeting. */
export async function logReminderSent(
  meetingId: string,
  reminderType: 'two_weeks' | 'two_days' | 'rating_prompt'
): Promise<{ error: string | null }> {
  const { error } = await supabaseAdmin
    .from('email_reminders')
    .upsert(
      {
        meeting_id: meetingId,
        reminder_type: reminderType,
        sent_at: new Date().toISOString(),
      },
      { onConflict: 'meeting_id,reminder_type' }
    )
  if (error) {
    console.error('Error logging reminder sent:', error)
    return { error: error.message }
  }
  return { error: null }
}

// ── Vote Rounds (admin) ─────────────────────────────────────────────────────────

/**
 * The books a new or refreshed vote round nominates: the top 7 by interest
 * among non-archived books not tied up with a meeting that's upcoming or
 * already read. A cancelled meeting's book was never read, so it stays
 * eligible. Reports a failed read rather than returning an empty list, which
 * would open a round with nothing to vote on.
 */
async function loadNominationCandidates(): Promise<
  { candidates: { book_id: string; interest_count: number }[] } | { error: string }
> {
  const [assignedRes, booksRes] = await Promise.all([
    supabaseAdmin.from('meetings').select('book_id').neq('status', 'cancelled').not('book_id', 'is', null),
    supabaseAdmin.from('books').select('id, interests:book_interests(id)').eq('archived', false),
  ])
  const readError = assignedRes.error ?? booksRes.error
  if (readError) {
    console.error('Error loading books to nominate:', readError)
    return { error: readError.message }
  }

  const assignedIds = new Set((assignedRes.data ?? []).map(m => m.book_id).filter(Boolean))
  const candidates = (booksRes.data ?? [])
    .filter(b => !assignedIds.has(b.id))
    .map(b => ({
      book_id: b.id as string,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      interest_count: Array.isArray((b as any).interests) ? (b as any).interests.length : 0,
    }))
    .sort((a, b) => b.interest_count - a.interest_count)
    .slice(0, 7)
  return { candidates }
}

/**
 * Creates a vote round and auto-populates nominations from the top 7
 * non-archived, non-assigned books by total interest count. Reads the
 * candidates first, so a failed read creates no round at all.
 */
export async function createVoteRound({
  targetMeetingId,
  voteOpensAt,
  voteClosesAt,
  suggestionOpensAt,
  suggestionClosesAt,
}: {
  targetMeetingId: string | null
  voteOpensAt: string
  voteClosesAt: string
  suggestionOpensAt?: string | null
  suggestionClosesAt?: string | null
}): Promise<VoteRound | null> {
  const hasSuggestionWindow = !!(suggestionOpensAt && suggestionClosesAt)
  const initialStatus = hasSuggestionWindow ? 'suggesting' : 'voting'

  const loaded = await loadNominationCandidates()
  if ('error' in loaded) return null
  const eligible = loaded.candidates

  const { data: round, error: roundError } = await supabaseAdmin
    .from('vote_rounds')
    .insert({
      target_meeting_id: targetMeetingId,
      suggestion_opens_at: suggestionOpensAt ?? null,
      suggestion_closes_at: suggestionClosesAt ?? null,
      vote_opens_at: voteOpensAt,
      vote_closes_at: voteClosesAt,
      status: initialStatus,
    })
    .select()
    .single()

  if (roundError || !round) {
    console.error('Error creating vote round:', roundError)
    return null
  }

  if (eligible.length > 0) {
    const nominations = eligible.map(e => ({
      round_id: round.id,
      book_id: e.book_id,
      interest_count_snapshot: e.interest_count,
    }))
    const { error: nomError } = await supabaseAdmin
      .from('vote_round_nominations')
      .insert(nominations)
    if (nomError) {
      // Don't leave a round with nothing to vote on: remove it so creating
      // the round again starts clean.
      console.error('Error inserting nominations:', nomError)
      const { error: cleanupError } = await supabaseAdmin.from('vote_rounds').delete().eq('id', round.id)
      if (cleanupError) console.error('Could not remove vote round', round.id, 'after nominations failed:', cleanupError)
      return null
    }
  }

  return round as VoteRound
}

/** Votes a round needs, from the club's current size, or null when it couldn't be read. */
export async function loadVotesNeeded(): Promise<number | null> {
  const { count, error } = await supabaseAdmin
    .from('members')
    .select('id', { count: 'exact', head: true })
    .eq('is_active', true)
  if (error || count === null) {
    console.error('Could not count active members for the vote minimum:', error)
    return null
  }
  return votesNeeded(count)
}

/**
 * Closes a vote round: runs RCV, sets winner, assigns book to target meeting,
 * updates status to 'complete' (or 'fallback' if resolved by interest count).
 * Returns the winning book_id, or null if the round couldn't be closed.
 *
 * Everything is read before anything is written, and a failed read stops the
 * close. A failed votes read used to look like zero votes, so the round closed
 * on "most interest" with every ballot discarded. The book is assigned to the
 * meeting before the round is marked closed, so if either write fails the
 * round stays open and closing again redoes both.
 */
export async function closeVoteRound(roundId: string): Promise<string | null> {
  const [nominationsRes, votesRes, roundRes, needed] = await Promise.all([
    supabaseAdmin.from('vote_round_nominations').select('*').eq('round_id', roundId),
    supabaseAdmin.from('ranked_votes').select('*').eq('round_id', roundId),
    supabaseAdmin.from('vote_rounds').select('target_meeting_id').eq('id', roundId).single(),
    loadVotesNeeded(),
  ])
  const readError = nominationsRes.error ?? votesRes.error ?? roundRes.error
  if (readError) {
    console.error('Not closing vote round', roundId, '- a read failed:', readError)
    return null
  }
  if (needed === null) return null

  const voteList = (votesRes.data ?? []) as RankedVote[]
  const nominationList = (nominationsRes.data ?? []) as VoteRoundNomination[]
  const targetMeetingId = (roundRes.data as { target_meeting_id: string | null } | null)?.target_meeting_id ?? null

  let winnerBookId: string | null = null
  let finalStatus: 'complete' | 'fallback' = 'complete'
  let rcvTrace: RcvTrace | null = null

  const voteCount = voteList.length

  if (voteCount >= needed) {
    // Run RCV and keep the round-by-round trace for the winner email.
    const result = runRCV(voteList, nominationList)
    winnerBookId = result.winner
    rcvTrace = result.trace
  }

  if (!winnerBookId) {
    // Fallback: book with highest interest_count_snapshot. No ranked count ran,
    // so leave rcv_trace null — the email must not narrate a count that didn't happen.
    finalStatus = 'fallback'
    rcvTrace = null
    const sorted = [...nominationList].sort(
      (a, b) => b.interest_count_snapshot - a.interest_count_snapshot
    )
    winnerBookId = sorted[0]?.book_id ?? null
  }

  // Assign the book to the target meeting first (see above).
  if (winnerBookId && targetMeetingId) {
    const { error: assignError } = await supabaseAdmin
      .from('meetings')
      .update({ book_id: winnerBookId })
      .eq('id', targetMeetingId)
    if (assignError) {
      console.error('Not closing vote round', roundId, '- assigning the winner to the meeting failed:', assignError)
      return null
    }
  }

  const { error: updateError } = await supabaseAdmin
    .from('vote_rounds')
    .update({ status: finalStatus, winner_book_id: winnerBookId, rcv_trace: rcvTrace })
    .eq('id', roundId)

  if (updateError) {
    console.error('Error closing vote round:', updateError)
    return null
  }

  return winnerBookId
}

/**
 * Advances a vote round from 'suggesting' to 'voting'.
 * Refreshes nominations to capture interest accumulated during the suggestion window.
 */
export async function advanceVoteRoundToVoting(roundId: string): Promise<{ ok: boolean; error?: string }> {
  // Guard: only act if still in 'suggesting' state
  const { data: round, error: roundError } = await supabaseAdmin
    .from('vote_rounds')
    .select('status')
    .eq('id', roundId)
    .eq('status', 'suggesting')
    .maybeSingle()

  if (roundError) {
    console.error('Error checking vote round before advancing:', roundError)
    return { ok: false, error: roundError.message }
  }
  if (!round) return { ok: true } // already advanced or doesn't exist — no-op

  // Read the refreshed candidates before clearing the old nominations: the
  // old order deleted first, so a failed read opened voting with no books.
  const loaded = await loadNominationCandidates()
  if ('error' in loaded) return { ok: false, error: loaded.error }
  const eligible = loaded.candidates

  // Refresh nominations: clear stale snapshot, re-rank by current interest
  const { error: clearError } = await supabaseAdmin
    .from('vote_round_nominations')
    .delete()
    .eq('round_id', roundId)
  if (clearError) {
    console.error('Error clearing nominations before refresh:', clearError)
    return { ok: false, error: clearError.message }
  }

  if (eligible.length > 0) {
    const nominations = eligible.map(e => ({
      round_id: roundId,
      book_id: e.book_id,
      interest_count_snapshot: e.interest_count,
    }))
    const { error: nomError } = await supabaseAdmin
      .from('vote_round_nominations')
      .insert(nominations)
    if (nomError) {
      console.error('Error refreshing nominations:', nomError)
      return { ok: false, error: nomError.message }
    }
  }

  const { error } = await supabaseAdmin
    .from('vote_rounds')
    .update({ status: 'voting' })
    .eq('id', roundId)
    .eq('status', 'suggesting') // extra safety: no-op if already advanced
  if (error) {
    console.error('Error advancing vote round to voting:', error)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

/** Extends a vote round by 2 days and sets status to 'extended'. */
export async function extendVoteRound(roundId: string): Promise<{ error: string | null }> {
  const { data: round, error: readError } = await supabaseAdmin
    .from('vote_rounds')
    .select('vote_closes_at')
    .eq('id', roundId)
    .single()

  // A failed read used to return success without extending, so the cron
  // reported the round extended when it wasn't.
  if (readError) {
    console.error('Error reading vote round to extend:', readError)
    return { error: readError.message }
  }
  if (!round) return { error: null }

  const extended = new Date(round.vote_closes_at)
  extended.setDate(extended.getDate() + 2)

  const { error } = await supabaseAdmin
    .from('vote_rounds')
    .update({ status: 'extended', extended_closes_at: extended.toISOString() })
    .eq('id', roundId)
  if (error) {
    console.error('Error extending vote round:', error)
    return { error: error.message }
  }
  return { error: null }
}

/**
 * Changes an active round's close date.
 *
 * The effective close date lives in a different column depending on status:
 * an 'extended' round reads extended_closes_at and ignores vote_closes_at,
 * so writing the wrong column would silently do nothing. Status is left
 * untouched — moving a date is not the same as extending, and status
 * transitions belong to the cron.
 */
export async function updateVoteRoundCloseDate(
  roundId: string,
  closesAt: string
): Promise<{ ok: boolean; error?: string }> {
  const parsed = new Date(closesAt)
  if (isNaN(parsed.getTime())) {
    return { ok: false, error: 'Invalid date' }
  }
  if (parsed <= new Date()) {
    return { ok: false, error: 'Close date must be in the future' }
  }

  const { data: round } = await supabaseAdmin
    .from('vote_rounds')
    .select('status')
    .eq('id', roundId)
    .maybeSingle()

  if (!round) return { ok: false, error: 'Round not found' }

  if (!['suggesting', 'voting', 'extended'].includes(round.status)) {
    return { ok: false, error: 'Only an active round can have its close date changed' }
  }

  const column = round.status === 'extended' ? 'extended_closes_at' : 'vote_closes_at'

  const { error } = await supabaseAdmin
    .from('vote_rounds')
    .update({ [column]: parsed.toISOString() })
    .eq('id', roundId)

  if (error) {
    console.error('Error updating vote round close date:', error)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

/** Logs that a vote-related email was sent (prevents duplicates). */
async function logVoteEmailSent(
  roundId: string,
  emailType: VoteEmailType
): Promise<{ error: string | null }> {
  const { error } = await supabaseAdmin
    .from('vote_emails')
    .insert({ round_id: roundId, email_type: emailType })
  if (error) {
    console.error('Error logging vote email:', error)
    return { error: error.message }
  }
  return { error: null }
}

/**
 * Whether the given email type has already been sent for this round, or null
 * when the check itself failed. A failed check isn't "not sent": treating it
 * that way emailed the whole club again.
 */
async function hasVoteEmailBeenSent(
  roundId: string,
  emailType: VoteEmailType
): Promise<boolean | null> {
  const { data, error } = await supabaseAdmin
    .from('vote_emails')
    .select('id')
    .eq('round_id', roundId)
    .eq('email_type', emailType)
    .maybeSingle()
  if (error) {
    console.error('Error checking whether vote email was sent:', error)
    return null
  }
  return !!data
}

/**
 * Fetches the active vote round (status: suggesting, voting, or extended)
 * with target meeting date and winner joins for email copy.
 */
type ActiveVoteRound = VoteRound & { target_meeting?: { date: string }; winner?: Book }

/**
 * Fetches the single active vote round (suggesting/voting/extended), newest first,
 * and says whether the read failed. `/vote` needs the difference: "no round" and
 * "couldn't check" mean different things to a member deciding whether to vote
 * (#245). Most pages use getActiveVoteRoundServer, which treats a failure as no
 * round and just shows no vote badges.
 *
 * By default, a voting/extended round whose deadline has passed but the cron
 * hasn't closed yet is treated as stranded and returned as null, so pages don't
 * badge books from a dead round. The vote cron passes `includeStranded: true`
 * because finding those expired rounds is exactly how it closes them.
 */
export async function loadActiveVoteRound(
  { includeStranded = false }: { includeStranded?: boolean } = {}
): Promise<{ round: ActiveVoteRound | null; failed: boolean }> {
  const { data, error } = await supabaseAdmin
    .from('vote_rounds')
    .select(`
      *,
      nominations:vote_round_nominations(*, book:books(*)),
      target_meeting:meetings(date),
      winner:books(*)
    `)
    .in('status', ['suggesting', 'voting', 'extended'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error('Error fetching active vote round:', error)
    return { round: null, failed: true }
  }
  const round = (data as ActiveVoteRound) ?? null
  if (!round) return { round: null, failed: false }
  if (!includeStranded && isVoteRoundExpired(round)) return { round: null, failed: false }
  return { round, failed: false }
}

/** The active vote round, or null when there's none or it couldn't be read. */
export async function getActiveVoteRoundServer(
  options: { includeStranded?: boolean } = {}
): Promise<ActiveVoteRound | null> {
  return (await loadActiveVoteRound(options)).round
}

/**
 * Server-side equivalent of getFutureMeetings. Uses supabaseAdmin so it works
 * in server components without a session (e.g. the home page, which is visible
 * to unauthenticated visitors). The browser-client version in data.ts requires
 * an authenticated session and should not be called from server components.
 */
export async function getFutureMeetingsServer(limit?: number): Promise<Meeting[]> {
  const today = await getClubToday()
  const baseQuery = supabaseAdmin
    .from('meetings')
    .select(`
      *,
      book:books(*),
      host:members!meetings_host_id_fkey(id, name),
      rsvps:meeting_rsvps(*, member:members(id, name))
    `)
    .gte('date', today)
    .neq('status', 'cancelled')
    .order('date', { ascending: true })

  const { data, error } = await (limit !== undefined ? baseQuery.limit(limit) : baseQuery)

  if (error) {
    console.error('Error fetching future meetings (server):', error)
    return []
  }
  return ((data ?? []) as Meeting[]).map(toPublicMeeting)
}

/**
 * Cancelled meetings whose date hasn't passed yet. Kept separate from
 * getFutureMeetingsServer (which stays upcoming-only, so the homepage's "next
 * meeting" is never a cancelled one). The meetings page merges these in so the
 * club can see a meeting was called off rather than watch it vanish (#182).
 * Once the date passes they drop off on their own.
 */
export async function getCancelledUpcomingMeetingsServer(): Promise<Meeting[]> {
  const today = await getClubToday()
  const { data, error } = await supabaseAdmin
    .from('meetings')
    .select(`
      *,
      book:books(*),
      host:members!meetings_host_id_fkey(id, name),
      rsvps:meeting_rsvps(*, member:members(id, name))
    `)
    .gte('date', today)
    .eq('status', 'cancelled')
    .order('date', { ascending: true })

  if (error) {
    console.error('Error fetching cancelled upcoming meetings (server):', error)
    return []
  }
  return ((data ?? []) as Meeting[]).map(toPublicMeeting)
}

/**
 * Sends a vote-related email directly (no HTTP layer).
 * Deduplicates all email types via hasVoteEmailBeenSent.
 * Called by both the emails API route and the vote-cron route.
 */
/**
 * Sends one individual email per recipient via Resend's batch API.
 *
 * Never send a single message with the whole club in to:/bcc — Gmail treats
 * that shape as a bulk blast from a low-reputation domain and defers, then
 * bounces it (observed July 2026: all Gmail members bounced while other
 * providers delivered, #142). Individual messages read as 1:1 transactional
 * mail, keep member addresses private from each other, and give
 * per-recipient delivery status in the Resend log.
 */
export async function sendIndividualEmails(
  resend: Resend,
  { to, subject, html, ...envelope }: { from: string; replyTo?: string; to: string[]; subject: string; html: string }
): Promise<{ error: string | null }> {
  // Resend's batch endpoint caps at 100 messages per call
  for (let i = 0; i < to.length; i += 100) {
    const chunk = to.slice(i, i + 100)
    const { error } = await resend.batch.send(
      chunk.map(recipient => ({ ...envelope, to: recipient, subject, html }))
    )
    if (error) {
      console.error('Resend batch error:', error)
      return { error: 'Email send failed' }
    }
  }
  return { error: null }
}

/**
 * Emails the club that a meeting's date has moved.
 *
 * Sent only when the *date* changes. A time move deliberately doesn't notify —
 * people show up late anyway, and it isn't worth an inbox (#148).
 *
 * Goes to every active member, not just those who RSVP'd: the in-app re-confirm
 * prompt already catches people who replied, so this exists to reach the ones
 * who hadn't.
 */
/**
 * Emails every active member that a meeting has been cancelled. Goes to the
 * whole club, not only those who RSVP'd: anyone might have been planning to
 * come without RSVPing, and a false "it's off" reaching a non-attendee is
 * harmless next to someone showing up to a cancelled meeting.
 */
export async function sendMeetingCancelledEmail(
  meetingId: string
): Promise<{ ok: boolean; error?: string }> {
  const sender = await getEmailSender()
  if (!sender) return { ok: false, error: EMAIL_NOT_SET_UP }
  const appUrl = appBaseUrl()

  const { data: meeting } = await supabaseAdmin
    .from('meetings')
    .select('date, start_time, book:books(title)')
    .eq('id', meetingId)
    .maybeSingle()

  if (!meeting) return { ok: false, error: 'Meeting not found' }
  // A to-one join still comes back typed as an array; take the first.
  const typedMeeting = meeting as unknown as {
    date: string
    start_time: string | null
    book: { title: string }[] | { title: string } | null
  }
  const bookTitle = Array.isArray(typedMeeting.book)
    ? typedMeeting.book[0]?.title ?? null
    : typedMeeting.book?.title ?? null

  const { data: members, error: membersError } = await supabaseAdmin
    .from('members')
    .select('email')
    .eq('is_active', true)

  // A failed read used to look like an empty club, so this returned ok with
  // nobody emailed and the admin was told the club had been.
  if (membersError) {
    console.error('Error loading members to email:', membersError)
    return { ok: false, error: "Couldn't load the club's members" }
  }

  const toEmails = (members ?? []).map(m => m.email).filter(Boolean) as string[]
  if (toEmails.length === 0) return { ok: true }

  const { subject, html } = buildMeetingCancelledEmail({
    date: typedMeeting.date,
    startTime: typedMeeting.start_time,
    bookTitle,
    appUrl,
  })

  const { error } = await sendIndividualEmails(sender.resend, { ...sender.envelope, to: toEmails, subject, html })
  if (error) return { ok: false, error }
  return { ok: true }
}

export async function sendMeetingDateChangedEmail(
  meetingId: string,
  previousDate: string
): Promise<{ ok: boolean; error?: string }> {
  const sender = await getEmailSender()
  if (!sender) return { ok: false, error: EMAIL_NOT_SET_UP }
  const appUrl = appBaseUrl()

  const { data: meeting } = await supabaseAdmin
    .from('meetings')
    .select('date, start_time')
    .eq('id', meetingId)
    .maybeSingle()

  if (!meeting) return { ok: false, error: 'Meeting not found' }
  const typedMeeting = meeting as { date: string; start_time: string | null }

  const { data: members, error: membersError } = await supabaseAdmin
    .from('members')
    .select('email')
    .eq('is_active', true)

  // A failed read used to look like an empty club, so this returned ok with
  // nobody emailed and the admin was told the club had been.
  if (membersError) {
    console.error('Error loading members to email:', membersError)
    return { ok: false, error: "Couldn't load the club's members" }
  }

  const toEmails = (members ?? []).map(m => m.email).filter(Boolean) as string[]
  if (toEmails.length === 0) return { ok: true }

  const { subject, html } = buildMeetingDateChangedEmail({
    meetingId,
    previousDate,
    newDate: typedMeeting.date,
    startTime: typedMeeting.start_time,
    appUrl,
  })

  const { error } = await sendIndividualEmails(sender.resend, {
    ...sender.envelope,
    to: toEmails,
    subject,
    html,
  })

  if (error) return { ok: false, error }
  return { ok: true }
}

export async function sendVoteEmailDirect(
  roundId: string,
  emailType: VoteEmailType
): Promise<SendVoteEmailResult> {
  // Dedup check — applies to all email types including quorum_warning
  const alreadySent = await hasVoteEmailBeenSent(roundId, emailType)
  if (alreadySent === null) {
    // Send nothing: a missed email is retried on the next run, a duplicate can't be unsent.
    return { ok: false, error: "Couldn't check whether this email was already sent" }
  }
  if (alreadySent) return { ok: true, skipped: true, reason: 'Already sent' }

  const sender = await getEmailSender()
  if (!sender) return { ok: false, error: EMAIL_NOT_SET_UP }
  const appUrl = appBaseUrl()

  const { data: round } = await supabaseAdmin
    .from('vote_rounds')
    .select('*, target_meeting:meetings(date), winner:books(*)')
    .eq('id', roundId)
    .single()

  if (!round) return { ok: false, error: 'Round not found' }

  const typedRound = round as VoteRound & { target_meeting?: { date: string }; winner?: Book }

  const { data: members, error: membersError } = await supabaseAdmin
    .from('members')
    .select('id, name, email')
    .eq('is_active', true)

  if (membersError) {
    console.error('Error loading members to email:', membersError)
    return { ok: false, error: "Couldn't load the club's members" }
  }

  const allMembers = (members ?? []) as Pick<Member, 'id' | 'name' | 'email'>[]

  let subject = ''
  let html = ''
  let toEmails = allMembers.map(m => m.email).filter(Boolean) as string[]

  if (emailType === 'suggestion_opens') {
    const suggestionCloseDate = typedRound.suggestion_closes_at
    const voteOpensDate = typedRound.vote_opens_at
    const meetingDate = typedRound.target_meeting?.date

    ;({ subject, html } = buildSuggestionOpensEmail({
      meetingDate,
      voteOpensAt: voteOpensDate,
      suggestionClosesAt: suggestionCloseDate,
      appUrl,
    }))
  } else if (emailType === 'vote_opens') {
    const { data: noms, error: nomsError } = await supabaseAdmin
      .from('vote_round_nominations')
      .select('*, book:books(*)')
      .eq('round_id', roundId)
    // Otherwise the club is told voting is open with no books listed.
    if (nomsError) return { ok: false, error: "Couldn't load the nominations" }

    const nominations = (noms ?? []) as (VoteRoundNomination & { book: Book })[]
    const closeDate = typedRound.extended_closes_at ?? typedRound.vote_closes_at
    const meetingDate = typedRound.target_meeting?.date

    ;({ subject, html } = buildVoteOpensEmail({
      nominations: nominations.map(n => ({ title: n.book.title, author: n.book.author })),
      meetingDate,
      closeDate,
      appUrl,
    }))
  } else if (emailType === 'quorum_warning') {
    const { data: submittedVotes, error: votesError } = await supabaseAdmin
      .from('ranked_votes')
      .select('member_id')
      .eq('round_id', roundId)
    // Otherwise members who already voted are nagged to vote.
    if (votesError) return { ok: false, error: "Couldn't load who has voted" }

    const votedIds = new Set((submittedVotes ?? []).map(v => v.member_id))
    const nonVoters = allMembers.filter(m => !votedIds.has(m.id))

    if (nonVoters.length === 0) {
      return { ok: true, skipped: true, reason: 'All members have voted' }
    }

    const needed = await loadVotesNeeded()
    if (needed === null) return { ok: false, error: "Couldn't count the club's members" }

    const voteCount = votedIds.size
    const closeDate = typedRound.extended_closes_at ?? typedRound.vote_closes_at
    toEmails = nonVoters.map(m => m.email).filter(Boolean) as string[]

    ;({ subject, html } = buildQuorumWarningEmail({ voteCount, votesNeeded: needed, closeDate, appUrl }))
  } else if (emailType === 'winner') {
    const winner = typedRound.winner
    if (!winner) return { ok: false, error: 'No winner set on this round' }

    // Resolve book titles for the round-by-round narration from this round's
    // nominations — every book_id in the trace is one of them.
    const { data: winnerNoms, error: winnerNomsError } = await supabaseAdmin
      .from('vote_round_nominations')
      .select('*, book:books(*)')
      .eq('round_id', roundId)
    // Otherwise the result email calls every book "a book".
    if (winnerNomsError) return { ok: false, error: "Couldn't load the nominations" }
    const titleById = new Map<string, string>(
      ((winnerNoms ?? []) as (VoteRoundNomination & { book?: Book })[]).map(n => [
        n.book_id,
        n.book?.title ?? 'a book',
      ])
    )
    const closeDate = typedRound.extended_closes_at ?? typedRound.vote_closes_at

    ;({ subject, html } = buildWinnerEmail({
      winner,
      meetingDate: typedRound.target_meeting?.date ?? null,
      status: typedRound.status,
      trace: typedRound.rcv_trace,
      closeDate,
      titleOf: id => titleById.get(id) ?? 'a book',
      appUrl,
      settings: await getClubSettings(),
    }))
  }

  if (toEmails.length === 0) return { ok: true, skipped: true, reason: 'No recipients' }

  const { error: sendError } = await sendIndividualEmails(sender.resend, {
    ...sender.envelope,
    to: toEmails,
    subject,
    html,
  })

  if (sendError) {
    console.error('Resend error:', sendError)
    return { ok: false, error: 'Email send failed' }
  }

  const { error: logError } = await logVoteEmailSent(roundId, emailType)
  if (logError) console.error('Vote email sent but log write failed — duplicate emails possible for round', roundId, ':', logError)
  return { ok: true, sent: true, recipients: toEmails.length }
}

// ── Server-side equivalents of lib/data.ts read functions ─────────────────────
//
// Every function below is a direct copy of its counterpart in data.ts with
// `supabase` replaced by `supabaseAdmin`. Use these in server components so
// that reads bypass RLS entirely and don't depend on an authenticated session.
// The browser-client versions in data.ts are for client components only.

/** Active members by id and name: this list reaches public pages (#232). */
export async function getMembersServer(): Promise<Pick<Member, 'id' | 'name'>[]> {
  const { data, error } = await supabaseAdmin
    .from('members')
    .select('id, name')
    .eq('is_active', true)
    .order('name')
  if (error) { console.error('Error fetching members (server):', error); return [] }
  return data ?? []
}

export async function getMemberOptionsServer(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabaseAdmin
    .from('members')
    .select('id, name')
    .eq('is_active', true)
    .order('name')
  if (error) { console.error('Error fetching member options (server):', error); return [] }
  return data ?? []
}

export async function getLastHostServer(): Promise<{ id: string; name: string; date: string } | null> {
  const today = await getClubToday()
  const { data, error } = await supabaseAdmin
    .from('meetings')
    .select('date, host_id, host:members!meetings_host_id_fkey(id, name)')
    .lt('date', today)
    .neq('status', 'cancelled')
    .not('host_id', 'is', null)
    .not('book_id', 'is', null)
    .order('date', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error || !data) return null
  type HostJoin = { id: string; name: string }
  const host = data.host as HostJoin | HostJoin[] | null
  const id = Array.isArray(host) ? host[0]?.id : host?.id
  const name = Array.isArray(host) ? host[0]?.name : host?.name
  return id && name ? { id, name, date: data.date as string } : null
}

export async function getPastMeetingsServer(): Promise<Meeting[]> {
  const today = await getClubToday()
  const { data, error } = await supabaseAdmin
    .from('meetings')
    .select(`
      *,
      book:books(*),
      host:members!meetings_host_id_fkey(id, name),
      ratings:meeting_ratings(${RATING_COLUMNS}, member:members(id, name)),
      discussion_questions(id)
    `)
    .lt('date', today)
    .neq('status', 'cancelled')
    .not('book_id', 'is', null)
    .order('date', { ascending: false })
  if (error) { console.error('Error fetching past meetings (server):', error); return [] }
  return ((data ?? []) as Meeting[]).map(toPublicMeeting)
}

export async function getSuggestionsServer(): Promise<Book[]> {
  const { data, error } = await supabaseAdmin
    .from('books')
    .select(`
      *,
      suggested_by_member:members!books_suggested_by_fkey(id, name),
      interests:book_interests(id, book_id, member_id, created_at, already_read, is_interested, dismissed, member:members(id, name))
    `)
    .order('created_at', { ascending: false })
  if (error) { console.error('Error fetching suggestions (server):', error); return [] }
  return data ?? []
}

export async function getOpenSchedulePollServer(meetingId: string): Promise<SchedulePoll | null> {
  const { data, error } = await supabaseAdmin
    .from('schedule_polls')
    .select(`*, responses:schedule_poll_responses(*, member:members(id, name))`)
    .eq('meeting_id', meetingId)
    .eq('is_open', true)
    .maybeSingle()
  if (error) { console.error('Error fetching schedule poll (server):', error); return null }
  return data
}

export async function getMemberProfileServer(memberId: string): Promise<MemberProfile | null> {
  const today = await getClubToday()
  const [memberRes, hostedRes, ratingsRes, suggestedRes] = await Promise.all([
    supabaseAdmin.from('members').select('id, name').eq('id', memberId).maybeSingle(),
    supabaseAdmin.from('meetings').select('*, book:books(*)').eq('host_id', memberId).lt('date', today).neq('status', 'cancelled').not('book_id', 'is', null).order('date', { ascending: false }),
    supabaseAdmin.from('meeting_ratings').select(`${RATING_COLUMNS}, meeting:meetings(id, date, book:books(id, title, author, cover_url, is_nonfiction))`).eq('member_id', memberId).order('created_at', { ascending: false }),
    supabaseAdmin.from('books').select('*, interests:book_interests(id, book_id, member_id, created_at, already_read, is_interested, dismissed, member:members(id, name))').eq('suggested_by', memberId).order('created_at', { ascending: false }),
  ])
  if (!memberRes.data) return null
  return {
    member: memberRes.data as Member,
    hosted: ((hostedRes.data ?? []) as Meeting[]).map(toPublicMeeting),
    ratings: hidePrivateReactions(ratingsRes.data as MeetingRating[] | null),
    suggested: (suggestedRes.data ?? []) as Book[],
  }
}

export async function getVoteRoundVoteCountServer(roundId: string): Promise<number> {
  const { count, error } = await supabaseAdmin
    .from('ranked_votes')
    .select('*', { count: 'exact', head: true })
    .eq('round_id', roundId)
  if (error) { console.error('Error counting votes (server):', error); return 0 }
  return count ?? 0
}

export async function getMemberRankedVoteServer(roundId: string, memberId: string): Promise<RankedVote | null> {
  const { data, error } = await supabaseAdmin
    .from('ranked_votes')
    .select('*')
    .eq('round_id', roundId)
    .eq('member_id', memberId)
    .maybeSingle()
  if (error) { console.error('Error fetching member ranked vote (server):', error); return null }
  return data as RankedVote | null
}

export async function getCompletedVoteRoundForMeetingServer(meetingId: string): Promise<VoteRound | null> {
  const { data, error } = await supabaseAdmin
    .from('vote_rounds')
    .select('*')
    .eq('target_meeting_id', meetingId)
    .in('status', ['complete', 'fallback'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) { console.error('Error fetching completed vote round (server):', error); return null }
  return data as VoteRound | null
}

export async function getBookByIdServer(bookId: string): Promise<Book | null> {
  const { data, error } = await supabaseAdmin
    .from('books')
    .select('*, suggested_by_member:members!books_suggested_by_fkey(id, name), interests:book_interests(id, book_id, member_id, created_at, already_read, is_interested, dismissed, member:members(id, name))')
    .eq('id', bookId)
    .maybeSingle()
  if (error) { console.error('Error fetching book (server):', error); return null }
  return data as Book | null
}

export async function getMeetingsForBookServer(bookId: string): Promise<Meeting[]> {
  const { data, error } = await supabaseAdmin
    .from('meetings')
    .select(`*, book:books(*), host:members!meetings_host_id_fkey(id, name), ratings:meeting_ratings(${RATING_COLUMNS})`)
    .eq('book_id', bookId)
    .order('date', { ascending: false })
  if (error) { console.error('Error fetching meetings for book (server):', error); return [] }
  return ((data ?? []) as Meeting[]).map(toPublicMeeting)
}

export async function getMeetingServer(meetingId: string): Promise<Meeting | null> {
  const { data, error } = await supabaseAdmin
    .from('meetings')
    .select(`
      *,
      book:books(*),
      host:members!meetings_host_id_fkey(id, name),
      ratings:meeting_ratings(${RATING_COLUMNS}, member:members(id, name)),
      rsvps:meeting_rsvps(*, member:members(id, name))
    `)
    .eq('id', meetingId)
    .maybeSingle()

  if (error) { console.error('Error fetching meeting (server):', error); return null }
  return data ? toPublicMeeting(data as Meeting) : null
}
