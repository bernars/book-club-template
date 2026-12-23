import { describe, it, expect, vi, beforeEach } from 'vitest'

const {
  mockJson, mockMaybeSingle, mockMemberUpdate, mockMemberUpdateEq,
  mockMeetingSelectEq, mockMeetingUpdate, mockMeetingUpdateIn,
  mockRsvpDelete, mockRsvpDeleteIn, mockFrom, mockIsAdminRequest, mockDeleteUser,
  mockAdminCount,
} = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn()
  // Resolves the last-admin guard's count query: from('members').select('id',
  // {count}).eq('is_active', true).eq('is_admin', true)
  const mockAdminCount = vi.fn(() => Promise.resolve({ count: 2 }))
  const mockMemberUpdateEq = vi.fn()
  const mockMemberUpdate = vi.fn(() => ({ eq: mockMemberUpdateEq }))
  const mockMeetingSelectEq = vi.fn()
  const mockMeetingUpdateIn = vi.fn()
  const mockMeetingUpdate = vi.fn(() => ({ eq: () => ({ in: mockMeetingUpdateIn }) }))
  const mockRsvpDeleteIn = vi.fn()
  const mockRsvpDelete = vi.fn(() => ({ eq: () => ({ in: mockRsvpDeleteIn }) }))
  const mockFrom = vi.fn((table: string) => {
    if (table === 'members') {
      // Chainable that serves both the member fetch (.eq().maybeSingle()) and
      // the admin-count guard (.eq().eq() then awaited).
      const chain: Record<string, unknown> = {}
      chain.eq = vi.fn(() => chain)
      chain.maybeSingle = mockMaybeSingle
      chain.then = (resolve: (v: unknown) => unknown) => resolve(mockAdminCount())
      return { select: vi.fn(() => chain), update: mockMemberUpdate }
    }
    if (table === 'meetings') {
      return { select: () => ({ eq: mockMeetingSelectEq }), update: mockMeetingUpdate }
    }
    return { delete: mockRsvpDelete }
  })
  return {
    mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
    mockMaybeSingle, mockMemberUpdate, mockMemberUpdateEq,
    mockMeetingSelectEq, mockMeetingUpdate, mockMeetingUpdateIn,
    mockRsvpDelete, mockRsvpDeleteIn, mockFrom, mockAdminCount,
    mockIsAdminRequest: vi.fn(() => true),
    mockDeleteUser: vi.fn(),
  }
})

vi.mock('next/server', () => ({ NextResponse: { json: mockJson } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: mockIsAdminRequest }))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseAdminClient: () => ({ auth: { admin: { deleteUser: mockDeleteUser } } }),
}))

import { PATCH } from './route'

function makeRequest(body: unknown = {}): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}
const params = { params: Promise.resolve({ id: 'member-1' }) }

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdminRequest.mockReturnValue(true)
  mockMaybeSingle.mockResolvedValue({ data: { id: 'member-1', auth_user_id: 'auth-1', is_active: true } })
  mockMemberUpdateEq.mockResolvedValue({ error: null })
  mockMeetingSelectEq.mockResolvedValue({ data: [{ id: 'meeting-upcoming' }] })
  mockMeetingUpdateIn.mockResolvedValue({ error: null })
  mockRsvpDeleteIn.mockResolvedValue({ error: null })
  mockDeleteUser.mockResolvedValue({ error: null })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

describe('PATCH /api/members/[id] — basics', () => {
  it('returns 401 for a non-admin', async () => {
    mockIsAdminRequest.mockReturnValueOnce(false)
    await PATCH(makeRequest({ isActive: false }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 401 })
    expect(mockMemberUpdate).not.toHaveBeenCalled()
  })

  it('returns 404 when the member does not exist', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null })
    await PATCH(makeRequest({ isActive: false }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 404 })
  })

  it('updates name and email, normalising the email', async () => {
    await PATCH(makeRequest({ name: '  Alex  ', email: '  Alex@Example.COM ' }), params)
    expect(mockMemberUpdate).toHaveBeenCalledWith({ name: 'Alex', email: 'alex@example.com' })
  })

  it('returns 400 when there is nothing to update', async () => {
    await PATCH(makeRequest({}), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })
})

