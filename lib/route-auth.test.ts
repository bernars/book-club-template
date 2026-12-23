import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockIsAdminGranted, mockGetRequestMember } = vi.hoisted(() => ({
  mockIsAdminGranted: vi.fn(),
  mockGetRequestMember: vi.fn(),
}))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: mockIsAdminGranted }))
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))

import { requireAdmin, requireMember, databaseUnavailable } from './route-auth'
import { MemberLookupError } from './member-lookup-error'
import { DATABASE_UNAVAILABLE, SIGNED_OUT } from './shared-messages'

beforeEach(() => {
  mockIsAdminGranted.mockReset()
  mockGetRequestMember.mockReset()
})

describe('requireAdmin', () => {
  it('lets an admin through', async () => {
    mockIsAdminGranted.mockResolvedValue(true)
    expect(await requireAdmin()).toBeNull()
  })

  // The admin panel shows a response's `error` as-is, so it's written for people (#245).
  it('answers 401 with the admin signed-out message when the caller is not an admin', async () => {
    mockIsAdminGranted.mockResolvedValue(false)
    const res = await requireAdmin()
    expect(res?.status).toBe(401)
    expect(await res?.json()).toEqual({ error: SIGNED_OUT.admin, code: 'signed_out' })
  })

  // An outage must not read as "not signed in" (#222).
  it('answers 503 when the member lookup fails', async () => {
    mockIsAdminGranted.mockRejectedValue(new MemberLookupError('down'))
    const res = await requireAdmin()
    expect(res?.status).toBe(503)
    expect(await res?.json()).toEqual({ error: DATABASE_UNAVAILABLE.admin, code: 'database_unavailable' })
  })

  it('rethrows anything that is not a lookup failure', async () => {
    mockIsAdminGranted.mockRejectedValue(new TypeError('bug'))
    await expect(requireAdmin()).rejects.toBeInstanceOf(TypeError)
  })
})

describe('requireMember', () => {
  const member = { id: 'm1', name: 'Alex', email: 'a@test.com', is_active: true, is_admin: false, auth_user_id: 'auth-1', created_at: '' }

  it('returns the signed-in member', async () => {
    mockGetRequestMember.mockResolvedValue(member)
    expect(await requireMember()).toEqual({ member })
  })

  it('answers 401 with the member signed-out message when nobody is signed in', async () => {
    mockGetRequestMember.mockResolvedValue(null)
    const result = await requireMember()
    expect('denied' in result && result.denied.status).toBe(401)
    expect('denied' in result && (await result.denied.json())).toEqual({ error: SIGNED_OUT.member, code: 'signed_out' })
  })

  // An outage must not read as "not signed in" (#222).
  it('answers 503 when the member lookup fails', async () => {
    mockGetRequestMember.mockRejectedValue(new MemberLookupError('down'))
    const result = await requireMember()
    expect('denied' in result && result.denied.status).toBe(503)
    expect('denied' in result && (await result.denied.json())).toEqual({ error: DATABASE_UNAVAILABLE.member, code: 'database_unavailable' })
  })

  it('rethrows anything that is not a lookup failure', async () => {
    mockGetRequestMember.mockRejectedValue(new TypeError('bug'))
    await expect(requireMember()).rejects.toBeInstanceOf(TypeError)
  })
})

describe('databaseUnavailable', () => {
  it.each(['member', 'admin'] as const)('is a 503 with the %s message and a stable code', async audience => {
    const res = databaseUnavailable(audience)
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: DATABASE_UNAVAILABLE[audience], code: 'database_unavailable' })
  })
})
