import { describe, it, expect, beforeEach, vi } from 'vitest'

const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))

import { isAdminMember, isAdminGranted } from './admin-auth'
import type { Member } from './types'

function makeMember(is_admin: boolean): Member {
  return {
    id: 'm1', name: 'Wren', email: 's@test.com',
    is_active: true, is_admin, auth_user_id: 'auth-1', created_at: '',
  }
}

beforeEach(() => mockGetRequestMember.mockReset())

describe('isAdminMember', () => {
  it('is true when the request resolves to a member with is_admin', async () => {
    mockGetRequestMember.mockResolvedValue(makeMember(true))
    expect(await isAdminMember()).toBe(true)
  })

  it('is false when the member is not an admin', async () => {
    mockGetRequestMember.mockResolvedValue(makeMember(false))
    expect(await isAdminMember()).toBe(false)
  })

  it('is false when there is no member (signed out or deactivated)', async () => {
    mockGetRequestMember.mockResolvedValue(null)
    expect(await isAdminMember()).toBe(false)
  })
})

describe('isAdminGranted', () => {
  it('grants access to an admin member', async () => {
    mockGetRequestMember.mockResolvedValue(makeMember(true))
    expect(await isAdminGranted()).toBe(true)
  })

  it('denies a non-admin member', async () => {
    mockGetRequestMember.mockResolvedValue(makeMember(false))
    expect(await isAdminGranted()).toBe(false)
  })

  it('denies when there is no session', async () => {
    mockGetRequestMember.mockResolvedValue(null)
    expect(await isAdminGranted()).toBe(false)
  })
})
