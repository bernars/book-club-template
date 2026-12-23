import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockInsert, mockUpdate, mockEq, mockEqEq, mockJson, mockMaybeSingle, mockSelect } = vi.hoisted(() => {
  // Two-level eq chain: .eq('meeting_id', id).eq('is_open', true)
  const mockEqEq = vi.fn().mockResolvedValue({ error: null })
  const mockEq = vi.fn().mockReturnValue({ eq: mockEqEq })
  const mockInsert = vi.fn().mockResolvedValue({ error: null })
  const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq })
  const mockMaybeSingle = vi.fn().mockResolvedValue({ data: { host_id: 'host-1' }, error: null })
  const mockSelect = vi.fn().mockReturnValue({ eq: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }), maybeSingle: mockMaybeSingle }) })
  const mockFrom = vi.fn().mockReturnValue({ update: mockUpdate, insert: mockInsert, select: mockSelect })
  const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))
  return { mockFrom, mockInsert, mockUpdate, mockEq, mockEqEq, mockJson, mockMaybeSingle, mockSelect }
})

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

const mockIsAdmin = vi.hoisted(() => vi.fn(() => true))
vi.mock('@/lib/admin-auth', () => ({
  isAdminGranted: mockIsAdmin,
}))

const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({
  getRequestMember: mockGetRequestMember,
}))

import { GET, POST, PATCH } from './route'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeRequest(body?: Record<string, unknown>): Request {
  return { json: vi.fn().mockResolvedValue(body ?? {}) } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'meeting-july' }) }

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdmin.mockReturnValue(true)
  mockEqEq.mockResolvedValue({ error: null })
  mockEq.mockReturnValue({ eq: mockEqEq })
  mockInsert.mockResolvedValue({ error: null })
  mockUpdate.mockReturnValue({ eq: mockEq })
  mockMaybeSingle.mockResolvedValue({ data: { host_id: 'host-1' }, error: null })
  mockSelect.mockReturnValue({ eq: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }), maybeSingle: mockMaybeSingle }) })
  mockFrom.mockReturnValue({ update: mockUpdate, insert: mockInsert, select: mockSelect })
  mockGetRequestMember.mockResolvedValue(null)
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

// ── POST — auth ───────────────────────────────────────────────────────────────

describe('POST /api/meetings/[id]/schedule-poll — auth', () => {
  it('returns 401 and skips the insert when request is not from an admin', async () => {
    mockIsAdmin.mockReturnValueOnce(false)
    await POST(makeRequest({ proposedDates: ['2026-07-11', '2026-07-18'] }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 401 })
    expect(mockInsert).not.toHaveBeenCalled()
  })
})

// ── POST — validation ─────────────────────────────────────────────────────────

