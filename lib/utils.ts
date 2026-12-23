import { format, parseISO, differenceInDays } from 'date-fns'
import type { Meeting, VoteRound, ClubStatus, ClubSettings } from '@/lib/types'

export function formatDate(dateStr: string): string {
  return format(parseISO(dateStr), 'EEEE, MMMM d, yyyy')
}

export function formatShortDate(dateStr: string): string {
  return format(parseISO(dateStr), 'MMM d, yyyy')
}

/** The weekday alone ("Saturday"), for copy that names the day a meeting falls on. */
export function formatWeekday(dateStr: string): string {
  return format(parseISO(dateStr), 'EEEE')
}

export const MEETING_ORDINALS = ['first', 'second', 'third', 'fourth', 'last'] as const
export type MeetingOrdinal = (typeof MEETING_ORDINALS)[number]

/**
 * Intervals are restricted to divisors of 12 so the anchor month repeats
 * cleanly every year. Any other value drifts: every 5 months from January
 * lands on eight different months of the year within three years, at which
 * point "starting in January" describes nothing.
 */
export const MEETING_INTERVALS = [1, 2, 3, 4, 6, 12] as const

/**
 * Reproduces the schedule that was hardcoded before club_settings existed:
 * first Saturday of every month, twelve months ahead. Used when the settings
 * row is missing or unreadable, so a fresh install still generates meetings.
 */
export const DEFAULT_CLUB_SETTINGS = {
  meeting_ordinal: 'first',
  meeting_weekday: 6,
  meeting_interval_months: 1,
  meeting_anchor_month: 0,
  runway_months: 12,
  club_name: null,
  library_name: null,
  library_search_url: null,
  library_author_search_url: null,
  setup_completed_at: null,
} as const satisfies ClubSettings

/**
 * Whether the club meets in a given month, given how often it meets and which
 * month the interval counts from.
 *
 * Counts in absolute months so the pattern holds across year boundaries. At an
 * interval of 1 every month qualifies and the anchor is irrelevant.
 */
export function isMeetingMonth(
  year: number,
  month: number,
  anchorMonth: number,
  intervalMonths: number
): boolean {
  if (intervalMonths <= 1) return true
  const monthsFromAnchor = year * 12 + month - anchorMonth
  return ((monthsFromAnchor % intervalMonths) + intervalMonths) % intervalMonths === 0
}

/** 0 = Sunday, matching JavaScript's getDay(). */
export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const

/**
 * The date of the Nth given weekday in a month, as "YYYY-MM-DD".
 *
 * `month` is 0-indexed, matching Date. `weekday` is 0 = Sunday.
 *
 * "last" means the final occurrence in the month, which is the fourth or fifth
 * depending on the month. Asking for the fourth when a month only has four is
 * fine; asking for a fifth is not expressible, which is deliberate — a club
 * that meets on a fifth Tuesday would skip months, and this rule is monthly.
 *
 * Built from local date parts rather than toISOString(), so the day can't shift
 * across timezones — the same reason formatFinishedDate does.
 */
export function nthWeekdayOfMonth(
  year: number,
  month: number,
  ordinal: MeetingOrdinal,
  weekday: number
): string {
  let day: number

  if (ordinal === 'last') {
    // Walk back from the final day of the month to the first matching weekday.
    const lastDay = new Date(year, month + 1, 0).getDate()
    const lastWeekday = new Date(year, month, lastDay).getDay()
    day = lastDay - ((lastWeekday - weekday + 7) % 7)
  } else {
    const firstWeekday = new Date(year, month, 1).getDay()
    const firstMatch = 1 + ((weekday - firstWeekday + 7) % 7)
    const offset = MEETING_ORDINALS.indexOf(ordinal) // first = 0, fourth = 3
    day = firstMatch + offset * 7
  }

  const mm = String(month + 1).padStart(2, '0')
  const dd = String(day).padStart(2, '0')
  return `${year}-${mm}-${dd}`
}

/**
 * Formats a meeting's start_time ("HH:MM:SS" or "HH:MM") as "7:00 PM".
 * Built from the parts rather than parsed as a date, since it carries no date.
 */
