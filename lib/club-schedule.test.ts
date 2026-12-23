import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Per-table chain mock: club_settings and meetings need different responses,
// so the table name decides what comes back.
const {
  mockFrom,
  settingsResult,
  meetingsResult,
  insertSpy,
  insertResult,
  upsertSpy,
  upsertResult,
} = vi.hoisted(() => {
  const settingsResult = { value: { data: null as unknown, error: null as unknown } }
  const upsertResult = { value: { error: null as unknown } }
  const upsertSpy = vi.fn()
  const meetingsResult = { value: { data: [] as unknown[], error: null as unknown } }
  const insertResult = { value: { error: null as unknown } }
  const insertSpy = vi.fn()

  const mockFrom = vi.fn((table: string) => {
    if (table === 'club_settings') {
      return {
        select: () => ({ maybeSingle: async () => settingsResult.value }),
        upsert: async (row: unknown, options: unknown) => {
          upsertSpy(row, options)
          return upsertResult.value
        },
      }
    }
    // meetings
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.gte = () => chain
    chain.eq = async () => meetingsResult.value
    chain.insert = async (rows: unknown) => {
      insertSpy(rows)
      return insertResult.value
    }
    return chain
  })

  return { mockFrom, settingsResult, meetingsResult, insertSpy, insertResult, upsertSpy, upsertResult }
})

