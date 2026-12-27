import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SIGNED_OUT } from '@/lib/shared-messages'

const { mockJson, mockUpsert, upsertResult, mockIsAdmin, mockGetClubSettings } =
  vi.hoisted(() => {
    const upsertResult = { value: { data: null as unknown, error: null as unknown } }
    const mockSingle = vi.fn(async () => upsertResult.value)
    const mockUpsert = vi.fn((_row: Record<string, unknown>, _options?: unknown) => ({
      select: () => ({ single: mockSingle }),
    }))
    return {
      mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
      mockUpsert,
      mockSingle,
      upsertResult,
      mockIsAdmin: vi.fn(() => true),
      mockGetClubSettings: vi.fn(),
    }
  })

vi.mock('next/server', () => ({ NextResponse: { json: mockJson } }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => ({ upsert: mockUpsert }) },
}))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: mockIsAdmin }))
vi.mock('@/lib/data-server', () => ({ getClubSettings: mockGetClubSettings }))

import { GET, PUT } from './route'

const VALID = {
  meeting_ordinal: 'third',
  meeting_weekday: 5,
  meeting_interval_months: 2,
  meeting_anchor_month: 1,
  runway_months: 6,
}

function request(body: unknown) {
  return { json: async () => body } as unknown as Request
}

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdmin.mockReturnValue(true)
  upsertResult.value = { data: VALID, error: null }
  mockGetClubSettings.mockResolvedValue(VALID)
})

// The UI will only ever offer valid choices, so every guarantee here has to
// hold at the API layer — anyone with curl bypasses the form entirely.
describe('admin settings API — auth', () => {
  it('rejects a non-admin GET without reading anything', async () => {
    mockIsAdmin.mockReturnValue(false)
    await GET()

    expect(mockGetClubSettings).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith({ error: SIGNED_OUT.admin, code: 'signed_out' }, { status: 401 })
  })

  it('rejects a non-admin PUT without writing anything', async () => {
    mockIsAdmin.mockReturnValue(false)
    await PUT(request(VALID))

    expect(mockUpsert).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith({ error: SIGNED_OUT.admin, code: 'signed_out' }, { status: 401 })
  })
})

describe('GET /api/admin/settings', () => {
  // Reads through getClubSettings so a fresh install with no row still renders
  // a populated form rather than an empty one.
  it('returns the settings for an admin', async () => {
    await GET()
    expect(mockJson).toHaveBeenCalledWith(VALID)
  })
})

describe('PUT /api/admin/settings', () => {
  it('saves a valid payload and returns the stored row', async () => {
    await PUT(request(VALID))

    expect(mockUpsert).toHaveBeenCalledTimes(1)
    const [row, options] = mockUpsert.mock.calls[0]
    expect(row).toMatchObject({ id: true, ...VALID })
    expect(row.updated_at).toEqual(expect.any(String))
    expect(options).toEqual({ onConflict: 'id' })
    expect(mockJson).toHaveBeenCalledWith(VALID)
  })

  // This route upserts the whole object it validates. If the setup-finished
  // marker were part of it, any settings save (the Settings page sends its whole
  // loaded state, marker included) could wipe it and reopen the wizard (#216).
  it('never writes the setup-finished marker, even when the body includes it', async () => {
    await PUT(request({ ...VALID, setup_completed_at: null }))

    expect(mockUpsert).toHaveBeenCalledTimes(1)
    const [row] = mockUpsert.mock.calls[0]
    expect(row).not.toHaveProperty('setup_completed_at')
  })

  it('returns 500 and does not claim success when the write fails', async () => {
    upsertResult.value = { data: null, error: { message: 'db exploded' } }
    await PUT(request(VALID))

    expect(mockJson).toHaveBeenCalledWith({ error: 'Settings were not saved' }, { status: 500 })
  })

  // Each of these has a matching database check constraint. Validating here
  // turns an opaque Postgres 500 into a 400 that names the field.
  const badPayloads: [string, Record<string, unknown>][] = [
    ['an unknown ordinal', { ...VALID, meeting_ordinal: 'fifth' }],
    ['a non-string ordinal', { ...VALID, meeting_ordinal: 3 }],
    ['a weekday above 6', { ...VALID, meeting_weekday: 7 }],
    ['a negative weekday', { ...VALID, meeting_weekday: -1 }],
    ['a fractional weekday', { ...VALID, meeting_weekday: 2.5 }],
    ['an interval that does not divide 12', { ...VALID, meeting_interval_months: 5 }],
    ['a zero interval', { ...VALID, meeting_interval_months: 0 }],
    ['an anchor month above 11', { ...VALID, meeting_anchor_month: 12 }],
    ['a runway of 0 months', { ...VALID, runway_months: 0 }],
    ['a runway beyond 24 months', { ...VALID, runway_months: 25 }],
    ['a missing field', { meeting_ordinal: 'first' }],
  ]

  it.each(badPayloads)('rejects %s with a 400 and no write', async (_label, payload) => {
    await PUT(request(payload))

    expect(mockUpsert).not.toHaveBeenCalled()
    const [body, init] = mockJson.mock.calls[0] as unknown as [{ error: string }, ResponseInit]
    expect(init).toEqual({ status: 400 })
    expect(body.error).toBeTruthy()
  })

  it('rejects a non-object body', async () => {
    await PUT(request(null))

    expect(mockUpsert).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith({ error: 'Invalid request body' }, { status: 400 })
  })

  // An interval of 5 would make "starting in January" untrue after one cycle,
  // which is why the allowed set is divisors of 12 rather than a range.
  it('accepts every allowed interval and rejects the ones in between', async () => {
    for (const interval of [1, 2, 3, 4, 6, 12]) {
      vi.clearAllMocks()
      await PUT(request({ ...VALID, meeting_interval_months: interval }))
      expect(mockUpsert).toHaveBeenCalledTimes(1)
    }
    for (const interval of [5, 7, 8, 9, 10, 11]) {
      vi.clearAllMocks()
      await PUT(request({ ...VALID, meeting_interval_months: interval }))
      expect(mockUpsert).not.toHaveBeenCalled()
    }
  })
})

