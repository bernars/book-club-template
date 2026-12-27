import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The past/upcoming switch has to happen at midnight where the club is, not at
// midnight UTC, which is 4 or 5 PM Pacific on the day of the meeting (#312).

const { settings, filters, mockFrom } = vi.hoisted(() => {
  const settings = { value: { data: null as unknown, error: null as unknown } }
  /** Every date filter used on the meetings table, as [method, date]. */
  const filters: [string, unknown][] = []
  const mockFrom = vi.fn((table: string) => {
    if (table === 'club_settings') return { select: () => ({ maybeSingle: async () => settings.value }) }
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq', 'not', 'order', 'limit', 'gte', 'lt']) {
      chain[m] = (column: string, value: unknown) => {
        if (column === 'date' && (m === 'gte' || m === 'lt')) filters.push([m, value])
        return chain
      }
    }
    chain.maybeSingle = async () => ({ data: null, error: null })
    chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve)
    return chain
  })
  return { settings, filters, mockFrom }
})

vi.mock('./supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
vi.mock('resend', () => ({ Resend: class {} }))

import {
  getCancelledUpcomingMeetingsServer,
  getClubSettings,
  getFutureMeetingsServer,
  getLastHostServer,
  getMemberProfileServer,
  getPastMeetingsServer,
  resolveFinishedDate,
} from './data-server'

beforeEach(() => {
  filters.length = 0
  settings.value = { data: { time_zone: 'America/Los_Angeles' }, error: null }
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-24T04:27:00.000Z')) // Dec 23, 8:27 PM Pacific
})
afterEach(() => vi.useRealTimers())

describe('the date the meeting queries compare against', () => {
  it.each([
    ['getFutureMeetingsServer', () => getFutureMeetingsServer(), 'gte'],
    ['getCancelledUpcomingMeetingsServer', () => getCancelledUpcomingMeetingsServer(), 'gte'],
    ['getPastMeetingsServer', () => getPastMeetingsServer(), 'lt'],
    ['getLastHostServer', () => getLastHostServer(), 'lt'],
    ['getMemberProfileServer', () => getMemberProfileServer('member-1'), 'lt'],
    ['resolveFinishedDate', () => resolveFinishedDate('book-1'), 'lt'],
  ])('%s uses the date where the club is', async (_name, run, method) => {
    await run()
    expect(filters).toEqual([[method, '2026-12-23']])
  })

  it('follows the time zone the club chose', async () => {
    settings.value = { data: { time_zone: 'Asia/Tokyo' }, error: null }
    await getFutureMeetingsServer()
    expect(filters).toEqual([['gte', '2026-12-24']])
  })
})

// Without the retry, new code on a database that hasn't had migration_032 would
// read as a club with no settings, and setup would open again.
describe('getClubSettings before the time zone update has run', () => {
  it('still reads the other settings', async () => {
    const saved = { club_name: 'Brookside Books', setup_completed_at: '2026-01-01T00:00:00Z' }
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const selected: string[] = []
    mockFrom.mockImplementationOnce(() => ({
      select: (columns: string) => {
        selected.push(columns)
        return { maybeSingle: async () => ({ data: null, error: { code: '42703' } }) }
      },
    }) as never)
    settings.value = { data: saved, error: null }
    expect(await getClubSettings()).toEqual({ ...saved, time_zone: null })
    expect(selected[0]).toContain('time_zone')
    error.mockRestore()
  })
})
