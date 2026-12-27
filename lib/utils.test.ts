import { describe, it, expect } from 'vitest'
import {
  formatDate,
  formatShortDate,
  formatWeekday,
  nthWeekdayOfMonth,
  isMeetingMonth,
  MEETING_INTERVALS,
  daysUntil,
  isCloseMeeting,
  averageStars,
  renderStars,
  clubName,
  libraryName,
  libraryUrl,
  libraryAuthorUrl,
  isVoteRoundExpired,
  isQuestionsClosed,
  computeClubStatuses,
  formatFinishedDate,
  formatMeetingTime,
  staleRsvps,
} from './utils'
import type { Meeting, VoteRound, VoteRoundNomination } from './types'

// ─── formatDate ──────────────────────────────────────────────────────────────

describe('formatDate', () => {
  it('formats a date string to full weekday format', () => {
    expect(formatDate('2026-04-04')).toBe('Saturday, April 4, 2026')
  })

  it('handles a single-digit day without zero-padding', () => {
    expect(formatDate('2026-01-03')).toBe('Saturday, January 3, 2026')
  })

  it('formats a date at the start of the year', () => {
    expect(formatDate('2026-01-01')).toBe('Thursday, January 1, 2026')
  })
})

// ─── formatShortDate ─────────────────────────────────────────────────────────

describe('nthWeekdayOfMonth', () => {
  // The club's real rule today: first Saturday. These are the dates
  // ensureFutureMeetings actually generated before this was configurable.
  it('matches the previous hardcoded first-Saturday behaviour', () => {
    expect(nthWeekdayOfMonth(2026, 8, 'first', 6)).toBe('2026-09-05')
    expect(nthWeekdayOfMonth(2026, 9, 'first', 6)).toBe('2026-10-03')
    expect(nthWeekdayOfMonth(2026, 11, 'first', 6)).toBe('2026-12-05')
    expect(nthWeekdayOfMonth(2027, 0, 'first', 6)).toBe('2027-01-02')
  })

  it('handles every ordinal for the same weekday', () => {
    // July 2027 Fridays: 2, 9, 16, 23, 30
    expect(nthWeekdayOfMonth(2027, 6, 'first', 5)).toBe('2027-07-02')
    expect(nthWeekdayOfMonth(2027, 6, 'second', 5)).toBe('2027-07-09')
    expect(nthWeekdayOfMonth(2027, 6, 'third', 5)).toBe('2027-07-16')
    expect(nthWeekdayOfMonth(2027, 6, 'fourth', 5)).toBe('2027-07-23')
    expect(nthWeekdayOfMonth(2027, 6, 'last', 5)).toBe('2027-07-30')
  })

  it('distinguishes last from fourth when the month has five', () => {
    // July 2027 has five Fridays, so last is the fifth, not the fourth.
    expect(nthWeekdayOfMonth(2027, 6, 'fourth', 5)).not.toBe(
      nthWeekdayOfMonth(2027, 6, 'last', 5)
    )
    // June 2027 has four Fridays (4, 11, 18, 25), so they coincide.
    expect(nthWeekdayOfMonth(2027, 5, 'fourth', 5)).toBe('2027-06-25')
    expect(nthWeekdayOfMonth(2027, 5, 'last', 5)).toBe('2027-06-25')
  })

  it('handles a weekday that falls on the 1st', () => {
    // 2027-05-01 is a Saturday, so the first Saturday is the 1st itself.
    expect(nthWeekdayOfMonth(2027, 4, 'first', 6)).toBe('2027-05-01')
  })

  it('handles February in a leap year and a common year', () => {
    // 2028 is a leap year: Feb 29 is a Tuesday, the last Tuesday.
    expect(nthWeekdayOfMonth(2028, 1, 'last', 2)).toBe('2028-02-29')
    // 2027 is not: Feb ends on the 28th, a Sunday.
    expect(nthWeekdayOfMonth(2027, 1, 'last', 0)).toBe('2027-02-28')
  })

  it('pads single-digit months and days', () => {
    expect(nthWeekdayOfMonth(2027, 0, 'first', 5)).toBe('2027-01-01')
  })

  // Built from local parts rather than toISOString(), which shifts the day
  // backwards on hosts ahead of UTC.
  it('returns the local date regardless of timezone offset', () => {
    const d = new Date(2027, 0, 2)
    expect(nthWeekdayOfMonth(2027, 0, 'first', 6)).toBe('2027-01-02')
    expect(d.getDate()).toBe(2)
  })
})