export function formatMeetingTime(timeStr: string): string {
  const [hours, minutes] = timeStr.split(':').map(Number)
  return format(new Date(2000, 0, 1, hours, minutes), 'h:mm a')
}

/**
 * Returns the RSVPs given before the meeting's date last changed — the people
 * who agreed to a date that has since moved. Empty when the date has never
 * changed. Time changes deliberately don't count.
 */
export function staleRsvps<T extends { updated_at: string }>(
  rsvps: T[],
  dateChangedAt: string | null
): T[] {
  if (!dateChangedAt) return []
  return rsvps.filter(r => new Date(r.updated_at) < new Date(dateChangedAt))
}

/**
 * Formats a timestamp as "Month YYYY", e.g. "July 2026". Used for the
 * "How the {month} vote went" heading in the winner email.
 */
export function formatMonthYear(dateStr: string): string {
  return format(parseISO(dateStr), 'MMMM yyyy')
}

/**
 * Formats a shelf entry's finished_date for display, e.g. "June 8, 2026".
 * Built from the local date parts rather than parsing the string as UTC, so the
 * day never shifts across timezones.
 */
export function formatFinishedDate(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number)
  return format(new Date(year, month - 1, day), 'MMMM d, yyyy')
}

export function daysUntil(dateStr: string): number {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return differenceInDays(parseISO(dateStr), today)
}

/** Returns true when a meeting is close enough that attendance/host info
 *  should be surfaced above the book. Threshold: 10 days or fewer. */
export function isCloseMeeting(daysAway: number): boolean {
  return daysAway <= 10
}

export function averageStars(ratings: Array<{ stars: number | null }>): number | null {
  const valid = ratings.filter(r => r.stars !== null).map(r => r.stars as number)
  if (valid.length === 0) return null
  return valid.reduce((a, b) => a + b, 0) / valid.length
}

export function renderStars(stars: number): string {
  const full = Math.round(stars)
  return '★'.repeat(full) + '☆'.repeat(5 - full)
}

/**
 * The club's display name. Defaults to a generic name so a fresh install works
 * before anyone has configured anything.
 */
export function clubName(settings: Pick<ClubSettings, 'club_name'>): string {
  return settings.club_name || 'Book Club'
}

/**
 * The library whose catalog books link to, or null when none is configured.
 * Used for link text, so it should read naturally after "Find it at the ".
 */
export function libraryName(settings: Pick<ClubSettings, 'library_name'>): string | null {
  return settings.library_name || null
}

function buildLibraryUrl(query: string, template: string | undefined): string | null {
  if (!template) return null
  return template.replace('{query}', encodeURIComponent(query))
}

/**
 * Catalog search URL for a title and author, or null when no library is
 * configured — in which case callers omit the link rather than sending people
 * to someone else's library.
 *
 * The template carries a {query} placeholder, so any catalog works:
 * BiblioCommons, a local OPAC, WorldCat.
 */
export function libraryUrl(
  settings: Pick<ClubSettings, 'library_search_url'>,
  title: string,
  author: string
): string | null {
  return buildLibraryUrl(`${title} ${author}`, settings.library_search_url ?? undefined)
}

/**
 * Catalog search URL for an author. Falls back to the keyword template when no
 * author-specific one is set, since many catalogs don't distinguish them.
 */
export function libraryAuthorUrl(
  settings: Pick<ClubSettings, 'library_author_search_url' | 'library_search_url'>,
  author: string
): string | null {
  return buildLibraryUrl(
    author,
    settings.library_author_search_url ?? settings.library_search_url ?? undefined
  )
}

/**
 * Computes a map of bookId → ClubStatus from meeting and vote round data.
 * Priority: current-pick > club-selection > up-for-vote > in-pool
 */
/**
 * Today as a YYYY-MM-DD string. Matches the UTC-date convention the meeting
 * queries use for the past/upcoming boundary, so all surfaces agree on when a
 * meeting flips from upcoming to past.
 *
 * Note: this boundary is UTC, not the club's timezone. See #181's follow-up on
 * making it timezone-aware ("morning after" in Pacific rather than at UTC
 * midnight). Kept consistent with the existing queries for now.
 */
