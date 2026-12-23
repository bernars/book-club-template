import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The cap and catch-up rules for the join-request email (#226). The email copy is
// covered in email-templates.test.ts; this is about whether it sends, and to whom.

type Row = Record<string, unknown>

const db = vi.hoisted(() => ({
  lastSent: null as string | null,
  settingsError: null as { message: string } | null,
  waiting: [] as Row[],
  waitingError: null as { message: string } | null,
  admins: [] as Row[],
  /** False simulates another request having claimed the window first. */
  claimWins: true,
  updates: [] as { values: Row; filter: [string, string, unknown] }[],
  memberFilters: [] as [string, unknown][][],
}))

const batchSend = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ data: {}, error: null as unknown })))

vi.mock('resend', () => ({ Resend: class { batch = { send: batchSend } } }))

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === 'club_settings') {
        return {
          select: () => ({
            maybeSingle: () => Promise.resolve(
              db.settingsError
                ? { data: null, error: db.settingsError }
                : { data: { join_request_emailed_at: db.lastSent }, error: null },
            ),
          }),
          update: (values: Row) => {
            const record = (op: string, col: string, val: unknown) => {
              const entry = { values, filter: [op, col, val] as [string, string, unknown] }
              db.updates.push(entry)
              const result = { data: db.claimWins ? [{ id: true }] : [], error: null }
              if (db.claimWins) db.lastSent = values.join_request_emailed_at as string | null
              return { select: () => Promise.resolve(result), then: (r: (v: unknown) => unknown) => Promise.resolve(result).then(r) }
            }
            return {
              eq: (col: string, val: unknown) => record('eq', col, val),
              is: (col: string, val: unknown) => record('is', col, val),
            }
          },
        }
      }
      if (table === 'email_settings') {
        return { select: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }
      }
      // members
      const filters: [string, unknown][] = []
      db.memberFilters.push(filters)
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => { filters.push([col, val]); return chain },
        order: () => chain,
        then: (resolve: (v: unknown) => unknown) => {
          const isWaiting = filters.some(([c]) => c === 'pending_approval')
          const result = isWaiting
            ? { data: db.waitingError ? null : db.waiting, error: db.waitingError }
            : { data: db.admins, error: null }
          return Promise.resolve(result).then(resolve)
        },
      }
      return chain
    },
  },
}))

import { notifyAdminsOfJoinRequests, JOIN_REQUEST_CAP_HOURS } from './join-request-notify'

const NOW = new Date('2026-11-07T18:00:00.000Z')
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()

const sam = { name: 'Sam Rivera', email: 'sam@example.com', created_at: hoursAgo(0) }
const alex = { name: 'Alex Chen', email: 'alex@example.com', created_at: hoursAgo(2) }
const priya = { name: 'Priya', email: 'priya@example.com' }
const dev = { name: 'Dev', email: 'dev@example.com' }

type Msg = { to: string; subject: string; html: string }
const sentMessages = () => (batchSend.mock.calls[0]?.[0] ?? []) as Msg[]

beforeEach(() => {
  db.lastSent = null
  db.settingsError = null
  db.waiting = [sam]
  db.waitingError = null
  db.admins = [priya, dev]
  db.claimWins = true
  db.updates = []
  db.memberFilters = []
  batchSend.mockClear()
  batchSend.mockImplementation(async () => ({ data: {}, error: null }))
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'club@example.test'
  process.env.NEXT_PUBLIC_APP_URL = 'https://example.test'
})

afterEach(() => {
  delete process.env.RESEND_API_KEY
  delete process.env.RESEND_FROM_EMAIL
  delete process.env.NEXT_PUBLIC_APP_URL
})

