import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DATABASE_UNAVAILABLE } from '@/lib/shared-messages'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockSelect, mockEq, mockMaybeSingle, mockUpdate, mockJson } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn()
  const mockEq = vi.fn()
  const mockUpdate = vi.fn()
  const mockSelect = vi.fn()
  const mockFrom = vi.fn()
  const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))
  return { mockFrom, mockSelect, mockEq, mockMaybeSingle, mockUpdate, mockJson }
})

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

const mockIsAdminRequest = vi.hoisted(() => vi.fn(() => false))
vi.mock('@/lib/admin-auth', () => ({
  isAdminGranted: mockIsAdminRequest,
}))

const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({
  getRequestMember: mockGetRequestMember,
}))

import { POST, DELETE } from './route'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeRequest(body: Record<string, unknown> = {}): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'meeting-1' }) }
const asMember = (id: string) => ({ id, name: 'Someone', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdminRequest.mockReturnValue(false)
  mockGetRequestMember.mockResolvedValue(asMember('member-1'))
  mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', host_id: null }, error: null })
  mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle })
  mockUpdate.mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockFrom.mockReturnValue({ select: mockSelect, update: mockUpdate })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

// ── POST ──────────────────────────────────────────────────────────────────────

describe('POST /api/meetings/[id]/host — member volunteering', () => {
  it('returns 401 when not signed in', async () => {
    mockGetRequestMember.mockResolvedValueOnce(null)
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 401 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('assigns the session member as host', async () => {
    await POST(makeRequest(), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: 'member-1' })
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
  })

  // Regression: a member must not be able to volunteer someone else by passing
  // their id. Identity comes from the session, so the body is ignored.
  it('ignores a memberId in the body and uses the session member', async () => {
    await POST(makeRequest({ memberId: 'someone-else' }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: 'member-1' })
  })

  it('returns 409 when the meeting already has a host', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String), code: 'meeting_has_host' }), { status: 409 })
  })

  it('returns 404 when the meeting is not found', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String), code: 'meeting_not_found' }), { status: 404 })
  })

  it('returns 500 when the update fails', async () => {
    mockUpdate.mockReturnValueOnce({ eq: vi.fn().mockResolvedValue({ error: { message: 'db error' } }) })
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 500 })
  })
})

describe('POST /api/meetings/[id]/host — admin assigning', () => {
  beforeEach(() => mockIsAdminRequest.mockReturnValue(true))

  it('assigns the member named in the body, without consulting the session', async () => {
    await POST(makeRequest({ memberId: 'member-9' }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: 'member-9' })
    expect(mockGetRequestMember).not.toHaveBeenCalled()
  })

  // An admin is also a member. Naming nobody means they're volunteering
  // themselves through "I'll host", not assigning someone (#237).
  it('makes an admin who names no one the host themselves', async () => {
    await POST(makeRequest(), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: 'member-1' })
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
  })

  it('lets an admin take over hosting for themselves', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
    await POST(makeRequest({ takeover: true }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: 'member-1', host_notes: null })
  })

  // Volunteering follows the member rules even for an admin: only naming a
  // member (the admin panel's assignment) replaces a host without "take over".
  it('still 409s for an admin volunteering over an existing host without the takeover flag', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 409 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  // Reassigning is a host change like any other, so the previous host's notes
  // go with them (#149).
  it('may reassign a meeting that already has a host, clearing their notes', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
    await POST(makeRequest({ memberId: 'member-9' }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: 'member-9', host_notes: null })
  })
})

// ── DELETE ────────────────────────────────────────────────────────────────────

describe('DELETE /api/meetings/[id]/host', () => {
  it('returns 404 when the meeting is not found', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    await DELETE(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 404 })
  })

  // A failed lookup is an outage, not a missing meeting (#222).
  it('returns 503, not 404, when the meeting lookup errors', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'unreachable' } })
    await DELETE(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith({ error: DATABASE_UNAVAILABLE.member, code: 'database_unavailable' }, { status: 503 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('returns 403 when not signed in', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
    mockGetRequestMember.mockResolvedValueOnce(null)
    await DELETE(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('returns 403 when the signed-in member is not the host', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
    await DELETE(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
  })

  // Regression: the old route compared meeting.host_id to a body-supplied
  // memberId, so passing the host's id was enough to remove them.
  it('does not authorize on a memberId supplied in the body', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
    await DELETE(makeRequest({ memberId: 'member-2' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('allows the current host to remove themselves', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-1' }, error: null })
    await DELETE(makeRequest(), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: null })
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
  })

  it('allows an admin to remove any host, without consulting the session', async () => {
    mockIsAdminRequest.mockReturnValue(true)
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
    await DELETE(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
    expect(mockGetRequestMember).not.toHaveBeenCalled()
  })

  it('returns 500 when the update fails', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'meeting-1', host_id: 'member-1' }, error: null })
    mockUpdate.mockReturnValueOnce({ eq: vi.fn().mockResolvedValue({ error: { message: 'db error' } }) })
    await DELETE(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 500 })
  })
})

// ── Takeover (#149) ───────────────────────────────────────────────────────────

describe('POST /api/meetings/[id]/host — taking over from an existing host', () => {
  beforeEach(() => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', host_id: 'member-2' }, error: null })
  })

  it('still 409s without the takeover flag, so simultaneous volunteers cannot clobber each other', async () => {
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 409 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('replaces the host and clears their notes when taking over', async () => {
    await POST(makeRequest({ takeover: true }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: 'member-1', host_notes: null })
    expect(mockJson).toHaveBeenCalledWith({ ok: true })
  })

  // A member may only ever claim hosting for themselves
  it('ignores a memberId in the body when taking over', async () => {
    await POST(makeRequest({ takeover: true, memberId: 'someone-else' }), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: 'member-1', host_notes: null })
  })

  it('requires a session to take over', async () => {
    mockGetRequestMember.mockResolvedValueOnce(null)
    await POST(makeRequest({ takeover: true }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 401 })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('does not clear notes when the slot was empty', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', host_id: null }, error: null })
    await POST(makeRequest(), params)
    expect(mockUpdate).toHaveBeenCalledWith({ host_id: 'member-1' })
  })
})