export function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * A meeting is "past" — it happened and its book is open for ratings — once its
 * date has passed, it wasn't cancelled, and it has a book. A book is the proof a
 * real meeting happened: an empty generated slot that ages out has no book and
 * is not a meeting the club had. Completion is no longer a separate flag (#181).
 */
export function isPastMeeting(
  m: Pick<Meeting, 'status' | 'book_id' | 'date'>,
  today: string = todayISO()
): boolean {
  return m.status !== 'cancelled' && !!m.book_id && m.date < today
}

/**
 * A meeting is "upcoming" while its date hasn't passed and it isn't cancelled.
 * Unlike past, it need not have a book yet — an unbooked future slot is still an
 * upcoming meeting.
 */
export function isUpcomingMeeting(
  m: Pick<Meeting, 'status' | 'date'>,
  today: string = todayISO()
): boolean {
  return m.status !== 'cancelled' && m.date >= today
}

export function computeClubStatuses(
  meetings: Meeting[],
  activeVoteRound: VoteRound | null,
  poolBookIds?: Set<string>,
  today: string = todayISO()
): Record<string, ClubStatus> {
  const statuses: Record<string, ClubStatus> = {}

  // Step 0: Suggestion pool → in-pool (lowest priority, overridden by all meeting-based statuses)
  for (const bookId of poolBookIds ?? []) {
    statuses[bookId] = { type: 'in-pool' }
  }

  // Step 1: Active vote round nominations → up-for-vote (only when voting is actually open)
  if (activeVoteRound?.status === 'voting' || activeVoteRound?.status === 'extended') {
    for (const nom of activeVoteRound.nominations ?? []) {
      statuses[nom.book_id] = { type: 'up-for-vote' }
    }
  }

  // Step 2: Any meeting with a book → club-selection (overrides step 1). This is
  // every book the club picked, whatever the meeting's outcome: past held, past
  // cancelled, or a later upcoming one. Cancelling doesn't unpick a book (#205).
  for (const meeting of meetings) {
    if (!meeting.book_id) continue
    statuses[meeting.book_id] = { type: 'club-selection', date: meeting.date }
  }

  // Step 3: The single next upcoming meeting's book → current-pick (overrides
  // step 2). It's the one book to read now; everything else stays a selection.
  const nextUpcoming = meetings
    .filter(m => isUpcomingMeeting(m, today) && m.book_id)
    .sort((a, b) => a.date.localeCompare(b.date))[0]

  if (nextUpcoming?.book_id) {
    statuses[nextUpcoming.book_id] = { type: 'current-pick' }
  }

  return statuses
}

/**
 * Returns true when a vote round has passed the deadline for its current phase
 * but the cron has not yet cleaned it up — a "stranded" round that pages should
 * treat as no longer active.
 *
 * Only voting and extended rounds can be stranded. A suggesting round past its
 * suggestion_closes_at is meant to be advanced to voting by the cron, not
 * hidden, so it is never reported as expired here — same reason the cron must
 * still be able to see it.
 */
export function isVoteRoundExpired(round: VoteRound, now: Date = new Date()): boolean {
  if (round.status === 'voting') {
    return new Date(round.vote_closes_at) < now
  }
  if (round.status === 'extended') {
    return !!round.extended_closes_at && new Date(round.extended_closes_at) < now
  }
  return false
}

/**
 * Returns true if the discussion question window has closed for a meeting.
 * Questions are open through the day after the meeting date (local time).
 * e.g. meeting on April 4 → questions open April 4 + 5, closed from April 6 onward.
 */
export function isQuestionsClosed(meetingDate: string): boolean {
  const [y, m, d] = meetingDate.split('-').map(Number)
  // Closed once local midnight of (meeting date + 2) has passed
  const closedAt = new Date(y, m - 1, d + 2)
  return new Date() >= closedAt
}

/** The domain of an email address, bare or with a name: "Books <a@b.com>" gives "b.com". */
export function bareDomain(address: string): string | null {
  const match = address.match(/<([^>]+)>/)
  return (match ? match[1] : address).trim().split('@')[1]?.toLowerCase() ?? null
}
