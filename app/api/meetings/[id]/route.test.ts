import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DATABASE_UNAVAILABLE } from '@/lib/shared-messages'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockJson, mockMaybeSingle, mockUpdateEq, mockUpdate, mockDelete, mockDeleteEq, mockFrom, mockIsAdminRequest, mockGetRequestMember, mockRsvpUpdate, mockRsvpEq2 } =
  vi.hoisted(() => {
    const mockMaybeSingle = vi.fn()
    const mockUpdateEq = vi.fn()
    const mockUpdate = vi.fn(() => ({ eq: mockUpdateEq }))
    const mockDeleteEq = vi.fn()
    const mockDelete = vi.fn(() => ({ eq: mockDeleteEq }))
    const mockRsvpEq2 = vi.fn()
    const mockRsvpUpdate = vi.fn(() => ({ eq: () => ({ eq: mockRsvpEq2 }) }))
    const mockFrom = vi.fn((table: string) => {
      if (table === 'meeting_rsvps') return { update: mockRsvpUpdate }
      return {
        select: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }),
        update: mockUpdate,
        delete: mockDelete,
      }
    })
    return {
      mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
      mockMaybeSingle,
      mockUpdateEq,
      mockUpdate,
      mockDelete,
      mockDeleteEq,
      mockFrom,
      mockIsAdminRequest: vi.fn(() => false),
      mockGetRequestMember: vi.fn(),
      mockRsvpUpdate,
      mockRsvpEq2,
    }
  })

vi.mock('next/server', () => ({ NextResponse: { json: mockJson } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: mockIsAdminRequest }))
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))

const mockSendDateChangedEmail = vi.hoisted(() => vi.fn())
vi.mock('@/lib/data-server', () => ({
  getClubToday: async () => new Date().toISOString().slice(0, 10),
  sendMeetingDateChangedEmail: mockSendDateChangedEmail,
}))

import { PATCH, DELETE } from './route'

function makeRequest(body: unknown = {}): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'meeting-1' }) }
const asMember = (id: string) => ({ id, name: 'Someone', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdminRequest.mockReturnValue(false)
  mockGetRequestMember.mockResolvedValue(asMember('host-1'))
  mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', date: '2026-08-01', host_id: 'host-1' }, error: null })
  mockUpdateEq.mockResolvedValue({ error: null })
  mockSendDateChangedEmail.mockResolvedValue({ ok: true })
  mockRsvpEq2.mockResolvedValue({ error: null })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

describe('PATCH /api/meetings/[id] — authorization', () => {
  it('returns 404 when the meeting is not found', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 404 })
  })

  // A failed lookup is an outage, not a missing meeting (#222).
  it('returns 503, not 404, when the meeting lookup errors', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'unreachable' } })
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockJson).toHaveBeenCalledWith({ error: DATABASE_UNAVAILABLE.member, code: 'database_unavailable' }, { status: 503 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('returns 403 when not signed in and not admin', async () => {
    mockGetRequestMember.mockResolvedValueOnce(null)
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('returns 403 when the signed-in member is not the host', async () => {
    mockGetRequestMember.mockResolvedValueOnce(asMember('someone-else'))
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('allows the meeting host', async () => {
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ ok: true }))
  })

  it('allows the admin even with no member session', async () => {
    mockIsAdminRequest.mockReturnValue(true)
    mockGetRequestMember.mockResolvedValueOnce(null)
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ ok: true }))
  })
})

describe('PATCH /api/meetings/[id] — date', () => {
  it('stamps date_changed_at when the date actually changes', async () => {
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-08-02', date_changed_at: expect.any(String) })
    )
  })

  // The RSVP re-confirm prompt keys off date_changed_at, so re-saving the same
  // date must not make everyone's existing answers look stale.
  it('does not stamp date_changed_at when the date is unchanged', async () => {
    await PATCH(makeRequest({ date: '2026-08-01' }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ date: '2026-08-01' })
  })

  it('returns 400 when date is not a non-empty string', async () => {
    await PATCH(makeRequest({ date: 12345 }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })
})

describe('PATCH /api/meetings/[id] — start time', () => {
  it('sets the start time without touching the date', async () => {
    await PATCH(makeRequest({ startTime: '19:00' }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ start_time: '19:00' })
  })

  // A time move deliberately doesn't mark RSVPs stale
  it('does not stamp date_changed_at for a time-only change', async () => {
    await PATCH(makeRequest({ startTime: '19:00' }), params)
    expect(mockUpdate).toHaveBeenCalledWith(expect.not.objectContaining({ date_changed_at: expect.anything() }))
  })

  it('clears the time when given null or an empty string', async () => {
    await PATCH(makeRequest({ startTime: null }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ start_time: null })
    await PATCH(makeRequest({ startTime: '' }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ start_time: null })
  })

  it('returns 400 when startTime is not a string or null', async () => {
    await PATCH(makeRequest({ startTime: 7 }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })
})

describe('PATCH /api/meetings/[id] — misc', () => {
  it('returns 400 when there is nothing to update', async () => {
    await PATCH(makeRequest({}), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('returns 500 when the update fails', async () => {
    mockUpdateEq.mockResolvedValueOnce({ error: { message: 'db error' } })
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 500 })
  })

  it('targets the meetings table', async () => {
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockFrom).toHaveBeenCalledWith('meetings')
  })
})

describe('PATCH /api/meetings/[id] — date-change email', () => {
  it('emails the club when the date changes, with the previous date', async () => {
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockSendDateChangedEmail).toHaveBeenCalledWith('meeting-1', '2026-08-01')
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ ok: true, emailSent: true }))
  })

  // A time move deliberately doesn't notify anyone
  it('does not email for a time-only change', async () => {
    await PATCH(makeRequest({ startTime: '19:00' }), params)
    expect(mockSendDateChangedEmail).not.toHaveBeenCalled()
  })

  it('does not email when the date is re-saved unchanged', async () => {
    await PATCH(makeRequest({ date: '2026-08-01' }), params)
    expect(mockSendDateChangedEmail).not.toHaveBeenCalled()
  })

  // The change still stands; the caller surfaces the failure so the host knows
  // to tell people themselves.
  it('still reports success but flags emailSent: false when the send fails', async () => {
    mockSendDateChangedEmail.mockResolvedValueOnce({ ok: false, error: 'Email send failed' })
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ ok: true, emailSent: false }))
  })
})

