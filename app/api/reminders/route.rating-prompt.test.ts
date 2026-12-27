import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The rating-prompt path of the daily cron: the morning after a meeting, prompt
// the club to rate its book (#181). Focus here is the send/de-dupe behaviour;
// the email copy is covered in lib/email-templates.test.ts.

const { mockFrom, mockSend, mockLog, results } = vi.hoisted(() => {
  // Each supabaseAdmin.from() call shifts the next queued result off the front.
  // Order of from() calls in the handler: members, upcoming meetings, recent past
  // meetings, then one email_reminders check per past meeting.
  const results: Array<{ data: unknown }> = []

  function makeChain() {
    const result = results.shift() ?? { data: [] }
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'gte', 'lt', 'neq', 'not', 'order']) {
      chain[m] = () => chain
    }
    chain.maybeSingle = () => Promise.resolve(result)
    chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve)
    return chain
  }

  type SendOpts = { from: string; to: string[]; subject: string; html: string }
  return {
    // The heartbeat write (#105) hits from('cron_runs').upsert — handle it
    // without shifting a queued result, so the meetings/email_reminders ordering
    // the tests set up is preserved.
    mockFrom: vi.fn((table?: string) =>
      table === 'cron_runs'
        ? { upsert: () => Promise.resolve({ error: null }) }
        : table === 'email_settings' // nothing saved, and takes no queued result
          ? { select: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }
          : makeChain(),
    ),
    mockSend: vi.fn(async (_resend: unknown, _opts: SendOpts) => ({ error: null })),
    mockLog: vi.fn(async (_meetingId: string, _type: string) => ({ error: null })),
    results,
  }
})

vi.mock('resend', () => ({ Resend: class { emails = { send: vi.fn() }; batch = { send: vi.fn() } } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
vi.mock('@/lib/cron-auth', () => ({ isCronRequest: () => true }))
// The join-request catch-up (#226) has its own test file; keep it inert here.
vi.mock('@/lib/join-request-notify', () => ({ notifyAdminsOfJoinRequests: async () => ({ sent: false, error: null }) }))
vi.mock('@/lib/data-server', () => ({
  getClubToday: async () => new Date().toISOString().slice(0, 10),
  logReminderSent: mockLog,
  sendIndividualEmails: mockSend,
}))

import { GET } from './route'

const members = { data: [{ name: 'Ada', email: 'ada@example.test' }] }
const noUpcoming = { data: [] }
const recentPast = {
  data: [{ id: 'm-1', book: { title: 'The Overstory', author: 'Richard Powers' } }],
}

beforeEach(() => {
  results.length = 0
  vi.clearAllMocks()
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'club@example.test'
  process.env.NEXT_PUBLIC_APP_URL = 'https://example.test'
})

afterEach(() => {
  delete process.env.RESEND_API_KEY
  delete process.env.RESEND_FROM_EMAIL
  delete process.env.NEXT_PUBLIC_APP_URL
})

const req = () => new Request('http://localhost/api/reminders', { headers: { authorization: 'Bearer x' } })

describe('GET /api/reminders — rating prompt', () => {
  it('sends a prompt for a recent past meeting not yet prompted, and logs it', async () => {
    results.push(members, noUpcoming, recentPast, { data: null }) // dedupe check: not sent
    const res = await GET(req())

    expect(mockSend).toHaveBeenCalledTimes(1)
    const arg = mockSend.mock.calls[0][1]
    expect(arg.subject).toContain('The Overstory')
    expect(arg.to).toEqual(['ada@example.test'])
    expect(mockLog).toHaveBeenCalledWith('m-1', 'rating_prompt')
    expect(await res.json()).toEqual({ sent: 1 })
  })

  it('does not re-send when the meeting was already prompted', async () => {
    results.push(members, noUpcoming, recentPast, { data: { id: 'e-1' } }) // dedupe check: already sent
    const res = await GET(req())

    expect(mockSend).not.toHaveBeenCalled()
    expect(mockLog).not.toHaveBeenCalled()
    expect(await res.json()).toEqual({ sent: 0 })
  })
})