// Club name and library config moved from env vars into this row (#173), so the
// same "curl bypasses the form" reasoning means these rules live at the API layer.
describe('PUT /api/admin/settings — club name and library', () => {
  it('trims and stores the club name and library values', async () => {
    await PUT(
      request({
        ...VALID,
        club_name: '  Brookside Books  ',
        library_name: '  Seattle Public Library ',
        library_search_url: 'https://cat.test/search?q={query}',
        library_author_search_url: 'https://cat.test/author?q={query}',
      })
    )
    const [row] = mockUpsert.mock.calls[0]
    expect(row).toMatchObject({
      club_name: 'Brookside Books',
      library_name: 'Seattle Public Library',
      library_search_url: 'https://cat.test/search?q={query}',
      library_author_search_url: 'https://cat.test/author?q={query}',
    })
  })

  // Blank or absent stores null, which the helpers read as "not configured" —
  // the same as the previous env-var-absent behaviour.
  it('stores null for blank or absent values', async () => {
    await PUT(request({ ...VALID, club_name: '   ', library_name: '' }))
    const [row] = mockUpsert.mock.calls[0]
    expect(row.club_name).toBeNull()
    expect(row.library_name).toBeNull()
    expect(row.library_search_url).toBeNull()
    expect(row.library_author_search_url).toBeNull()
  })

  // A template that can't build a working link is refused rather than stored.
  const badConfig: [string, Record<string, unknown>][] = [
    ['a library URL without a scheme', { ...VALID, library_search_url: 'cat.test/search?q={query}' }],
    ['a library URL missing {query}', { ...VALID, library_search_url: 'https://cat.test/search' }],
    ['an author URL missing {query}', { ...VALID, library_author_search_url: 'https://cat.test/author' }],
    ['a non-string club name', { ...VALID, club_name: 42 }],
  ]
  it.each(badConfig)('rejects %s with a 400 and no write', async (_label, payload) => {
    await PUT(request(payload))
    expect(mockUpsert).not.toHaveBeenCalled()
    const [body, init] = mockJson.mock.calls[0] as unknown as [{ error: string }, ResponseInit]
    expect(init).toEqual({ status: 400 })
    expect(body.error).toBeTruthy()
  })
})

describe('PUT /api/admin/settings — time zone', () => {
  it('saves a real time zone', async () => {
    await PUT(request({ ...VALID, time_zone: 'Europe/London' }))
    expect(mockUpsert.mock.calls[0][0]).toMatchObject({ time_zone: 'Europe/London' })
  })

  it('refuses one that does not exist', async () => {
    await PUT(request({ ...VALID, time_zone: 'Mars/Olympus' }))
    expect(mockUpsert).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith({ error: expect.stringContaining('time_zone') }, { status: 400 })
  })

  // A page left open since before the setting existed sends no time zone.
  it('leaves the saved one alone when none is sent', async () => {
    await PUT(request(VALID))
    expect(mockUpsert.mock.calls[0][0]).not.toHaveProperty('time_zone')
  })
})
