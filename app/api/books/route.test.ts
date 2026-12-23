import { describe, it, expect, vi, beforeEach } from 'vitest'

// The suggester is the signed-in member, never a suggestedBy in the body
// (#227), so these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

// ── Mocks ─────────────────────────────────────────────────────────────────────

// Each table call records what it did, so tests can assert on the lookup, the
// insert or update, and the interest upsert separately.
type Result = { data: unknown; error: unknown }
const db = vi.hoisted(() => ({
  lookup: { data: [], error: null } as Result,
  insert: { data: { id: 'book-123' }, error: null } as Result,
  update: { data: null, error: null } as Result,
  interest: { data: null, error: null } as Result,
  calls: [] as Array<{ table: string; op: string; args: unknown[] }>,
}))

vi.mock('@/lib/supabase-admin', () => {
  function from(table: string) {
    let op = 'select'
    const chain: Record<string, unknown> = {}
    const record = (name: string) => (...args: unknown[]) => {
      db.calls.push({ table, op: name, args })
      if (['insert', 'update', 'upsert'].includes(name)) op = name
      return chain
    }
    for (const m of ['select', 'ilike', 'eq', 'insert', 'update', 'upsert']) chain[m] = record(m)
    const result = (): Result => {
      if (table === 'book_interests') return db.interest
      if (op === 'insert') return db.insert
      if (op === 'update') return db.update
      return db.lookup
    }
    chain.single = async () => result()
    chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(result()).then(resolve, reject)
    return chain
  }
  return { supabaseAdmin: { from } }
})

import { POST } from './route'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeRequest(body: Record<string, unknown>): Request {
  return new Request('http://localhost/api/books', { method: 'POST', body: JSON.stringify(body) })
}

function callsTo(table: string, op: string) {
  return db.calls.filter(c => c.table === table && c.op === op).map(c => c.args[0] as Record<string, unknown>)
}

const baseBody = { title: 'Pachinko', author: 'Min Jin Lee' }

const existingBook = (overrides: Record<string, unknown> = {}) => ({
  id: 'book-old',
  title: 'Pachinko',
  author: 'Min Jin Lee',
  archived: true,
  suggested_by: null,
  suggestion_note: null,
  source: null,
  description: null,
  cover_url: null,
  ...overrides,
})

beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  db.lookup = { data: [], error: null }
  db.insert = { data: { id: 'book-123' }, error: null }
  db.update = { data: null, error: null }
  db.interest = { data: null, error: null }
  db.calls.length = 0
})

// ── Validation ────────────────────────────────────────────────────────────────