// Regression: #152 — the person who moves the date was being asked to
// re-confirm an RSVP for the date they had just chosen.
describe('PATCH /api/meetings/[id] — the changer is not made stale', () => {
  it("refreshes the acting member's own RSVP when the date changes", async () => {
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockFrom).toHaveBeenCalledWith('meeting_rsvps')
    expect(mockRsvpUpdate).toHaveBeenCalledWith({ updated_at: expect.any(String) })
  })

  it('does not touch RSVPs for a time-only change', async () => {
    await PATCH(makeRequest({ startTime: '19:00' }), params)
    expect(mockRsvpUpdate).not.toHaveBeenCalled()
  })

  it('does not touch RSVPs when the date is re-saved unchanged', async () => {
    await PATCH(makeRequest({ date: '2026-08-01' }), params)
    expect(mockRsvpUpdate).not.toHaveBeenCalled()
  })

  it('skips the refresh for an admin with no member session', async () => {
    mockIsAdminRequest.mockReturnValue(true)
    mockGetRequestMember.mockResolvedValueOnce(null)
    await PATCH(makeRequest({ date: '2026-08-02' }), params)
    expect(mockRsvpUpdate).not.toHaveBeenCalled()
  })
})

// ── DELETE ────────────────────────────────────────────────────────────────────

describe('DELETE /api/meetings/[id]', () => {
  beforeEach(() => {
    mockDeleteEq.mockResolvedValue({ error: null })
  })

  it('rejects a non-admin without deleting', async () => {
    mockIsAdminRequest.mockReturnValue(false)
    const res = await DELETE(makeRequest(), params) as { init?: ResponseInit }

    expect(mockDelete).not.toHaveBeenCalled()
    expect(res.init).toEqual({ status: 401 })
  })

  it('deletes an upcoming meeting for an admin', async () => {
    mockIsAdminRequest.mockReturnValue(true)
    mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', status: 'upcoming' }, error: null })

    const res = await DELETE(makeRequest(), params) as { body?: unknown }

    expect(mockDelete).toHaveBeenCalledTimes(1)
    expect(mockDeleteEq).toHaveBeenCalledWith('id', 'meeting-1')
    expect(res.body).toEqual({ ok: true })
  })

  // A meeting that has already happened (date passed, has a book) is the club's
  // record — deletion must not cascade its ratings away (#181).
  it('refuses to delete a meeting that has already happened', async () => {
    mockIsAdminRequest.mockReturnValue(true)
    mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', status: 'upcoming', date: '2020-01-01', book_id: 'b1' }, error: null })

    const res = await DELETE(makeRequest(), params) as { init?: ResponseInit }

    expect(mockDelete).not.toHaveBeenCalled()
    expect(res.init).toEqual({ status: 409 })
    expect((res as unknown as { body: { code: string } }).body.code).toBe('meeting_in_past')
  })

  it('404s when the meeting is missing', async () => {
    mockIsAdminRequest.mockReturnValue(true)
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })

    const res = await DELETE(makeRequest(), params) as { init?: ResponseInit }

    expect(mockDelete).not.toHaveBeenCalled()
    expect(res.init).toEqual({ status: 404 })
  })

  it('reports a 500 when the delete fails', async () => {
    mockIsAdminRequest.mockReturnValue(true)
    mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', status: 'upcoming' }, error: null })
    mockDeleteEq.mockResolvedValue({ error: { message: 'boom' } })

    const res = await DELETE(makeRequest(), params) as { init?: ResponseInit }
    expect(res.init).toEqual({ status: 500 })
  })
})
