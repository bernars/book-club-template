// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The caller is the signed-in member, never a memberId in the body (#227), so
// these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

// ── Mocks ─────────────────────────────────────────────────────────────────────

const {
  mockFrom,
  mockSelect,
  mockEq,
  mockInsert,
  mockUpdate,
  mockIlike,
  mockSingle,
  mockJson,
} = vi.hoisted(() => {
  const mockSingle = vi.fn()
  const mockEq = vi.fn()
  const mockUpdate = vi.fn()
  const mockInsert = vi.fn()
  const mockIlike = vi.fn()
  const mockSelect = vi.fn()
  const mockFrom = vi.fn()
  const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))

  return { mockFrom, mockSelect, mockEq, mockInsert, mockUpdate, mockIlike, mockSingle, mockJson }
})

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

import { POST } from './route'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeRequest(body: Record<string, unknown>): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}

const BOOK_DATA = {
  title: 'Pachinko',
  author: 'Min Jin Lee',
  cover_url: null,
  description: null,
  is_nonfiction: false,
}

const NEW_ENTRY = {
  bookData: BOOK_DATA,
  state: 'read' as const,
  rating_tier: 4 as const,
  finished_date: '2023-05-15',
  isDuplicate: false,
}

const DUP_ENTRY = {
  bookData: BOOK_DATA,
  state: 'read' as const,
  rating_tier: 4 as const,
  finished_date: '2023-05-15',
  isDuplicate: true,
}

beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  vi.clearAllMocks()
  mockJson.mockImplementation((body, init) => ({ body, init }))

  // Default ilike: book not found
  mockIlike.mockResolvedValue({ data: [], error: null })

  // select returns chain with .eq() and .ilike() and .single()
  mockSingle.mockResolvedValue({ data: null, error: { message: 'not found' } })
  mockEq.mockReturnValue({ eq: mockEq, single: mockSingle })
  mockSelect.mockReturnValue({ eq: mockEq, ilike: mockIlike, single: mockSingle })

  // insert().select().single() → returns new book id
  const insertSelectSingle = vi.fn().mockResolvedValue({ data: { id: 'book-new' }, error: null })
  const insertSelect = vi.fn().mockReturnValue({ single: insertSelectSingle })
  mockInsert.mockReturnValue({ select: insertSelect })

  // update() → resolves with no error
  mockUpdate.mockResolvedValue({ error: null })

  mockFrom.mockImplementation((table: string) => {
    if (table === 'books') {
      return { select: mockSelect, insert: mockInsert }
    }
    // shelf_entries
    return { select: mockSelect, insert: mockInsert, update: mockUpdate }
  })
})

// ── Validation ────────────────────────────────────────────────────────────────

describe('POST /api/shelf/import — validation', () => {
  it("imports onto the session member's shelf, ignoring a memberId in the body", async () => {
    await POST(makeRequest({ memberId: 'someone-else', entries: [NEW_ENTRY] }))
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ member_id: 'member-1', state: 'read' }))
  })

  it('returns 400 when entries is empty', async () => {
    await POST(makeRequest({ memberId: 'member-1', entries: [] }))
    expect(mockJson).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.any(String) }),
      { status: 400 }
    )
  })

  it('returns 400 when entries is missing', async () => {
    await POST(makeRequest({ memberId: 'member-1' }))
    expect(mockJson).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.any(String) }),
      { status: 400 }
    )
  })
})

// ── New entry import ──────────────────────────────────────────────────────────

describe('POST /api/shelf/import — new entries', () => {
  it('creates a book record and inserts a shelf entry', async () => {
    await POST(makeRequest({ memberId: 'member-1', entries: [NEW_ENTRY] }))

    expect(mockFrom).toHaveBeenCalledWith('books')
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Pachinko', author: 'Min Jin Lee', archived: true })
    )
    expect(mockFrom).toHaveBeenCalledWith('shelf_entries')
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'read', rating_tier: 4, finished_date: '2023-05-15' })
    )
  })

  it('returns imported count of 1 on success', async () => {
    mockInsert
      .mockReturnValueOnce({ select: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: { id: 'book-new' }, error: null }) }) }) // books insert
      .mockReturnValue({ error: null }) // shelf_entries insert (no chain needed)

    await POST(makeRequest({ memberId: 'member-1', entries: [NEW_ENTRY] }))
    const result = (mockJson.mock.calls[0][0] as { imported: number })
    expect(result.imported).toBe(1)
  })

  it('reuses existing book when title+author match', async () => {
    mockIlike.mockResolvedValueOnce({
      data: [{ id: 'book-existing', title: 'Pachinko', author: 'Min Jin Lee' }],
      error: null,
    })

    await POST(makeRequest({ memberId: 'member-1', entries: [NEW_ENTRY] }))

    // No new book is inserted, since one already matches; only the shelf entry is.
    expect(mockInsert).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Pachinko' }))
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ book_id: 'book-existing' }))
    expect(mockFrom).toHaveBeenCalledWith('shelf_entries')
  })

  it('uses existingBookId directly without looking up the book', async () => {
    const entryWithId = { ...NEW_ENTRY, existingBookId: 'book-known' }
    await POST(makeRequest({ memberId: 'member-1', entries: [entryWithId] }))

    // No books table lookup needed
    const booksFromCalls = mockFrom.mock.calls.filter(c => c[0] === 'books')
    expect(booksFromCalls).toHaveLength(0)
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({ book_id: 'book-known' })
    )
  })
})