describe('isMeetingMonth', () => {
  it('accepts every month at an interval of 1, whatever the anchor', () => {
    for (let m = 0; m < 12; m++) {
      expect(isMeetingMonth(2027, m, 0, 1)).toBe(true)
      expect(isMeetingMonth(2027, m, 7, 1)).toBe(true)
    }
  })

  it('every 2 months from January picks the odd months', () => {
    const months = [...Array(12).keys()].filter(m => isMeetingMonth(2027, m, 0, 2))
    // 0-indexed: Jan, Mar, May, Jul, Sep, Nov
    expect(months).toEqual([0, 2, 4, 6, 8, 10])
  })

  it('every 2 months from February picks the even months instead', () => {
    const months = [...Array(12).keys()].filter(m => isMeetingMonth(2027, m, 1, 2))
    expect(months).toEqual([1, 3, 5, 7, 9, 11])
  })

  it('every 3 months from February gives a quarterly pattern', () => {
    const months = [...Array(12).keys()].filter(m => isMeetingMonth(2027, m, 1, 3))
    // Feb, May, Aug, Nov
    expect(months).toEqual([1, 4, 7, 10])
  })

  it('every 6 months from January gives two meetings a year', () => {
    const months = [...Array(12).keys()].filter(m => isMeetingMonth(2027, m, 0, 6))
    expect(months).toEqual([0, 6])
  })

  // The reason MEETING_INTERVALS only contains divisors of 12: the pattern has
  // to be the same set of months every year, or the anchor stops describing it.
  it('keeps the same months across a year boundary', () => {
    for (const interval of MEETING_INTERVALS) {
      const y1 = [...Array(12).keys()].filter(m => isMeetingMonth(2027, m, 0, interval))
      const y2 = [...Array(12).keys()].filter(m => isMeetingMonth(2028, m, 0, interval))
      const y3 = [...Array(12).keys()].filter(m => isMeetingMonth(2035, m, 0, interval))
      expect(y2).toEqual(y1)
      expect(y3).toEqual(y1)
    }
  })

  it('counts in both directions from the anchor, not just forward', () => {
    // A December anchor selects the same set as a February one: the interval
    // divides the year, so anchoring late in the year still includes months
    // earlier in it. Feb, Apr, Jun, Aug, Oct, Dec.
    const fromDecember = [...Array(12).keys()].filter(m => isMeetingMonth(2027, m, 11, 2))
    expect(fromDecember).toEqual([1, 3, 5, 7, 9, 11])
    expect(fromDecember).toEqual(
      [...Array(12).keys()].filter(m => isMeetingMonth(2027, m, 1, 2))
    )
  })

  it('spans a year boundary continuously', () => {
    // Nov 2026 and Jan 2027 both qualify at 2 months from January; the December
    // between them does not.
    expect(isMeetingMonth(2026, 10, 0, 2)).toBe(true)
    expect(isMeetingMonth(2026, 11, 0, 2)).toBe(false)
    expect(isMeetingMonth(2027, 0, 0, 2)).toBe(true)
  })
})

describe('formatWeekday', () => {
  it('returns the weekday name alone', () => {
    expect(formatWeekday('2026-06-14')).toBe('Sunday')
    expect(formatWeekday('2026-06-11')).toBe('Thursday')
  })
})

describe('formatShortDate', () => {
  it('formats a date to short format', () => {
    expect(formatShortDate('2026-04-04')).toBe('Apr 4, 2026')
  })

  it('formats a double-digit day correctly', () => {
    expect(formatShortDate('2026-11-28')).toBe('Nov 28, 2026')
  })


})

// ─── daysUntil ───────────────────────────────────────────────────────────────
//
// `today` is the club's date. Working that out is tested in lib/club-date.test.ts.

describe('daysUntil', () => {
  it.each([
    ['2026-04-04', '2026-03-02', 33],
    ['2026-03-02', '2026-03-02', 0],
    ['2026-02-28', '2026-03-02', -2],
    ['2027-01-22', '2026-12-23', 30], // the case in #306
  ])('counts whole days to %s from %s', (date, today, days) => {
    expect(daysUntil(date, today)).toBe(days)
  })
})

