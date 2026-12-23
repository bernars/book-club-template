import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockGetUser, mockMaybeSingle, mockFrom, mockCreateServerClient } = vi.hoisted(() => {
  const mockGetUser = vi.fn()
  const mockMaybeSingle = vi.fn()
  const mockFrom = vi.fn(() => ({
    select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }) }),
  }))
  return {
    mockGetUser,
    mockMaybeSingle,
    mockFrom,
    mockCreateServerClient: vi.fn(async () => ({ auth: { getUser: mockGetUser } })),
  }
})

vi.mock('@/lib/supabase-server', () => ({
  createSupabaseServerClient: mockCreateServerClient,
}))

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

import { getRequestMember } from './member-auth'
import { MemberLookupError } from './member-lookup-error'

const member = { id: 'member-1', name: 'Alex', email: 'a@test.com', is_active: true, auth_user_id: 'auth-1', created_at: '' }

beforeEach(() => {
  vi.clearAllMocks()
  mockGetUser.mockResolvedValue({ data: { user: { id: 'auth-1' } } })
  mockMaybeSingle.mockResolvedValue({ data: member, error: null })
})

describe('getRequestMember', () => {
  it('resolves the member linked to the signed-in auth user', async () => {
    const result = await getRequestMember()
    expect(result).toEqual(member)
    expect(mockFrom).toHaveBeenCalledWith('members')
  })

  it('returns null when there is no session', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    expect(await getRequestMember()).toBeNull()
    // Must not fall back to any other identity source
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('returns null when the auth user has no linked member row', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    expect(await getRequestMember()).toBeNull()
  })

  // Unreachable is not the same answer as "nobody": routes turn null into a 401,
  // which the UI reads as an expired sign-in (#222).
  it('throws MemberLookupError when the member lookup errors', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
    await expect(getRequestMember()).rejects.toBeInstanceOf(MemberLookupError)
  })
})

// How the Supabase auth library reports "can't reach the auth service". A paused
// project answers with Supabase's custom 540 status, which the library doesn't
// count as a network error, so the status matters as much as the error name.
function authError(name: string, status?: number) {
  return Object.assign(new Error(name), { name, status, __isAuthError: true })
}

describe('getRequestMember — auth service unreachable', () => {
  it.each([
    ['a network failure', authError('AuthRetryableFetchError', 0)],
    ['a gateway error', authError('AuthRetryableFetchError', 503)],
    ['a paused project (540)', authError('AuthApiError', 540)],
    ['an unreadable response', authError('AuthUnknownError')],
  ])('throws MemberLookupError for %s', async (_label, error) => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error })
    await expect(getRequestMember()).rejects.toBeInstanceOf(MemberLookupError)
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it.each([
    ['no session', authError('AuthSessionMissingError', 400)],
    ['an invalid or expired token', authError('AuthApiError', 403)],
  ])('still returns null for %s', async (_label, error) => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error })
    expect(await getRequestMember()).toBeNull()
  })
})

// A deactivated member's live session must not keep working — the lookup is
// filtered on is_active, so it resolves to nobody.
describe('getRequestMember — deactivated members', () => {
  it('resolves to null once the member is deactivated', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    expect(await getRequestMember()).toBeNull()
  })
})
