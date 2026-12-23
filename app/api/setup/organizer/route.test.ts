import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({ waiting: vi.fn(), save: vi.fn() }))
vi.mock('@/lib/organizer', () => ({ getWaitingOrganizer: mocks.waiting, saveOrganizer: mocks.save }))
vi.mock('@/lib/data-server', () => ({ getClubSettings: async () => ({ setup_completed_at: null }) }))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: vi.fn() }))
vi.mock('@/lib/member-auth', () => ({ getRequestMember: vi.fn() }))

import { POST } from './route'

const post = (body: unknown) =>
  POST(new Request('http://localhost/api/setup/organizer', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.waiting.mockResolvedValue('sam@example.com')
  mocks.save.mockResolvedValue({ error: null })
})

// Public, and it creates an admin, so each refusal must also save nothing.
describe('POST /api/setup/organizer', () => {
  it('creates the organizer when the email matches', async () => {
    expect((await post({ email: ' SAM@example.com ', name: '  Sam   T ' })).status).toBe(200)
    expect(mocks.save).toHaveBeenCalledWith('sam@example.com', 'Sam T')
  })

  it.each([
    ['another email', { email: 'pat@example.com', name: 'Pat' }, 403],
    ['no name', { email: 'sam@example.com', name: ' ' }, 400],
    ['no email', { name: 'Sam' }, 400],
  ])('refuses %s', async (_label, body, status) => {
    const res = await post(body)
    expect(res.status).toBe(status)
    expect(JSON.stringify(await res.json())).not.toContain('sam@example.com')
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('refuses even the right email once the club has its organizer', async () => {
    mocks.waiting.mockResolvedValue(null)
    expect((await post({ email: 'sam@example.com', name: 'Sam' })).status).toBe(409)
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('answers 503 when the organizer could not be saved', async () => {
    mocks.save.mockResolvedValue({ error: 'down' })
    expect((await post({ email: 'sam@example.com', name: 'Sam' })).status).toBe(503)
  })
})
