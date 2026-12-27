import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// When the daily job can't reach the database, it emails RESEND_ADMIN_EMAIL
// (#228). Admins live in the unreachable database, so that setting is the only
// address available, and this job runs once a day, so it alerts at most daily.

const { mockSend, db } = vi.hoisted(() => ({
  mockSend: vi.fn(),
  db: { membersError: null as { message: string } | null },
}))

vi.mock('resend', () => ({ Resend: class { emails = { send: mockSend }; batch = { send: vi.fn() } } }))
vi.mock('@/lib/cron-auth', () => ({ isCronRequest: () => true }))
vi.mock('@/lib/setup-checks', () => ({ recordCronRun: async () => ({ error: null }) }))
vi.mock('@/lib/join-request-notify', () => ({ notifyAdminsOfJoinRequests: async () => ({ sent: false, error: null }) }))
vi.mock('@/lib/data-server', () => ({
  getClubToday: async () => new Date().toISOString().slice(0, 10),
  logReminderSent: async () => ({ error: null }),
  sendIndividualEmails: async () => ({ error: null }),
}))
vi.mock('@/lib/supabase-admin', () => {
  function chain(result: () => unknown) {
    const c: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'gte', 'lt', 'neq', 'not', 'order']) c[m] = () => c
    c.maybeSingle = () => Promise.resolve({ data: null, error: null })
    c.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result()).then(resolve)
    return c
  }
  return {
    supabaseAdmin: {
      from: (table: string) =>
        table === 'members'
          ? chain(() => (db.membersError ? { data: null, error: db.membersError } : { data: [{ name: 'Ada', email: 'ada@example.test' }], error: null }))
          : chain(() => ({ data: [], error: null })),
    },
  }
})

import { GET } from './route'

const req = () => new Request('http://localhost/api/reminders', { headers: { authorization: 'Bearer x' } })

beforeEach(() => {
  vi.clearAllMocks()
  mockSend.mockResolvedValue({ data: { id: 'e-1' }, error: null })
  db.membersError = null
  process.env.RESEND_ADMIN_EMAIL = 'organizer@example.test'
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'club@example.test'
  process.env.NEXT_PUBLIC_APP_URL = 'https://example.com'
})

afterEach(() => {
  delete process.env.RESEND_ADMIN_EMAIL
  delete process.env.RESEND_API_KEY
  delete process.env.RESEND_FROM_EMAIL
  delete process.env.NEXT_PUBLIC_APP_URL
})

describe('GET /api/reminders — database alert', () => {
  it('emails the admin address once when the database is unreachable', async () => {
    db.membersError = { message: 'fetch failed' }
    const res = await GET(req())

    expect(res.status).toBe(500)
    expect(mockSend).toHaveBeenCalledTimes(1)
    const msg = mockSend.mock.calls[0][0]
    expect(msg.to).toBe('organizer@example.test')
    expect(msg.from).toBe('club@example.test')
    expect(msg.subject).toBe("⚠️ Your book club app can't reach its database")
    expect(msg.html).toContain('the database for example.com')
  })

  it('sends no alert when the database answers', async () => {
    await GET(req())
    expect(mockSend).not.toHaveBeenCalled()
  })

  it("doesn't crash, or send, when RESEND_ADMIN_EMAIL isn't set", async () => {
    delete process.env.RESEND_ADMIN_EMAIL
    db.membersError = { message: 'fetch failed' }
    const res = await GET(req())
    expect(res.status).toBe(500)
    expect(mockSend).not.toHaveBeenCalled()
  })

  it.each([
    ['returns an error', () => mockSend.mockResolvedValue({ data: null, error: { message: 'Resend down' } })],
    ['throws', () => mockSend.mockRejectedValue(new Error('boom'))],
  ])('still finishes the run when the alert %s', async (_label, fail) => {
    fail()
    db.membersError = { message: 'fetch failed' }
    const res = await GET(req())
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ sent: 0, failures: ['members'] })
  })
})