// ── Duplicate merge ───────────────────────────────────────────────────────────

describe('POST /api/shelf/import — duplicate merge', () => {
  /**
   * Builds a mock shelf_entries 'from' that:
   * - select().eq().eq().single() → returns the given row
   * - update(fields).eq().eq() → resolves with { error: null }
   */
  function buildShelfFromMock(existingRow: { rating_tier: number | null; finished_date: string | null }) {
    // select chain: .select('...').eq(...).eq(...).single()
    const selectSingle = vi.fn().mockResolvedValue({ data: existingRow, error: null })
    const selectEqEq = vi.fn().mockReturnValue({ single: selectSingle })
    const selectEq = vi.fn().mockReturnValue({ eq: selectEqEq, single: selectSingle })
    const shelfSelect = vi.fn().mockReturnValue({ eq: selectEq })

    // update chain: .update(fields).eq(...).eq(...) → resolves with { error: null }
    const updateEqEq = vi.fn().mockResolvedValue({ error: null })
    const updateEq = vi.fn().mockReturnValue({ eq: updateEqEq })
    mockUpdate.mockReturnValue({ eq: updateEq })

    return { select: shelfSelect, update: mockUpdate, insert: mockInsert }
  }

  it('fetches the existing shelf entry and updates only null fields', async () => {
    const dupWithBookId = { ...DUP_ENTRY, existingBookId: 'book-known' }

    mockFrom.mockImplementation((table: string) => {
      if (table === 'shelf_entries') {
        return buildShelfFromMock({ rating_tier: null, finished_date: null })
      }
      return { select: mockSelect, insert: mockInsert }
    })

    await POST(makeRequest({ memberId: 'member-1', entries: [dupWithBookId] }))

    // Both null fields should be filled from Goodreads data
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ rating_tier: 4, finished_date: '2023-05-15' })
    )
  })

  it('does not overwrite an existing rating_tier when one is set', async () => {
    const dupWithBookId = { ...DUP_ENTRY, existingBookId: 'book-known' }

    mockFrom.mockImplementation((table: string) => {
      if (table === 'shelf_entries') {
        return buildShelfFromMock({ rating_tier: 3, finished_date: null })
      }
      return { select: mockSelect, insert: mockInsert }
    })

    await POST(makeRequest({ memberId: 'member-1', entries: [dupWithBookId] }))

    // rating_tier already set to 3 — should not appear in update payload
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.not.objectContaining({ rating_tier: expect.anything() })
    )
    // finished_date was null so it should be filled in
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ finished_date: '2023-05-15' })
    )
  })
})

// ── Error handling ────────────────────────────────────────────────────────────

describe('POST /api/shelf/import — error handling', () => {
  it('reports an error string for a book that cannot be created', async () => {
    // ilike returns no match, insert fails
    const failInsertSelect = vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue({ data: null, error: { message: 'db error' } }),
    })
    // Also make the retry ilike return no match
    mockIlike.mockResolvedValue({ data: [], error: null })
    mockInsert.mockReturnValue({ select: failInsertSelect })

    await POST(makeRequest({ memberId: 'member-1', entries: [NEW_ENTRY] }))

    const result = mockJson.mock.calls[0][0] as { errors: string[] }
    expect(result.errors.length).toBeGreaterThan(0)
    expect(result.errors[0]).toContain('Pachinko')
  })

  it('still returns a result object even when all entries fail', async () => {
    const failInsertSelect = vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue({ data: null, error: { message: 'db error' } }),
    })
    mockInsert.mockReturnValue({ select: failInsertSelect })

    await POST(makeRequest({ memberId: 'member-1', entries: [NEW_ENTRY] }))

    const result = mockJson.mock.calls[0][0] as { imported: number; merged: number; errors: string[] }
    expect(result).toMatchObject({ imported: 0, merged: 0, errors: expect.any(Array) })
  })
})