describe('POST /api/books — validation', () => {
  it('returns 400 when title is missing', async () => {
    const res = await POST(makeRequest({ author: 'Min Jin Lee' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when author is missing', async () => {
    const res = await POST(makeRequest({ title: 'Pachinko' }))
    expect(res.status).toBe(400)
  })
})

// ── A book not yet in the catalog ─────────────────────────────────────────────

describe('POST /api/books — new book', () => {
  it('inserts the book with the suggester and the submitted fields', async () => {
    await POST(makeRequest({ ...baseBody, note: 'Great read', isNonfiction: true }))
    expect(callsTo('books', 'insert')).toEqual([
      expect.objectContaining({
        title: 'Pachinko',
        author: 'Min Jin Lee',
        suggestion_note: 'Great read',
        suggested_by: 'member-1',
        is_nonfiction: true,
      }),
    ])
    expect(callsTo('books', 'update')).toEqual([])
  })

  it('defaults optional fields to null / false', async () => {
    await POST(makeRequest(baseBody))
    expect(callsTo('books', 'insert')[0]).toEqual(expect.objectContaining({
      suggestion_note: null,
      source: null,
      description: null,
      cover_url: null,
      is_nonfiction: false,
    }))
  })

  it('returns 500 when the insert fails', async () => {
    db.insert = { data: null, error: { message: 'db error' } }
    const res = await POST(makeRequest(baseBody))
    expect(res.status).toBe(500)
  })

  it('treats a same-title book by a different author as a new book', async () => {
    db.lookup = { data: [existingBook({ author: 'Someone Else' })], error: null }
    await POST(makeRequest(baseBody))
    expect(callsTo('books', 'insert')).toHaveLength(1)
    expect(callsTo('books', 'update')).toEqual([])
  })
})

// ── A book already in the catalog (#233) ──────────────────────────────────────

describe('POST /api/books — book already in the catalog', () => {
  it('matches the existing book ignoring case and surrounding spaces', async () => {
    db.lookup = { data: [existingBook()], error: null }
    await POST(makeRequest({ title: '  pachinko ', author: 'MIN JIN LEE' }))
    expect(callsTo('books', 'insert')).toEqual([])
    expect(db.calls.find(c => c.table === 'books' && c.op === 'eq')?.args).toEqual(['id', 'book-old'])
  })

  it("brings back a shelf-only book as the member's own suggestion, dated now", async () => {
    db.lookup = { data: [existingBook({ description: 'From the shelf', cover_url: 'shelf.jpg' })], error: null }
    const before = Date.now()
    await POST(makeRequest({ ...baseBody, note: 'Read it!', description: 'Typed', coverUrl: 'typed.jpg' }))
    const [update] = callsTo('books', 'update')
    expect(update).toEqual(expect.objectContaining({
      archived: false,
      suggested_by: 'member-1',
      suggestion_note: 'Read it!',
      // Catalog details already on the book are kept.
      description: 'From the shelf',
      cover_url: 'shelf.jpg',
    }))
    // The pool reads created_at as the suggestion date, so an old book that
    // kept its date would land hidden under the default recency filter.
    expect(new Date(update.created_at as string).getTime()).toBeGreaterThanOrEqual(before)
  })

  it('credits the member, not the earlier suggester, when a withdrawn suggestion comes back', async () => {
    db.lookup = { data: [existingBook({ suggested_by: 'member-ada', suggestion_note: "Ada's note" })], error: null }
    await POST(makeRequest(baseBody))
    expect(callsTo('books', 'update')[0]).toEqual(expect.objectContaining({
      archived: false,
      suggested_by: 'member-1',
      suggestion_note: null,
    }))
  })

  it('leaves a book already in the pool with its suggester, note and date', async () => {
    db.lookup = {
      data: [existingBook({ archived: false, suggested_by: 'member-ada', suggestion_note: "Ada's note" })],
      error: null,
    }
    await POST(makeRequest({ ...baseBody, note: 'Mine', coverUrl: 'typed.jpg' }))
    const [update] = callsTo('books', 'update')
    // Blank details are filled in.
    expect(update).toEqual(expect.objectContaining({ cover_url: 'typed.jpg' }))
    expect(update).not.toHaveProperty('suggested_by')
    expect(update).not.toHaveProperty('suggestion_note')
    expect(update).not.toHaveProperty('created_at')
  })

  it('answers 503 and writes nothing when the lookup fails', async () => {
    db.lookup = { data: null, error: { message: 'database unreachable' } }
    const res = await POST(makeRequest(baseBody))
    expect(res.status).toBe(503)
    expect(db.calls.filter(c => ['insert', 'update', 'upsert'].includes(c.op))).toEqual([])
  })

  it('returns 500 when the update fails', async () => {
    db.lookup = { data: [existingBook()], error: null }
    db.update = { data: null, error: { message: 'db error' } }
    const res = await POST(makeRequest(baseBody))
    expect(res.status).toBe(500)
  })
})

// ── Interest upsert ───────────────────────────────────────────────────────────

describe('POST /api/books — interest upsert', () => {
  it("records the session member's interest in the book they suggested", async () => {
    await POST(makeRequest({ ...baseBody, alreadyRead: true, readNote: 'Loved it' }))
    expect(db.calls.find(c => c.table === 'book_interests' && c.op === 'upsert')?.args).toEqual([
      { book_id: 'book-123', member_id: 'member-1', is_interested: true, already_read: true, read_note: 'Loved it' },
      { onConflict: 'member_id,book_id' },
    ])
  })

  it('records interest on the existing book when one matched', async () => {
    db.lookup = { data: [existingBook()], error: null }
    await POST(makeRequest(baseBody))
    expect(callsTo('book_interests', 'upsert')[0]).toEqual(expect.objectContaining({ book_id: 'book-old' }))
  })

  it('credits the session member, ignoring a suggestedBy in the body', async () => {
    await POST(makeRequest({ ...baseBody, suggestedBy: 'someone-else' }))
    expect(callsTo('books', 'insert')[0]).toEqual(expect.objectContaining({ suggested_by: 'member-1' }))
    expect(callsTo('book_interests', 'upsert')[0]).toEqual(expect.objectContaining({ member_id: 'member-1' }))
  })

  it('returns 500 when the interest upsert fails', async () => {
    db.interest = { data: null, error: { message: 'interest error' } }
    const res = await POST(makeRequest(baseBody))
    expect(res.status).toBe(500)
  })
})

// ── Success ───────────────────────────────────────────────────────────────────

describe('POST /api/books — success', () => {
  it('returns the book on success', async () => {
    const res = await POST(makeRequest(baseBody))
    expect(await res.json()).toEqual({ book: { id: 'book-123' } })
  })
})
