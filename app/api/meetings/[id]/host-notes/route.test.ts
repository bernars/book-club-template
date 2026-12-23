import { describe, it, expect, vi, beforeEach } from 'vitest'

// The caller is the signed-in member, never a memberId in the body (#227), so
// these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockSelect, mockEq, mockMaybeSingle, mockUpdate, mockJson } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn()
  const mockEq = vi.fn()
  const mockUpdate = vi.fn()
  const mockSelect = vi.fn()
  const mockFrom = vi.fn()
  const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))

  mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', host_id: 'member-1' }, error: null })
  mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle })
  mockUpdate.mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockFrom.mockReturnValue({ select: mockSelect, update: mockUpdate })

  return { mockFrom, mockSelect, mockEq, mockMaybeSingle, mockUpdate, mockJson }
})

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

import { PATCH } from './route'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeRequest(body: Record<string, unknown>): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'meeting-1' }) }

beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  vi.clearAllMocks()
  mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', host_id: 'member-1' }, error: null })
  mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle })
  mockUpdate.mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockFrom.mockReturnValue({ select: mockSelect, update: mockUpdate })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

// ── Validation ────────────────────────────────────────────────────────────────

describe('PATCH /api/meetings/[id]/host-notes — validation', () => {
  // The host check must use the session: a body naming the host proves nothing.
  it('returns 403 for a non-host even when the body names the host', async () => {
    mockGetRequestMember.mockResolvedValueOnce(sessionMember('someone-else'))
    await PATCH(makeRequest({ memberId: 'member-1', notes: 'Making tacos!' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('returns 404 when meeting is not found', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    await PATCH(makeRequest({ memberId: 'member-1', notes: 'Making tacos!' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 404 })
  })

  it('returns 403 when caller is not the host', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
    await PATCH(makeRequest({ memberId: 'member-1', notes: 'Making tacos!' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
  })
})

// ── Database errors ───────────────────────────────────────────────────────────

describe('PATCH /api/meetings/[id]/host-notes — database errors', () => {
  it('returns 500 when update fails', async () => {
    mockUpdate.mockReturnValueOnce({ eq: vi.fn().mockResolvedValue({ error: { message: 'db error' } }) })
    await PATCH(makeRequest({ memberId: 'member-1', notes: 'Making tacos!' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 500 })
  })
})

// ── Success ───────────────────────────────────────────────────────────────────

describe('PATCH /api/meetings/[id]/host-notes — success', () => {
  it('trims whitespace and saves the notes', async () => {
    await PATCH(makeRequest({ memberId: 'member-1', notes: '  Making tacos!  ' }), params)
    const updateArg = mockUpdate.mock.calls[0][0] as { host_notes: string | null }
    expect(updateArg.host_notes).toBe('Making tacos!')
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
  })

  it('saves null when notes is empty string', async () => {
    await PATCH(makeRequest({ memberId: 'member-1', notes: '   ' }), params)
    const updateArg = mockUpdate.mock.calls[0][0] as { host_notes: string | null }
    expect(updateArg.host_notes).toBeNull()
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
  })

  it('saves null when notes is missing from body', async () => {
    await PATCH(makeRequest({ memberId: 'member-1' }), params)
    const updateArg = mockUpdate.mock.calls[0][0] as { host_notes: string | null }
    expect(updateArg.host_notes).toBeNull()
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
  })
})
