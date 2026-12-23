import { describe, it, expect, vi, beforeEach } from 'vitest'

// Adding a member whose email is already taken: the admin's screen names who
// it belongs to, so the response carries a code and the member's name (#247).

const { db } = vi.hoisted(() => ({
  db: { existing: null as { id: string; is_active: boolean; name: string } | null },
}))

vi.mock('@/lib/route-auth', () => ({ requireAdmin: async () => null }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.existing, error: null }) }) }),
      insert: () => ({ select: () => ({ single: async () => ({ data: { id: 'new' }, error: null }) }) }),
    }),
  },
}))

import { POST } from './route'

const add = (email: string) =>
  POST(new Request('http://localhost/api/members', { method: 'POST', body: JSON.stringify({ name: 'Robin', email }) }))

beforeEach(() => {
  db.existing = null
})

describe('POST /api/members — email already taken', () => {
  it('names the active member who already has that email', async () => {
    db.existing = { id: 'm-1', is_active: true, name: 'Ada Lovelace' }
    const res = await add('ada@test.com')
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'member_email_in_use', memberName: 'Ada Lovelace' })
  })

  it('names the removed member who has that email', async () => {
    db.existing = { id: 'm-2', is_active: false, name: 'Pat Doe' }
    const res = await add('pat@test.com')
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'member_email_removed', memberName: 'Pat Doe' })
  })
})
