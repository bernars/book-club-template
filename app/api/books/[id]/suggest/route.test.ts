import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))

type Result = { data: unknown; error: unknown }
const db = vi.hoisted(() => ({
  book: { data: null, error: null } as Result,
  calls: [] as Array<{ table: string; op: string; args: unknown[] }>,
}))

vi.mock('@/lib/supabase-admin', () => {
  function from(table: string) {
    let op = 'select'
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'update', 'upsert']) {
      chain[m] = (...args: unknown[]) => {
        db.calls.push({ table, op: m, args })
        if (m === 'update' || m === 'upsert') op = m
        return chain
      }
    }
    const result = (): Result => (op === 'select' ? db.book : { data: null, error: null })
    chain.single = async () => result()
    chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(result()).then(resolve, reject)
    return chain
  }
  return { supabaseAdmin: { from } }
})

import { POST } from './route'

function call() {
  return POST(
    new Request('http://localhost/api/books/book-1/suggest', { method: 'POST', body: '{}' }),
    { params: Promise.resolve({ id: 'book-1' }) },
  )
}

function bookUpdate() {
  return db.calls.find(c => c.table === 'books' && c.op === 'update')?.args[0] as Record<string, unknown>
}

beforeEach(() => {
  db.calls.length = 0
  mockGetRequestMember.mockResolvedValue({ id: 'member-1', name: 'Bo', is_active: true, is_admin: false })
})

describe('POST /api/books/[id]/suggest', () => {
  it("brings an archived book back as the member's suggestion, dated now (#233)", async () => {
    db.book = { data: { id: 'book-1', archived: true, suggested_by: 'member-ada' }, error: null }
    const before = Date.now()
    const res = await call()
    expect(res.status).toBe(200)
    const update = bookUpdate()
    expect(update).toEqual(expect.objectContaining({ archived: false, suggested_by: 'member-1', suggestion_note: null }))
    // The pool reads created_at as the suggestion date; an old date would
    // leave the book hidden under the default recency filter.
    expect(new Date(update.created_at as string).getTime()).toBeGreaterThanOrEqual(before)
  })

  it('leaves a book already in the pool with its suggester and date', async () => {
    db.book = { data: { id: 'book-1', archived: false, suggested_by: 'member-ada' }, error: null }
    await call()
    const update = bookUpdate()
    expect(update).not.toHaveProperty('suggested_by')
    expect(update).not.toHaveProperty('created_at')
  })
})
