import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockJson, mockMaybeSingle, mockUpdateSingle, mockUpdate, mockFrom, mockIsAdmin } =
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
    }
  })

vi.mock('next/server', () => ({ NextResponse: { json: mockJson } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: mockIsAdmin }))

import { POST } from './route'

const params = { params: Promise.resolve({ id: 'm1' }) }
const req = () => ({}) as Request

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdmin.mockResolvedValue(true)
  mockMaybeSingle.mockResolvedValue({ data: { id: 'm1', status: 'cancelled' }, error: null })
  mockUpdateSingle.mockResolvedValue({ data: { id: 'm1', status: 'upcoming' }, error: null })
})

describe('POST /api/meetings/[id]/reinstate', () => {
  it('rejects a non-admin without reinstating', async () => {
    mockIsAdmin.mockResolvedValue(false)
    const res = await POST(req(), params) as unknown as { init?: ResponseInit }
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(res.init).toEqual({ status: 401 })
  })

  it('flips a cancelled meeting back to upcoming and returns it', async () => {
    const res = await POST(req(), params) as unknown as { body?: { meeting: { status: string } } }
    expect(mockUpdate).toHaveBeenCalledWith({ status: 'upcoming' })
    expect(res.body?.meeting.status).toBe('upcoming')
  })

  it('refuses to reinstate a meeting that is not cancelled', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'm1', status: 'upcoming' }, error: null })
    const res = await POST(req(), params) as unknown as { init?: ResponseInit }
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(res.init).toEqual({ status: 409 })
  })

  it('404s when the meeting is missing', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })
    const res = await POST(req(), params) as unknown as { init?: ResponseInit }
    expect(res.init).toEqual({ status: 404 })
  })

  it('reports a 500 when the update fails', async () => {
    mockUpdateSingle.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const res = await POST(req(), params) as unknown as { init?: ResponseInit }
    expect(res.init).toEqual({ status: 500 })
  })
})