describe('isQuestionsClosed', () => {
  it('stays open through the day after the meeting', () => {
    expect(isQuestionsClosed('2026-04-04', '2026-04-04')).toBe(false)
    expect(isQuestionsClosed('2026-04-04', '2026-04-05')).toBe(false)
    expect(isQuestionsClosed('2026-04-04', '2026-04-06')).toBe(true)
  })
})

// ─── isCloseMeeting ───────────────────────────────────────────────────────────

describe('isCloseMeeting', () => {
  it('returns true when 10 days away', () => {
    expect(isCloseMeeting(10)).toBe(true)
  })

  it('returns true when 0 days away (today)', () => {
    expect(isCloseMeeting(0)).toBe(true)
  })

  it('returns true when 1 day away', () => {
    expect(isCloseMeeting(1)).toBe(true)
  })

  it('returns false when 11 days away', () => {
    expect(isCloseMeeting(11)).toBe(false)
  })

  it('returns false when far out', () => {
    expect(isCloseMeeting(30)).toBe(false)
  })
})

// ─── averageStars ─────────────────────────────────────────────────────────────

describe('averageStars', () => {
  it('returns the average of numeric ratings', () => {
    expect(averageStars([{ stars: 4 }, { stars: 5 }, { stars: 3 }])).toBe(4)
  })

  it('returns null for an empty array', () => {
    expect(averageStars([])).toBeNull()
  })

  it('returns null when all ratings are null', () => {
    expect(averageStars([{ stars: null }, { stars: null }])).toBeNull()
  })

  it('ignores null ratings and averages only valid ones', () => {
    // Only 4 and 2 are valid; null is skipped. Average = 3.
    expect(averageStars([{ stars: 4 }, { stars: null }, { stars: 2 }])).toBe(3)
  })

  it('returns the single rating when only one is provided', () => {
    expect(averageStars([{ stars: 5 }])).toBe(5)
  })

  it('returns a decimal average when ratings do not divide evenly', () => {
    expect(averageStars([{ stars: 4 }, { stars: 5 }])).toBe(4.5)
  })
})

// ─── renderStars ──────────────────────────────────────────────────────────────

describe('renderStars', () => {
  it('renders 5 full stars for a rating of 5', () => {
    expect(renderStars(5)).toBe('★★★★★')
  })

  it('renders 0 full stars for a rating of 0', () => {
    expect(renderStars(0)).toBe('☆☆☆☆☆')
  })

  it('renders 3 full and 2 empty stars for a rating of 3', () => {
    expect(renderStars(3)).toBe('★★★☆☆')
  })

  it('rounds 4.5 up to 5 full stars', () => {
    expect(renderStars(4.5)).toBe('★★★★★')
  })

  it('rounds 4.4 down to 4 full stars', () => {
    expect(renderStars(4.4)).toBe('★★★★☆')
  })

  it('rounds 2.5 up to 3 full stars', () => {
    expect(renderStars(2.5)).toBe('★★★☆☆')
  })
})

// ─── club + library config (#173: read from settings, not env vars) ──────────

describe('clubName', () => {
  it('uses the configured name', () => {
    expect(clubName({ club_name: 'Brookside Books' })).toBe('Brookside Books')
  })

  // A fresh install should read sensibly before anyone configures anything
  it('falls back to a generic name when unset', () => {
    expect(clubName({ club_name: null })).toBe('Book Club')
  })
})

describe('library links', () => {
  it('fills {query} with the encoded title and author', () => {
    expect(
      libraryUrl(
        { library_search_url: 'https://cat.test/search?q={query}' },
        'The Overstory',
        'Richard Powers'
      )
    ).toBe('https://cat.test/search?q=The%20Overstory%20Richard%20Powers')
  })

  // No library configured means no link, rather than sending people to someone
  // else's catalogue
  it('returns null when no catalogue is configured', () => {
    expect(libraryUrl({ library_search_url: null }, 'A', 'B')).toBeNull()
    expect(
      libraryAuthorUrl({ library_author_search_url: null, library_search_url: null }, 'B')
    ).toBeNull()
    expect(libraryName({ library_name: null })).toBeNull()
  })

  it('uses the author template when one is set', () => {
    expect(
      libraryAuthorUrl(
        {
          library_author_search_url: 'https://cat.test/author?q={query}',
          library_search_url: 'https://cat.test/kw?q={query}',
        },
        'Ann Patchett'
      )
    ).toBe('https://cat.test/author?q=Ann%20Patchett')
  })

  it('falls back to the keyword template for authors when no author one is set', () => {
    expect(
      libraryAuthorUrl(
        { library_author_search_url: null, library_search_url: 'https://cat.test/kw?q={query}' },
        'Ann Patchett'
      )
    ).toBe('https://cat.test/kw?q=Ann%20Patchett')
  })
})
// ─── isVoteRoundExpired ────────────────────────────────────────────────────────