vi.mock('./supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
vi.mock('resend', () => ({ Resend: vi.fn().mockImplementation(function () { return {} }) }))

import { getClubSettings, ensureFutureMeetings, completeSetup } from './data-server'
import { DEFAULT_CLUB_SETTINGS } from './utils'

/** The dates inserted, in order. */
function insertedDates(): string[] {
  const rows = insertSpy.mock.calls[0]?.[0] as { date: string }[] | undefined
  return (rows ?? []).map(r => r.date)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  // Mid-month so "starts from next month" is unambiguous.
  vi.setSystemTime(new Date(2026, 7, 20)) // 20 Aug 2026, local
  settingsResult.value = { data: null, error: null }
  meetingsResult.value = { data: [], error: null }
  insertResult.value = { error: null }
  upsertResult.value = { error: null }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('getClubSettings', () => {
  it('returns the stored settings', async () => {
    settingsResult.value = {
      data: {
        meeting_ordinal: 'third',
        meeting_weekday: 5,
        meeting_interval_months: 1,
        meeting_anchor_month: 0,
        runway_months: 6,
      },
      error: null,
    }
    expect(await getClubSettings()).toEqual({
      meeting_ordinal: 'third',
      meeting_weekday: 5,
      meeting_interval_months: 1,
      meeting_anchor_month: 0,
      runway_months: 6,
    })
  })

  // A fresh install has no row yet, and must still generate meetings.
  it('falls back to the defaults when the row is missing', async () => {
    settingsResult.value = { data: null, error: null }
    expect(await getClubSettings()).toEqual(DEFAULT_CLUB_SETTINGS)
  })

  // Degrading to the previous hardcoded behaviour beats generating nothing.
  it('falls back to the defaults when the read fails', async () => {
    settingsResult.value = { data: null, error: { message: 'boom' } }
    expect(await getClubSettings()).toEqual(DEFAULT_CLUB_SETTINGS)
  })
})

describe('ensureFutureMeetings', () => {
  it('reproduces the old hardcoded first-Saturday schedule by default', async () => {
    await ensureFutureMeetings()
    const dates = insertedDates()

    expect(dates).toHaveLength(12)
    // Starts next month (September), never the current one.
    expect(dates[0]).toBe('2026-09-05')
    expect(dates[1]).toBe('2026-10-03')
    expect(dates[11]).toBe('2027-08-07')
  })

  it('follows a configured ordinal and weekday', async () => {
    settingsResult.value = {
      data: {
        meeting_ordinal: 'third',
        meeting_weekday: 5,
        meeting_interval_months: 1,
        meeting_anchor_month: 0,
        runway_months: 3,
      },
      error: null,
    }
    await ensureFutureMeetings()

    // Third Fridays: Sep 18, Oct 16, Nov 20 2026.
    expect(insertedDates()).toEqual(['2026-09-18', '2026-10-16', '2026-11-20'])
  })

  it('honours runway_months', async () => {
    settingsResult.value = {
      data: {
        meeting_ordinal: 'first',
        meeting_weekday: 6,
        meeting_interval_months: 1,
        meeting_anchor_month: 0,
        runway_months: 2,
      },
      error: null,
    }
    await ensureFutureMeetings()
    expect(insertedDates()).toHaveLength(2)
  })

  it('skips the months in between at an interval above 1', async () => {
    settingsResult.value = {
      data: {
        meeting_ordinal: 'first',
        meeting_weekday: 6,
        meeting_interval_months: 2,
        meeting_anchor_month: 0, // January, so the odd calendar months
        runway_months: 12,
      },
      error: null,
    }
    await ensureFutureMeetings()

    // Clock is 20 Aug 2026, so generation starts from September.
    // First Saturdays of Sep 2026, Nov 2026, Jan 2027, Mar/May/Jul 2027.
    expect(insertedDates()).toEqual([
      '2026-09-05',
      '2026-11-07',
      '2027-01-02',
      '2027-03-06',
      '2027-05-01',
      '2027-07-03',
    ])
  })

  it('follows the anchor month, not just the interval', async () => {
    settingsResult.value = {
      data: {
        meeting_ordinal: 'first',
        meeting_weekday: 6,
        meeting_interval_months: 2,
        meeting_anchor_month: 1, // February, so the even calendar months
        runway_months: 6,
      },
      error: null,
    }
    await ensureFutureMeetings()

    // October, December, February — the opposite set to the test above.
    expect(insertedDates()).toEqual(['2026-10-03', '2026-12-05', '2027-02-06'])
  })

  it('ignores the anchor when the club meets monthly', async () => {
    settingsResult.value = {
      data: {
        meeting_ordinal: 'first',
        meeting_weekday: 6,
        meeting_interval_months: 1,
        meeting_anchor_month: 7, // August — should make no difference
        runway_months: 3,
      },
      error: null,
    }
    await ensureFutureMeetings()

    expect(insertedDates()).toEqual(['2026-09-05', '2026-10-03', '2026-11-07'])
  })

  // The property that makes changing the schedule safe: a month that already
  // has an upcoming meeting is skipped entirely, so a date moved by hand or by
  // a date poll is never rewritten.
  it('never touches a month that already has an upcoming meeting', async () => {
    meetingsResult.value = {
      // A September meeting moved off the generated date.
      data: [{ date: '2026-09-19' }],
      error: null,
    }
    await ensureFutureMeetings()

    const dates = insertedDates()
    expect(dates).toHaveLength(11)
    expect(dates.some(d => d.startsWith('2026-09'))).toBe(false)
    expect(dates[0]).toBe('2026-10-03')
  })

  it('inserts nothing when every month is already covered', async () => {
    meetingsResult.value = {
      data: Array.from({ length: 12 }, (_, i) => {
        const d = new Date(2026, 8 + i, 1)
        return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01` }
      }),
      error: null,
    }
    const result = await ensureFutureMeetings()

    expect(insertSpy).not.toHaveBeenCalled()
    expect(result.error).toBeNull()
  })

  // Previously returned Promise<void> and discarded this entirely.
  it('returns the error when the insert fails', async () => {
    insertResult.value = { error: { message: 'insert exploded' } }
    const result = await ensureFutureMeetings()
    expect(result.error).toBe('insert exploded')
  })

  it('returns the error when reading existing meetings fails', async () => {
    meetingsResult.value = { data: [], error: { message: 'read exploded' } }
    const result = await ensureFutureMeetings()

    expect(result.error).toBe('read exploded')
    expect(insertSpy).not.toHaveBeenCalled()
  })
})

// ── completeSetup (#216) ──────────────────────────────────────────────────────

describe('completeSetup', () => {
  // Meetings first, then the marker: the organizer lands on a home page that
  // already shows meetings, and a failure leaves setup unfinished to retry.
  it('creates the upcoming meetings, then records setup as finished', async () => {
    const result = await completeSetup()

    expect(insertSpy).toHaveBeenCalledTimes(1)
    expect(insertedDates().length).toBeGreaterThan(0)
    expect(upsertSpy).toHaveBeenCalledTimes(1)
    const [row, options] = upsertSpy.mock.calls[0]
    // Only the marker: the rest of the settings row must be left alone.
    expect(row).toEqual({ id: true, setup_completed_at: expect.any(String) })
    expect(options).toEqual({ onConflict: 'id' })
    expect(result).toEqual({ error: null, completedAt: row.setup_completed_at })
  })

  it('does not mark setup finished when the meetings could not be created', async () => {
    insertResult.value = { error: { message: 'insert failed' } }

    const result = await completeSetup()

    expect(upsertSpy).not.toHaveBeenCalled()
    expect(result).toEqual({ error: 'insert failed', completedAt: null })
  })

  it('reports a failure to record setup as finished', async () => {
    upsertResult.value = { error: { message: 'upsert failed' } }

    const result = await completeSetup()

    expect(result).toEqual({ error: 'upsert failed', completedAt: null })
  })
})
