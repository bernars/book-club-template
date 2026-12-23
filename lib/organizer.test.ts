import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockAdmins, mockUpsert } = vi.hoisted(() => ({ mockAdmins: vi.fn(), mockUpsert: vi.fn() }))
vi.mock('./supabase-admin', () => ({
  supabaseAdmin: { from: () => ({ select: () => ({ eq: mockAdmins }), upsert: mockUpsert }) },
}))

import { getWaitingOrganizer, maskEmail, saveOrganizer } from './organizer'

const admins = (rows: { email: string; auth_user_id: string | null }[]) =>
  mockAdmins.mockResolvedValue({ data: rows, error: null })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('ORGANIZER_EMAIL', ' Sam@Example.com ')
  admins([])
})
afterEach(() => vi.unstubAllEnvs())

describe('getWaitingOrganizer', () => {
  it('waits for the organizer while the club has no admin', async () => {
    expect(await getWaitingOrganizer(null)).toBe('sam@example.com')
  })

  // They may have mistyped Step 1 and need another link.
  it('keeps waiting until the organizer has signed in', async () => {
    admins([{ email: 'sam@example.com', auth_user_id: null }])
    expect(await getWaitingOrganizer(null)).toBe('sam@example.com')
  })

  // Anything else here would let a stranger reach setup on a club in use.
  it.each([
    ['the organizer has signed in', () => admins([{ email: 'sam@example.com', auth_user_id: 'u1' }])],
    ['someone else is an admin', () => admins([{ email: 'pat@example.com', auth_user_id: null }])],
    ['ORGANIZER_EMAIL is not set', () => vi.stubEnv('ORGANIZER_EMAIL', '')],
    ['the members cannot be read', () => mockAdmins.mockResolvedValue({ data: null, error: { message: 'down' } })],
  ])('is closed when %s', async (_label, arrange) => {
    arrange()
    expect(await getWaitingOrganizer(null)).toBeNull()
  })

  it('is closed once setup is finished', async () => {
    expect(await getWaitingOrganizer('2026-12-21T00:00:00Z')).toBeNull()
  })
})

describe('maskEmail', () => {
  it('shows only the first letter and the domain', () => {
    expect(maskEmail('sam@example.com')).toBe('s••••••@example.com')
    expect(maskEmail('nonsense')).toBe('••••••')
  })
})

describe('saveOrganizer', () => {
  it('saves an active admin and reports a failure', async () => {
    mockUpsert.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: 'down' } })
    expect(await saveOrganizer('sam@example.com', 'Sam')).toEqual({ error: null })
    expect(mockUpsert).toHaveBeenCalledWith(
      { email: 'sam@example.com', name: 'Sam', is_admin: true, is_active: true, pending_approval: false },
      { onConflict: 'email' },
    )
    expect((await saveOrganizer('sam@example.com', 'Sam')).error).toBeTruthy()
  })
})