function makeRound(overrides: Partial<VoteRound> = {}): VoteRound {
  return {
    id: 'round-1',
    target_meeting_id: 'meeting-1',
    suggestion_opens_at: '2026-07-01T00:00:00Z',
    suggestion_closes_at: '2026-07-05T00:00:00Z',
    vote_opens_at: '2026-07-05T00:00:00Z',
    vote_closes_at: '2026-07-08T00:00:00Z',
    extended_closes_at: null,
    status: 'voting',
    winner_book_id: null,
    rcv_trace: null,
    created_at: '2026-07-01T00:00:00Z',
    ...overrides,
  }
}

describe('isVoteRoundExpired', () => {
  const now = new Date('2026-07-10T00:00:00Z')

  it('reports a voting round past its close date as expired', () => {
    expect(isVoteRoundExpired(makeRound({ status: 'voting' }), now)).toBe(true)
  })

  it('reports a voting round still within its window as not expired', () => {
    expect(
      isVoteRoundExpired(makeRound({ status: 'voting', vote_closes_at: '2026-07-20T00:00:00Z' }), now)
    ).toBe(false)
  })

  it('reports an extended round past its extended close date as expired', () => {
    expect(
      isVoteRoundExpired(
        makeRound({ status: 'extended', extended_closes_at: '2026-07-09T00:00:00Z' }),
        now
      )
    ).toBe(true)
  })

  it('treats an extended round with no extended close date as not expired', () => {
    expect(
      isVoteRoundExpired(makeRound({ status: 'extended', extended_closes_at: null }), now)
    ).toBe(false)
  })

  it('never reports a suggesting round as expired, even past its suggestion window', () => {
    // A suggesting round past its window is advanced to voting by the cron,
    // not stranded — so it must not be hidden from pages or the cron (#94).
    expect(
      isVoteRoundExpired(
        makeRound({ status: 'suggesting', suggestion_closes_at: '2026-07-01T00:00:00Z' }),
        now
      )
    ).toBe(false)
  })
})

// ─── computeClubStatuses ───────────────────────────────────────────────────────

function makeNomination(bookId: string): VoteRoundNomination {
  return { id: `nom-${bookId}`, round_id: 'round-1', book_id: bookId, interest_count_snapshot: 0 }
}

function makeMeetingFixture(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-1',
    date: '2026-05-01',
    book_id: 'book-1',
    host_id: null,
    start_time: null,
    date_changed_at: null,
    status: 'completed',
    discussion_notes: null,
    host_notes: null,
    created_at: '2026-05-01T00:00:00Z',
    ...overrides,
  }
}

