import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockJson, mockMaybeSingle, mockUpdateSingle, mockUpdate, mockFrom, mockIsAdmin, mockSendCancelled } =
  vi.hoisted(() => {
    const mockMaybeSingle = vi.fn()
    const mockUpdateSingle = vi.fn()
    const mockUpdate = vi.fn(() => ({ eq: () => ({ select: () => ({ single: mockUpdateSingle }) }) }))
    const mockFrom = vi.fn(() => ({
      select: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }),
      update: mockUpdate,
    }))
    return {
      mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
      mockMaybeSingle,
      mockUpdateSingle,
      mockUpdate,
      mockFrom,
      mockIsAdmin: vi.fn(async () => true),
      mockSendCancelled: vi.fn(async (): Promise<{ ok: boolean; error?: string }> => ({ ok: true })),
    }
  })

vi.mock('next/server', () => ({ NextResponse: { json: mockJson } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: mockIsAdmin }))
vi.mock('@/lib/data-server', () => ({ getClubToday: async () => new Date().toISOString().slice(0, 10), sendMeetingCancelledEmail: mockSendCancelled }))

import { POST } from './route'

const params = { params: Promise.resolve({ id: 'm1' }) }
const req = () => ({}) as Request

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdmin.mockResolvedValue(true)
  mockMaybeSingle.mockResolvedValue({ data: { id: 'm1', status: 'upcoming' }, error: null })
  mockUpdateSingle.mockResolvedValue({ data: { id: 'm1', status: 'cancelled' }, error: null })
  mockSendCancelled.mockResolvedValue({ ok: true })
})

describe('POST /api/meetings/[id]/cancel', () => {
  it('rejects a non-admin without cancelling', async () => {
    mockIsAdmin.mockResolvedValue(false)
    const res = await POST(req(), params) as unknown as { init?: ResponseInit }
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(res.init).toEqual({ status: 401 })
  })

  it('cancels an upcoming meeting and emails the club', async () => {
    const res = await POST(req(), params) as unknown as { body?: { meeting: unknown; emailSent: boolean } }
    expect(mockUpdate).toHaveBeenCalledWith({ status: 'cancelled' })
    expect(mockSendCancelled).toHaveBeenCalledWith('m1')
    expect(res.body?.emailSent).toBe(true)
  })

  // The cancellation stands even when the notification fails; it's reported, not hidden.
  it('still reports the cancellation when the email fails', async () => {
    mockSendCancelled.mockResolvedValue({ ok: false, error: 'smtp down' })
    const res = await POST(req(), params) as unknown as { body?: { emailSent: boolean } }
    expect(res.body?.emailSent).toBe(false)
  })

  // A meeting that has already happened can be cancelled as a record correction
  // (an unrecorded last-minute cancellation), but the club is NOT emailed — they
  // already know, and mail about a past date only confuses (#181).
  it('cancels a past meeting without emailing the club', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'm1', status: 'upcoming', date: '2020-01-01', book_id: 'b1' }, error: null })
    const res = await POST(req(), params) as unknown as { body?: { emailSent: unknown } }
    expect(mockUpdate).toHaveBeenCalledWith({ status: 'cancelled' })
    expect(mockSendCancelled).not.toHaveBeenCalled()
    expect(res.body?.emailSent).toBeNull()
  })

  it('refuses to cancel an already-cancelled meeting', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'm1', status: 'cancelled' }, error: null })
    const res = await POST(req(), params) as unknown as { init?: ResponseInit }
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(res.init).toEqual({ status: 409 })
    expect((res as unknown as { body: { code: string } }).body.code).toBe('meeting_already_cancelled')
  })

  it('404s when the meeting is missing', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })
    const res = await POST(req(), params) as unknown as { init?: ResponseInit }
    expect(res.init).toEqual({ status: 404 })
  })

  it('reports a 500 and does not email when the update fails', async () => {
    mockUpdateSingle.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const res = await POST(req(), params) as unknown as { init?: ResponseInit }
    expect(mockSendCancelled).not.toHaveBeenCalled()
    expect(res.init).toEqual({ status: 500 })
  })
})
