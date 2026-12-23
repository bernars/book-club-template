import { describe, it, expect, vi, beforeEach } from 'vitest'

let joinCode: string | null = 'goodcode'
let existingMember: { id: string } | null = null
let insertError: { message: string } | null = null
let settingsError: { message: string } | null = null
let existingError: { message: string } | null = null
const insertSpy = vi.fn()
const notifySpy = vi.hoisted(() => vi.fn(async (_trigger: string) => ({ sent: true, error: null as string | null })))

vi.mock('@/lib/join-request-notify', () => ({ notifyAdminsOfJoinRequests: notifySpy }))

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === 'club_settings') {
        return { select: () => ({ maybeSingle: () => Promise.resolve(settingsError ? { data: null, error: settingsError } : { data: { join_code: joinCode }, error: null }) }) }
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(existingError ? { data: null, error: existingError } : { data: existingMember, error: null }) }) }),
        insert: (row: unknown) => {
          insertSpy(row)
          return Promise.resolve({ error: insertError })
        },
      }
    },
  },
}))

import { POST } from './route'
import { JOIN_UNAVAILABLE } from '@/lib/shared-messages'

function post(body: unknown) {
  return POST(
    new Request('http://localhost/api/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  joinCode = 'goodcode'
  existingMember = null
  insertError = null
  settingsError = null
  existingError = null
  insertSpy.mockClear()
  notifySpy.mockReset()
  notifySpy.mockImplementation(async () => ({ sent: true, error: null }))
})

describe('POST /api/join', () => {
  it('creates a pending member when the code is valid and the email is new', async () => {
    const res = await post({ name: 'New Person', email: 'New@Example.com', code: 'goodcode' })
    expect(res.status).toBe(200)
    expect(insertSpy).toHaveBeenCalledTimes(1)
    expect(insertSpy.mock.calls[0][0]).toMatchObject({
      name: 'New Person',
      email: 'new@example.com', // lowercased
      is_active: false,
      pending_approval: true,
    })
  })

  it('rejects a wrong or missing code without writing', async () => {
    const bad = await post({ name: 'X', email: 'x@example.com', code: 'wrong' })
    expect(bad.status).toBe(403)
    const none = await post({ name: 'X', email: 'x@example.com' })
    expect(none.status).toBe(403)
    expect(insertSpy).not.toHaveBeenCalled()
  })

  it('requires a name and a valid email', async () => {
    expect((await post({ email: 'x@example.com', code: 'goodcode' })).status).toBe(400)
    expect((await post({ name: 'X', email: 'not-an-email', code: 'goodcode' })).status).toBe(400)
    expect(insertSpy).not.toHaveBeenCalled()
  })

  it('does not create a second row for an email already on the list', async () => {
    existingMember = { id: 'm-1' }
    const res = await post({ name: 'X', email: 'x@example.com', code: 'goodcode' })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('join_email_on_list')
    expect(insertSpy).not.toHaveBeenCalled()
  })
})

// A failed read used to say "This join link is not valid" (club settings) or
// fall through to a failed insert's "Something went wrong" (member check).
// Either way it's an outage, and the link may be fine (#245).
describe('POST /api/join — read failures', () => {
  it.each([
    ['the join code', () => { settingsError = { message: 'database unreachable' } }],
    ['the existing-member check', () => { existingError = { message: 'database unreachable' } }],
  ])('answers the join outage message when %s fails, without writing', async (_label, fail) => {
    fail()
    const res = await post({ name: 'New Person', email: 'new@example.com', code: 'goodcode' })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: JOIN_UNAVAILABLE, code: 'database_unavailable' })
    expect(insertSpy).not.toHaveBeenCalled()
  })
})

// Admins are emailed once the request is saved (#226). The person asking must
// never see that notification fail: their request is already in.
describe('POST /api/join — admin notification', () => {
  const valid = { name: 'New Person', email: 'new@example.com', code: 'goodcode' }

  it('notifies admins after the pending member is saved', async () => {
    const res = await post(valid)
    expect(res.status).toBe(200)
    expect(notifySpy).toHaveBeenCalledWith('new_request')
    expect(insertSpy.mock.invocationCallOrder[0]).toBeLessThan(notifySpy.mock.invocationCallOrder[0])
  })

  it.each([
    ['returns an error', () => notifySpy.mockImplementation(async () => ({ sent: false, error: 'Resend down' }))],
    ['throws', () => notifySpy.mockImplementation(async () => { throw new Error('boom') })],
  ])('still succeeds when the notification %s', async (_label, fail) => {
    fail()
    const res = await post(valid)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('does not notify when nothing was saved', async () => {
    existingMember = { id: 'm-1' }
    await post(valid)
    insertError = { message: 'insert failed' }
    existingMember = null
    await post(valid)
    await post({ ...valid, code: 'wrong' })
    expect(notifySpy).not.toHaveBeenCalled()
  })
})
