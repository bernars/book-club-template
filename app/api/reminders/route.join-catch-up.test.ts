import { describe, it, expect, vi, beforeEach } from 'vitest'

// The daily cron's join-request catch-up (#226): it emails admins about requests
// that arrived inside the 6-hour cap with nothing after them. Whether it sends is
// covered in lib/join-request-notify.test.ts; this checks the cron runs it and
// reports the outcome.

const { mockNotify } = vi.hoisted(() => ({
  mockNotify: vi.fn(async (_trigger: string) => ({ sent: false, error: null as string | null })),
}))

vi.mock('resend', () => ({ Resend: class { emails = { send: vi.fn() }; batch = { send: vi.fn() } } }))
vi.mock('@/lib/cron-auth', () => ({ isCronRequest: () => true }))
vi.mock('@/lib/join-request-notify', () => ({ notifyAdminsOfJoinRequests: mockNotify }))
vi.mock('@/lib/data-server', () => ({
  getClubToday: async () => new Date().toISOString().slice(0, 10),
  logReminderSent: vi.fn(async () => ({ error: null })),
  sendIndividualEmails: vi.fn(async () => ({ error: null })),
}))
// One active member and no meetings, so the catch-up is the only thing that runs.
vi.mock('@/lib/supabase-admin', () => {
  function chain(result: unknown) {
    const c: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'gte', 'lt', 'neq', 'not', 'order']) c[m] = () => c
    c.maybeSingle = () => Promise.resolve(result)
    c.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve)
    return c
  }
  return {
    supabaseAdmin: {
      from: (table: string) => {
        if (table === 'cron_runs') return { upsert: () => Promise.resolve({ error: null }) }
        if (table === 'members') return chain({ data: [{ name: 'Ada', email: 'ada@example.test' }], error: null })
        return chain({ data: [], error: null })
      },
    },
  }
})

import { GET } from './route'

const req = () => new Request('http://localhost/api/reminders', { headers: { authorization: 'Bearer x' } })

beforeEach(() => {
  mockNotify.mockReset()
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'club@example.test'
})

describe('GET /api/reminders — join-request catch-up', () => {
  it('runs the catch-up and counts a sent email', async () => {
    mockNotify.mockResolvedValue({ sent: true, error: null })
    const res = await GET(req())
    expect(mockNotify).toHaveBeenCalledWith('catch_up')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ sent: 1 })
  })

  it('counts nothing when there was nobody new to tell admins about', async () => {
    mockNotify.mockResolvedValue({ sent: false, error: null })
    expect(await (await GET(req())).json()).toEqual({ sent: 0 })
  })

  it.each([
    ['returns an error', () => mockNotify.mockResolvedValue({ sent: false, error: 'Resend down' })],
    ['throws', () => mockNotify.mockRejectedValue(new Error('boom'))],
  ])('reports a failure in the run when the catch-up %s', async (_label, fail) => {
    fail()
    const res = await GET(req())
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ sent: 0, failures: ['join requests'] })
  })
})