describe('POST /api/meetings/[id]/schedule-poll — validation', () => {
  it('returns 400 when fewer than 2 dates are provided', async () => {
    await POST(makeRequest({ proposedDates: ['2026-07-11'] }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
    expect(mockInsert).not.toHaveBeenCalled()
  })

  it('returns 400 when proposedDates is not an array', async () => {
    await POST(makeRequest({ proposedDates: '2026-07-11' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('filters blank entries before checking the count — two real dates among blanks is valid', async () => {
    await POST(makeRequest({ proposedDates: ['2026-07-11', '', '2026-07-18'] }), params)
    expect(mockInsert).toHaveBeenCalled()
  })

  it('returns 400 when all entries are blank', async () => {
    await POST(makeRequest({ proposedDates: ['', ''] }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })
})

// ── POST — database errors ────────────────────────────────────────────────────

describe('POST /api/meetings/[id]/schedule-poll — database errors', () => {
  it('returns 500 when the insert fails', async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: 'db failure' } })
    await POST(makeRequest({ proposedDates: ['2026-07-11', '2026-07-18'] }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 500 })
  })
})

// ── POST — success ────────────────────────────────────────────────────────────

describe('POST /api/meetings/[id]/schedule-poll — success', () => {
  it('returns { ok: true } and inserts into schedule_polls', async () => {
    await POST(makeRequest({ proposedDates: ['2026-07-11', '2026-07-18'] }), params)
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
    expect(mockFrom).toHaveBeenCalledWith('schedule_polls')
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ meeting_id: 'meeting-july', proposed_dates: ['2026-07-11', '2026-07-18'] })
    )
  })

  it('strips blank entries before inserting', async () => {
    await POST(makeRequest({ proposedDates: ['2026-07-11', '', '2026-07-18'] }), params)
    const insertArg = mockInsert.mock.calls[0][0] as { proposed_dates: string[] }
    expect(insertArg.proposed_dates).toEqual(['2026-07-11', '2026-07-18'])
  })

  it('closes any existing open poll before inserting the new one', async () => {
    await POST(makeRequest({ proposedDates: ['2026-07-11', '2026-07-18'] }), params)
    // update({is_open:false}) must be called before insert
    const updateOrder = mockUpdate.mock.invocationCallOrder[0]
    const insertOrder = mockInsert.mock.invocationCallOrder[0]
    expect(updateOrder).toBeLessThan(insertOrder)
    expect(mockUpdate).toHaveBeenCalledWith({ is_open: false })
  })
})

// ── PATCH — auth ──────────────────────────────────────────────────────────────

describe('PATCH /api/meetings/[id]/schedule-poll — auth', () => {
  it('returns 403 and skips the update for a non-admin with no session', async () => {
    mockIsAdmin.mockReturnValueOnce(false)
    await PATCH(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('returns 403 when a signed-in member is not the meeting host', async () => {
    mockIsAdmin.mockReturnValueOnce(false)
    mockGetRequestMember.mockResolvedValueOnce({ id: 'someone-else' })
    await PATCH(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  // The host closes the poll as part of setting the date directly (#148)
  it('allows the meeting host to close the poll', async () => {
    mockIsAdmin.mockReturnValueOnce(false)
    mockGetRequestMember.mockResolvedValueOnce({ id: 'host-1' })
    await PATCH(makeRequest(), params)
    expect(mockUpdate).toHaveBeenCalledWith({ is_open: false })
  })
})

// ── PATCH — database errors ───────────────────────────────────────────────────

describe('PATCH /api/meetings/[id]/schedule-poll — database errors', () => {
  it('returns 500 when Supabase returns an error', async () => {
    mockEqEq.mockResolvedValueOnce({ error: { message: 'db failure' } })
    await PATCH(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 500 })
  })
})

// ── PATCH — success ───────────────────────────────────────────────────────────

describe('PATCH /api/meetings/[id]/schedule-poll — success', () => {
  it('returns { ok: true }, sets is_open to false, and scopes to the meeting and open polls only', async () => {
    await PATCH(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
    expect(mockUpdate).toHaveBeenCalledWith({ is_open: false })
    expect(mockEq).toHaveBeenCalledWith('meeting_id', 'meeting-july')
    expect(mockEqEq).toHaveBeenCalledWith('is_open', true)
  })
})

// ── GET (#139) ────────────────────────────────────────────────────────────────

describe('GET /api/meetings/[id]/schedule-poll', () => {
  it('returns 401 for a non-admin', async () => {
    mockIsAdmin.mockReturnValueOnce(false)
    await GET(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 401 })
  })

  // Read with supabaseAdmin, not the member browser client: admin auth is a
  // cookie, so RLS would answer for whoever is signed in — or nobody, silently
  // reporting "no open poll" and inviting a duplicate.
  it('returns the open poll via the service-role client', async () => {
    const poll = { id: 'poll-1', is_open: true }
    mockMaybeSingle.mockResolvedValueOnce({ data: poll, error: null })
    await GET(makeRequest(), params)
    expect(mockFrom).toHaveBeenCalledWith('schedule_polls')
    expect(mockJson).toHaveBeenCalledWith({ poll })
  })

  it('returns null when there is no open poll', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    await GET(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith({ poll: null })
  })

  it('returns 500 when the query fails', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
    await GET(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 500 })
  })
})