describe('notifyAdminsOfJoinRequests — new request (the cap)', () => {
  it('sends right away for the first request, one message per admin, and records the time', async () => {
    const result = await notifyAdminsOfJoinRequests('new_request', NOW)

    expect(result).toEqual({ sent: true, error: null })
    expect(sentMessages().map(m => m.to)).toEqual(['priya@example.com', 'dev@example.com'])
    expect(sentMessages()[0].html).toContain('Hi Priya,')
    expect(sentMessages()[1].html).toContain('Hi Dev,')
    expect(sentMessages()[0].subject).toBe('📚 Sam Rivera asked to join the book club')
    // Claimed only if nobody had been emailed yet.
    expect(db.updates[0]).toEqual({
      values: { join_request_emailed_at: NOW.toISOString() },
      filter: ['is', 'join_request_emailed_at', null],
    })
  })

  it('sends nothing for a second request inside the window', async () => {
    db.lastSent = hoursAgo(JOIN_REQUEST_CAP_HOURS - 1)
    const result = await notifyAdminsOfJoinRequests('new_request', NOW)

    expect(result).toEqual({ sent: false, error: null })
    expect(batchSend).not.toHaveBeenCalled()
    expect(db.updates).toEqual([])
  })

  it('sends after the window, with everyone waiting', async () => {
    const previous = hoursAgo(JOIN_REQUEST_CAP_HOURS + 1)
    db.lastSent = previous
    db.waiting = [sam, alex]
    const result = await notifyAdminsOfJoinRequests('new_request', NOW)

    expect(result.sent).toBe(true)
    expect(sentMessages()[0].subject).toBe('📚 2 people are waiting to join the book club')
    // The claim matches the value read, so a simultaneous request can't also send.
    expect(db.updates[0].filter).toEqual(['eq', 'join_request_emailed_at', previous])
  })

  it('sends nothing when another request claimed the window first', async () => {
    db.claimWins = false
    const result = await notifyAdminsOfJoinRequests('new_request', NOW)

    expect(result).toEqual({ sent: false, error: null })
    expect(batchSend).not.toHaveBeenCalled()
  })
})

describe('notifyAdminsOfJoinRequests — recipients', () => {
  it('emails only active admins', async () => {
    await notifyAdminsOfJoinRequests('new_request', NOW)
    const adminQuery = db.memberFilters.find(f => f.some(([c]) => c === 'is_admin'))
    expect(adminQuery).toEqual([['is_admin', true], ['is_active', true]])
  })

  it('sends nothing, and keeps the window open, when the club has no admins', async () => {
    db.admins = []
    const result = await notifyAdminsOfJoinRequests('new_request', NOW)

    expect(result).toEqual({ sent: false, error: null })
    expect(batchSend).not.toHaveBeenCalled()
    expect(db.updates).toEqual([])
  })
})

describe('notifyAdminsOfJoinRequests — daily catch-up', () => {
  it('sends when someone asked after the last email, even inside the window', async () => {
    db.lastSent = hoursAgo(3) // Admins heard about Sam 3 hours ago...
    db.waiting = [alex, { ...sam, created_at: hoursAgo(4) }] // ...and Alex asked 2 hours ago.
    const result = await notifyAdminsOfJoinRequests('catch_up', NOW)

    expect(result.sent).toBe(true)
    expect(sentMessages()[0].subject).toBe('📚 2 people are waiting to join the book club')
  })

  it('sends nothing when admins have already heard about everyone waiting', async () => {
    db.lastSent = hoursAgo(1)
    db.waiting = [{ ...sam, created_at: hoursAgo(2) }]
    const result = await notifyAdminsOfJoinRequests('catch_up', NOW)

    expect(result).toEqual({ sent: false, error: null })
    expect(batchSend).not.toHaveBeenCalled()
  })

  it('sends nothing when nobody is waiting', async () => {
    db.waiting = []
    expect(await notifyAdminsOfJoinRequests('catch_up', NOW)).toEqual({ sent: false, error: null })
    expect(batchSend).not.toHaveBeenCalled()
  })
})

describe('notifyAdminsOfJoinRequests — failures', () => {
  it("reports it, and doesn't use up the window, when email isn't set up", async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    delete process.env.RESEND_API_KEY
    expect(await notifyAdminsOfJoinRequests('new_request', NOW)).toEqual({ sent: false, error: "Email isn't set up" })
    expect(db.updates).toEqual([])
    expect(batchSend).not.toHaveBeenCalled()
  })

  it('gives the window back when the send fails, so the next try can send', async () => {
    const previous = hoursAgo(JOIN_REQUEST_CAP_HOURS + 1)
    db.lastSent = previous
    batchSend.mockImplementation(async () => ({ data: {}, error: { message: 'Resend down' } }))
    const result = await notifyAdminsOfJoinRequests('new_request', NOW)

    expect(result.sent).toBe(false)
    expect(result.error).toBeTruthy()
    expect(db.updates[1]).toEqual({
      values: { join_request_emailed_at: previous },
      filter: ['eq', 'join_request_emailed_at', NOW.toISOString()],
    })
    expect(db.lastSent).toBe(previous)
  })

  it.each([
    ['club settings', () => { db.settingsError = { message: 'unreachable' } }],
    ['the waiting list', () => { db.waitingError = { message: 'unreachable' } }],
  ])('returns an error, without sending, when %s cannot be read', async (_label, fail) => {
    fail()
    const result = await notifyAdminsOfJoinRequests('new_request', NOW)
    expect(result.sent).toBe(false)
    expect(result.error).toBeTruthy()
    expect(batchSend).not.toHaveBeenCalled()
  })
})