describe('computeClubStatuses', () => {
  it('does NOT badge a suggesting-phase nomination as up-for-vote (#94 regression)', () => {
    const round = makeRound({ status: 'suggesting', nominations: [makeNomination('book-9')] })
    const statuses = computeClubStatuses([], round, undefined, '2026-08-23')
    expect(statuses['book-9']).toBeUndefined()
  })

  it('keeps a suggesting-phase nominee in the pool state when it is a pool book', () => {
    const round = makeRound({ status: 'suggesting', nominations: [makeNomination('book-9')] })
    const statuses = computeClubStatuses([], round, new Set(['book-9']), '2026-08-23')
    expect(statuses['book-9']).toEqual({ type: 'in-pool' })
  })

  it('badges a voting-phase nomination as up-for-vote', () => {
    const round = makeRound({ status: 'voting', nominations: [makeNomination('book-9')] })
    expect(computeClubStatuses([], round, undefined, '2026-08-23')['book-9']).toEqual({ type: 'up-for-vote' })
  })

  it('badges an extended-phase nomination as up-for-vote', () => {
    const round = makeRound({ status: 'extended', nominations: [makeNomination('book-9')] })
    expect(computeClubStatuses([], round, undefined, '2026-08-23')['book-9']).toEqual({ type: 'up-for-vote' })
  })

  it('lets a past meeting override an up-for-vote nomination, as a club selection', () => {
    const round = makeRound({ status: 'voting', nominations: [makeNomination('book-1')] })
    const meeting = makeMeetingFixture({ book_id: 'book-1', status: 'completed', date: '2026-03-01' })
    expect(computeClubStatuses([meeting], round, undefined, '2026-08-23')['book-1'].type).toBe('club-selection')
  })

  it('badges a past-dated meeting as a club selection regardless of its status flag (#181)', () => {
    const meeting = makeMeetingFixture({ book_id: 'book-1', status: 'upcoming', date: '2026-03-01' })
    expect(computeClubStatuses([meeting], null, undefined, '2026-08-23')['book-1']?.type).toBe('club-selection')
  })

  it('badges a cancelled meeting’s book as a club selection — cancelling does not unpick it (#205)', () => {
    const meeting = makeMeetingFixture({ book_id: 'book-1', status: 'cancelled', date: '2026-03-01' })
    expect(computeClubStatuses([meeting], null, undefined, '2026-08-23')['book-1']?.type).toBe('club-selection')
  })

  it('badges the soonest upcoming book as the current pick, not a selection (#205)', () => {
    const meeting = makeMeetingFixture({ book_id: 'book-1', status: 'upcoming', date: '2026-12-01' })
    expect(computeClubStatuses([meeting], null, undefined, '2026-08-23')['book-1']?.type).toBe('current-pick')
  })

  it('marks only the soonest upcoming book as current pick; later ones are selections (#205)', () => {
    const soon = makeMeetingFixture({ id: 'm-soon', book_id: 'book-soon', status: 'upcoming', date: '2026-09-05' })
    const later = makeMeetingFixture({ id: 'm-later', book_id: 'book-later', status: 'upcoming', date: '2026-10-03' })
    const statuses = computeClubStatuses([soon, later], null, undefined, '2026-08-23')
    expect(statuses['book-soon']?.type).toBe('current-pick')
    expect(statuses['book-later']?.type).toBe('club-selection')
  })
})

// ─── formatFinishedDate ────────────────────────────────────────────────────────

describe('formatFinishedDate', () => {
  it('formats a finished date with the full day', () => {
    expect(formatFinishedDate('2026-06-08')).toBe('June 8, 2026')
  })

  it('does not zero-pad a single-digit day', () => {
    expect(formatFinishedDate('2026-01-03')).toBe('January 3, 2026')
  })

  it('formats a double-digit day', () => {
    expect(formatFinishedDate('2026-11-28')).toBe('November 28, 2026')
  })

  it('keeps the day stable rather than shifting it across timezones', () => {
    // Built from local date parts, so an early-in-the-month date never rolls
    // back to the previous month the way UTC parsing would.
    expect(formatFinishedDate('2026-03-01')).toBe('March 1, 2026')
  })
})

// ── Meeting time + RSVP staleness (#148) ──────────────────────────────────────

describe('formatMeetingTime', () => {
  it('formats a 24-hour time as a 12-hour clock time', () => {
    expect(formatMeetingTime('19:00:00')).toBe('7:00 PM')
    expect(formatMeetingTime('09:30')).toBe('9:30 AM')
    expect(formatMeetingTime('00:00:00')).toBe('12:00 AM')
    expect(formatMeetingTime('12:15:00')).toBe('12:15 PM')
  })
})

describe('staleRsvps', () => {
  const before = { updated_at: '2026-07-19T12:00:00.000Z' }
  const after = { updated_at: '2026-07-21T12:00:00.000Z' }
  const changedAt = '2026-07-20T12:00:00.000Z'

  it('returns only the RSVPs given before the date changed', () => {
    expect(staleRsvps([before, after], changedAt)).toEqual([before])
  })

  it('returns none when the date has never changed', () => {
    expect(staleRsvps([before, after], null)).toEqual([])
  })

  it('returns none when every reply came after the change', () => {
    expect(staleRsvps([after], changedAt)).toEqual([])
  })
})
