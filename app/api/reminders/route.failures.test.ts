import { describe, it, expect, vi, beforeEach } from 'vitest'

// When a read fails, Supabase returns { data: null, error }. The reminder cron
// used to read only `data`: a failed member list looked like an empty club, a
// failed "already sent?" check emailed the club again, and a failed RSVP count
// told the club nobody was coming. Each failure must send nothing and make the
// run report a failure (a non-2xx response the Vercel logs show).

const { mockFrom, mockSend, mockLog, results } = vi.hoisted(() => {
  // Each from() call takes the next queued result, in handler order: members,
  // upcoming meetings, then per reminder an email_reminders check (and an RSVP
  // read for the two-day reminder), then recent past meetings, then one
  // email_reminders check per past meeting.
  const results: Array<{ data: unknown; error?: unknown }> = []
  function makeChain() {
    const result = results.shift() ?? { data: [] }
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'gte', 'lt', 'neq', 'not', 'order']) chain[m] = () => chain
    chain.maybeSingle = () => Promise.resolve(result)
    chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve)
    return chain
  }
  return {
    mockFrom: vi.fn((table?: string) =>
      table === 'cron_runs'
        ? { upsert: () => Promise.resolve({ error: null }) }
        : table === 'email_settings' // nothing saved, and takes no queued result
          ? { select: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }
          : makeChain(),
    ),
    mockSend: vi.fn(async () => ({ error: null })),
    mockLog: vi.fn(async () => ({ error: null })),
    results,
  }
})

vi.mock('resend', () => ({ Resend: class { emails = { send: vi.fn() }; batch = { send: vi.fn() } } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
vi.mock('@/lib/cron-auth', () => ({ isCronRequest: () => true }))
// The join-request catch-up (#226) has its own test file; keep it inert here.
vi.mock('@/lib/join-request-notify', () => ({ notifyAdminsOfJoinRequests: async () => ({ sent: false, error: null }) }))
vi.mock('@/lib/data-server', () => ({ getClubToday: async () => new Date().toISOString().slice(0, 10), logReminderSent: mockLog, sendIndividualEmails: mockSend }))

import { GET } from './route'

const FAILED = { data: null, error: { message: 'database unreachable' } }
const members = { data: [{ name: 'Ada', email: 'ada@example.test' }] }
const none = { data: [] }
const notSent = { data: null }

function daysFromNow(days: number) {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + days)
  return d.toISOString().split('T')[0]
}
const upcoming = (days: number) => ({
  data: [{ id: 'u-1', date: daysFromNow(days), start_time: null, book: { title: 'Middlemarch', author: 'George Eliot' }, host: null }],
})
const recentPast = { data: [{ id: 'p-1', book: { title: 'The Overstory', author: 'Richard Powers' } }] }

const req = () => new Request('http://localhost/api/reminders', { headers: { authorization: 'Bearer x' } })

beforeEach(() => {
  results.length = 0
  vi.clearAllMocks()
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'club@example.test'
  process.env.NEXT_PUBLIC_APP_URL = 'https://example.test'
})

describe('GET /api/reminders — read failures', () => {
  it('sends the two-week reminder when everything loads (control)', async () => {
    results.push(members, upcoming(14), notSent, none)
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it('fails the run instead of reporting "sent: 0" when the member list fails', async () => {
    results.push(FAILED)
    const res = await GET(req())
    expect(res.status).toBeGreaterThanOrEqual(500)
    expect(mockSend).not.toHaveBeenCalled()
  })

  it.each([
    ['upcoming meetings', [members, FAILED, none]],
    ['recent past meetings', [members, none, FAILED]],
  ])('fails the run when the %s read fails', async (_label, queue) => {
    results.push(...queue)
    const res = await GET(req())
    expect(res.status).toBeGreaterThanOrEqual(500)
    expect(mockSend).not.toHaveBeenCalled()
  })

  it.each([
    ['two-week reminder', [members, upcoming(14), FAILED, none]],
    ['two-day reminder', [members, upcoming(2), FAILED, none]],
    ['rating prompt', [members, none, recentPast, FAILED]],
  ])("doesn't send the %s again when the already-sent check fails", async (_label, queue) => {
    results.push(...queue)
    const res = await GET(req())
    expect(mockSend).not.toHaveBeenCalled()
    expect(res.status).toBeGreaterThanOrEqual(500)
  })

  it("doesn't tell the club nobody's coming when the RSVP count fails", async () => {
    results.push(members, upcoming(2), notSent, FAILED, none)
    const res = await GET(req())
    expect(mockSend).not.toHaveBeenCalled()
    expect(res.status).toBeGreaterThanOrEqual(500)
  })
})
