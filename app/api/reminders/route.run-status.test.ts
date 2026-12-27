import { describe, it, expect, vi, beforeEach } from 'vitest'

// The reminders job records whether its run had errors, so Setup checks can say
// "ran, but part of the run failed" (#252). Before this, a rating prompt whose
// "sent" log was rejected by the database went out again every morning for a
// week, and the job still recorded a clean run.

const { mockRecord, mockLog, mockSend, db } = vi.hoisted(() => ({
  mockRecord: vi.fn<(job: string, status?: string) => Promise<{ error: null }>>(async () => ({ error: null })),
  mockLog: vi.fn<(meetingId: string, type: string) => Promise<{ error: string | null }>>(async () => ({ error: null })),
  mockSend: vi.fn(async () => ({ error: null as string | null })),
  db: { recentPast: [] as unknown[] },
}))

vi.mock('resend', () => ({ Resend: class { emails = { send: vi.fn() }; batch = { send: vi.fn() } } }))
vi.mock('@/lib/cron-auth', () => ({ isCronRequest: () => true }))
vi.mock('@/lib/setup-checks', () => ({ recordCronRun: mockRecord }))
vi.mock('@/lib/join-request-notify', () => ({ notifyAdminsOfJoinRequests: async () => ({ sent: false, error: null }) }))
vi.mock('@/lib/data-server', () => ({ getClubToday: async () => new Date().toISOString().slice(0, 10), logReminderSent: mockLog, sendIndividualEmails: mockSend }))
vi.mock('@/lib/supabase-admin', () => {
  function chain(result: unknown) {
    const c: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'gte', 'lt', 'neq', 'not', 'order']) c[m] = () => c
    c.maybeSingle = () => Promise.resolve({ data: null, error: null }) // never prompted before
    c.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve)
    return c
  }
  let meetingsCalls = 0
  return {
    supabaseAdmin: {
      from: (table: string) => {
        if (table === 'members') return chain({ data: [{ name: 'Ada', email: 'ada@example.test' }], error: null })
        if (table === 'meetings') {
          // First read: upcoming meetings (none). Second: recent past meetings.
          meetingsCalls += 1
          return chain(meetingsCalls % 2 === 1 ? { data: [], error: null } : { data: db.recentPast, error: null })
        }
        return chain({ data: [], error: null })
      },
    },
  }
})

import { GET } from './route'

const req = () => new Request('http://localhost/api/reminders', { headers: { authorization: 'Bearer x' } })
const lastStatus = () => mockRecord.mock.calls.at(-1)

beforeEach(() => {
  vi.clearAllMocks()
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'club@example.test'
  db.recentPast = [{ id: 'm-1', book: { title: 'The Overstory', author: 'Richard Powers' } }]
  mockLog.mockResolvedValue({ error: null })
  mockSend.mockResolvedValue({ error: null })
})

describe('GET /api/reminders — run status', () => {
  it('records a clean run as ok', async () => {
    await GET(req())
    expect(lastStatus()).toEqual(['reminders', 'ok'])
  })

  it("records an error when a sent email can't be logged, so it would send again", async () => {
    mockLog.mockResolvedValue({ error: 'violates check constraint "email_reminders_reminder_type_check"' })
    const res = await GET(req())
    expect(lastStatus()).toEqual(['reminders', 'error'])
    expect(res.status).toBe(500)
  })

  it("records an error and sends nothing when email isn't set up", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    delete process.env.RESEND_API_KEY
    const res = await GET(req())
    expect(lastStatus()).toEqual(['reminders', 'error'])
    expect(await res.json()).toEqual({ sent: 0, failures: ['email not set up'] })
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('records an error when an email fails to send', async () => {
    mockSend.mockResolvedValue({ error: 'Email send failed' })
    const res = await GET(req())
    expect(lastStatus()).toEqual(['reminders', 'error'])
    expect(res.status).toBe(500)
  })
})
