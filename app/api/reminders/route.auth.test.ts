import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Only the auth gate is covered here. The reminder-sending path is exercised
// through the email builders in lib/email-templates.test.ts.
vi.mock('resend', () => ({ Resend: class { emails = { send: vi.fn() }; batch = { send: vi.fn() } } }))
// A flexible chainable stub: every query method returns the chain, and awaiting
// the chain (or maybeSingle) resolves to an empty result. The members query then
// comes back empty, so the handler returns early — enough to exercise the gate.
vi.mock('@/lib/supabase-admin', () => {
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'gte', 'lt', 'neq', 'not', 'order']) {
    chain[m] = () => chain
  }
  chain.maybeSingle = () => Promise.resolve({ data: null })
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [] }).then(resolve)
  chain.upsert = () => Promise.resolve({ error: null }) // heartbeat write (#105)
  return { supabaseAdmin: { from: () => chain } }
})
// The join-request catch-up (#226) has its own test file; keep it inert here.
vi.mock('@/lib/join-request-notify', () => ({ notifyAdminsOfJoinRequests: async () => ({ sent: false, error: null }) }))
vi.mock('@/lib/data-server', () => ({
  getClubToday: async () => new Date().toISOString().slice(0, 10),
  logReminderSent: vi.fn(),
  sendIndividualEmails: vi.fn(),
}))

import { GET } from './route'

describe('GET /api/reminders — auth', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 'test-secret'
  })

  afterEach(() => {
    delete process.env.CRON_SECRET
  })

  it('rejects a request with no Authorization header', async () => {
    const res = await GET(new Request('http://localhost/api/reminders'))
    expect(res.status).toBe(401)
  })

  // The secret used to travel in the query string, which is how it ended up
  // committed to vercel.json (#174). This endpoint mails every active member,
  // so a URL secret must no longer authorise it.
  it('rejects a secret passed as a query parameter', async () => {
    const res = await GET(new Request('http://localhost/api/reminders?secret=test-secret'))
    expect(res.status).toBe(401)
  })

  it('accepts the Bearer header Vercel sends', async () => {
    const res = await GET(
      new Request('http://localhost/api/reminders', {
        headers: { authorization: 'Bearer test-secret' },
      })
    )
    expect(res.status).not.toBe(401)
  })
})