// Deactivation means: revoke access, clear the future, preserve the past.
describe('PATCH /api/members/[id] — deactivation', () => {
  it('unassigns them from upcoming meetings they host, and clears those host notes', async () => {
    await PATCH(makeRequest({ isActive: false }), params)
    expect(mockMeetingUpdate).toHaveBeenCalledWith({ host_id: null, host_notes: null })
    expect(mockMeetingUpdateIn).toHaveBeenCalledWith('id', ['meeting-upcoming'])
  })

  it('drops their RSVPs on upcoming meetings', async () => {
    await PATCH(makeRequest({ isActive: false }), params)
    expect(mockRsvpDelete).toHaveBeenCalled()
    expect(mockRsvpDeleteIn).toHaveBeenCalledWith('meeting_id', ['meeting-upcoming'])
  })

  // Filtering is_active makes their session useless in the app; deleting the
  // auth user stops their existing JWT reading data directly through RLS.
  it('deletes their auth user so the live session cannot outlive membership', async () => {
    await PATCH(makeRequest({ isActive: false }), params)
    expect(mockDeleteUser).toHaveBeenCalledWith('auth-1')
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ deactivated: true }))
  })

  it('does none of that when merely reactivating', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: 'auth-1', is_active: false } })
    await PATCH(makeRequest({ isActive: true }), params)
    expect(mockMemberUpdate).toHaveBeenCalledWith({ is_active: true, pending_approval: false })
    expect(mockMeetingUpdate).not.toHaveBeenCalled()
    expect(mockDeleteUser).not.toHaveBeenCalled()
  })

  it('does none of that when they were already inactive', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: 'auth-1', is_active: false } })
    await PATCH(makeRequest({ isActive: false }), params)
    expect(mockDeleteUser).not.toHaveBeenCalled()
  })

  // The read's error used to be ignored outright: no log, so a deactivated
  // member could stay a meeting's host with no trace of why. It's logged like
  // the other follow-up steps; revoking access still goes ahead.
  it('logs a failed upcoming-meetings read and still revokes access', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockMeetingSelectEq.mockResolvedValueOnce({ data: null, error: { message: 'database unreachable' } })
    await PATCH(makeRequest({ isActive: false }), params)
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('upcoming meetings'), 'member-1', ':', expect.anything())
    expect(mockMeetingUpdate).not.toHaveBeenCalled()
    expect(mockDeleteUser).toHaveBeenCalledWith('auth-1')
    logged.mockRestore()
  })

  // The panel shows a notice with a "Finish removing" button when the clean-up
  // of upcoming meetings didn't complete (#245). The sign-in step stays
  // log-only: a removed member is already treated as signed out.
  it.each([
    ['everything succeeds', () => {}, false],
    ['unassigning hosting fails', () => mockMeetingUpdateIn.mockResolvedValueOnce({ error: { message: 'down' } }), true],
    ['clearing RSVPs fails', () => mockRsvpDeleteIn.mockResolvedValueOnce({ error: { message: 'down' } }), true],
    ['reading upcoming meetings fails', () => mockMeetingSelectEq.mockResolvedValueOnce({ data: null, error: { message: 'down' } }), true],
    ['ending their sign-in fails', () => mockDeleteUser.mockResolvedValueOnce({ error: { message: 'down' } }), false],
  ])('reports unfinished clean-up when %s', async (_label, arrange, unfinished) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    arrange()
    await PATCH(makeRequest({ isActive: false }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ deactivated: true, unfinished }))
    logged.mockRestore()
  })

  it('still succeeds when they never signed in', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: null, is_active: true } })
    await PATCH(makeRequest({ isActive: false }), params)
    expect(mockDeleteUser).not.toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ deactivated: true }))
  })
})

// A failed admin count used to read as zero, so any admin removal or demotion
// during an outage said "at least one club admin is required" (#245).
describe('PATCH /api/members/[id] — admin count read fails', () => {
  it('answers the admin outage message instead of the last-admin guard', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: 'auth-1', is_active: true, is_admin: true } })
    mockAdminCount.mockReturnValueOnce(Promise.resolve({ count: null, error: { message: 'down' } }) as never)
    await PATCH(makeRequest({ isAdmin: false }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ code: 'database_unavailable' }), { status: 503 })
    expect(mockMemberUpdate).not.toHaveBeenCalled()
    logged.mockRestore()
  })
})

// is_admin grants/revokes elevated access. The club must keep >= 1 active admin.
describe('PATCH /api/members/[id] — admin toggle', () => {
  it('grants admin access', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: 'auth-1', is_active: true, is_admin: false } })
    await PATCH(makeRequest({ isAdmin: true }), params)
    expect(mockMemberUpdate).toHaveBeenCalledWith({ is_admin: true })
  })

  it('rejects a non-boolean isAdmin with 400', async () => {
    await PATCH(makeRequest({ isAdmin: 'yes' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
    expect(mockMemberUpdate).not.toHaveBeenCalled()
  })

  it('revokes admin when another admin remains', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: 'auth-1', is_active: true, is_admin: true } })
    mockAdminCount.mockReturnValueOnce(Promise.resolve({ count: 2 }))
    await PATCH(makeRequest({ isAdmin: false }), params)
    expect(mockMemberUpdate).toHaveBeenCalledWith({ is_admin: false })
  })

  it('refuses to demote the last admin (409 last_admin), leaving the row unchanged', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: 'auth-1', is_active: true, is_admin: true } })
    mockAdminCount.mockReturnValueOnce(Promise.resolve({ count: 1 }))
    await PATCH(makeRequest({ isAdmin: false }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: 'last_admin' }), { status: 409 })
    expect(mockMemberUpdate).not.toHaveBeenCalled()
  })

  it('refuses to deactivate the last admin (same lockout guard)', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: 'auth-1', is_active: true, is_admin: true } })
    mockAdminCount.mockReturnValueOnce(Promise.resolve({ count: 1 }))
    await PATCH(makeRequest({ isActive: false }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: 'last_admin' }), { status: 409 })
    expect(mockMemberUpdate).not.toHaveBeenCalled()
    expect(mockDeleteUser).not.toHaveBeenCalled()
  })
})

// "Finish removing" reruns the clean-up for someone already removed (#245).
describe('PATCH /api/members/[id] — finishing a removal', () => {
  it('clears hosting and RSVPs for an already-removed member, without touching their row', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: null, is_active: false } })
    await PATCH(makeRequest({ finishRemoval: true }), params)
    expect(mockMemberUpdate).not.toHaveBeenCalled()
    expect(mockMeetingUpdate).toHaveBeenCalledWith({ host_id: null, host_notes: null })
    expect(mockRsvpDeleteIn).toHaveBeenCalledWith('meeting_id', ['meeting-upcoming'])
    expect(mockJson).toHaveBeenCalledWith({ ok: true, unfinished: false })
  })

  it('reports it unfinished again if the clean-up fails again', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'member-1', auth_user_id: null, is_active: false } })
    mockMeetingUpdateIn.mockResolvedValueOnce({ error: { message: 'down' } })
    await PATCH(makeRequest({ finishRemoval: true }), params)
    expect(mockJson).toHaveBeenCalledWith({ ok: true, unfinished: true })
    logged.mockRestore()
  })

  it('refuses for a member who is still active', async () => {
    await PATCH(makeRequest({ finishRemoval: true }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 409 })
    expect(mockMeetingUpdate).not.toHaveBeenCalled()
    expect(mockMemberUpdate).not.toHaveBeenCalled()
  })
})
