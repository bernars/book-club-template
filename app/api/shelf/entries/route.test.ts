import { describe, it, expect, vi, beforeEach } from 'vitest'

// The caller is the signed-in member, never a memberId in the body (#227), so
// these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockSelect, mockEq, mockUpsert, mockInsert, mockMaybeSingle, mockSingle, mockJson } =
  vi.hoisted(() => {
    const mockMaybeSingle = vi.fn()
    const mockSingle = vi.fn()
    const mockEq = vi.fn()
    const mockSelect = vi.fn()
    const mockUpsert = vi.fn()
    const mockInsert = vi.fn()
    const mockFrom = vi.fn()
    const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))

    // ilike is awaitable directly (returns { data, error })
    const mockIlike = vi.fn().mockResolvedValue({ data: [], error: null })

    const entryRow = { id: 'entry-1', member_id: 'member-1', state: 'want_to_read', book: {} }
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })
    mockSingle.mockResolvedValue({ data: entryRow, error: null })
    // select returns something that supports: .eq(), .ilike(), .single()
    mockSelect.mockReturnValue({ eq: mockEq, ilike: mockIlike, single: mockSingle })
    mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle, single: mockSingle, eq: mockEq })
    mockInsert.mockReturnValue({ select: mockSelect })
    mockUpsert.mockReturnValue({ select: mockSelect })
    mockFrom.mockReturnValue({ select: mockSelect, upsert: mockUpsert, insert: mockInsert })

    return { mockFrom, mockSelect, mockEq, mockUpsert, mockInsert, mockMaybeSingle, mockSingle, mockJson }
  })

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

vi.mock('@/lib/data-server', () => ({
  getClubToday: async () => new Date().toISOString().slice(0, 10),
  resolveFinishedDate: vi.fn().mockResolvedValue('2023-11-04'),
}))

import { POST } from './route'
import { resolveFinishedDate } from '@/lib/data-server'

const BOOK_DATA = { title: 'Pachinko', author: 'Min Jin Lee', cover_url: null, description: null, is_nonfiction: false }

function makeRequest(body: Record<string, unknown>): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}


beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  vi.clearAllMocks()
  ;(resolveFinishedDate as ReturnType<typeof vi.fn>).mockResolvedValue('2023-11-04')
  mockJson.mockImplementation((body, init) => ({ body, init }))

  const mockIlike = vi.fn().mockResolvedValue({ data: [], error: null })
  const entryRow = { id: 'entry-1', member_id: 'member-1', state: 'want_to_read', book: BOOK_DATA }

  mockSingle.mockResolvedValue({ data: entryRow, error: null })
  mockSelect.mockReturnValue({ eq: mockEq, ilike: mockIlike, single: mockSingle })
  mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle, single: mockSingle, eq: mockEq })

  // Insert chain: insert().select().single() → returns { id: 'book-new' }
  const newBookSingle = vi.fn().mockResolvedValue({ data: { id: 'book-new' }, error: null })
  const newBookSelect = vi.fn().mockReturnValue({ single: newBookSingle })
  mockInsert.mockReturnValue({ select: newBookSelect })

  // Upsert chain: upsert().select().single() → returns entry row
  const entrySingle = vi.fn().mockResolvedValue({ data: entryRow, error: null })
  const entrySelect = vi.fn().mockReturnValue({ single: entrySingle })
  mockUpsert.mockReturnValue({ select: entrySelect })

  // Each from() call returns the right shape:
  // books: { select: mockSelect }  (select exposes ilike)
  // shelf_entries: { select: mockSelect, upsert: mockUpsert, insert: mockInsert }
  mockFrom.mockReturnValue({ select: mockSelect, upsert: mockUpsert, insert: mockInsert })
})

// ── Validation ────────────────────────────────────────────────────────────────

describe('POST /api/shelf/entries — validation', () => {
  it("adds to the session member's shelf, ignoring a memberId in the body", async () => {
    await POST(makeRequest({ memberId: 'someone-else', bookId: 'book-1', state: 'want_to_read' }))
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ member_id: 'member-1' }), expect.anything())
  })

  it('returns 400 when bookData is missing title', async () => {
    await POST(makeRequest({ memberId: 'member-1', bookData: { author: 'Min Jin Lee' }, state: 'read' }))
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('returns 400 when state is missing', async () => {
    await POST(makeRequest({ memberId: 'member-1', bookData: BOOK_DATA }))
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })
})

// ── New book creation ─────────────────────────────────────────────────────────

describe('POST /api/shelf/entries — creates new book when not in catalog', () => {
  it('inserts into books table and then upserts the shelf entry', async () => {
    await POST(makeRequest({ memberId: 'member-1', bookData: BOOK_DATA, state: 'want_to_read', is_visible_to_club: true }))
    expect(mockFrom).toHaveBeenCalledWith('books')
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ title: 'Pachinko', author: 'Min Jin Lee', archived: true }))
    expect(mockFrom).toHaveBeenCalledWith('shelf_entries')
    expect(mockUpsert).toHaveBeenCalled()
  })
})

// ── Existing book reuse ───────────────────────────────────────────────────────

describe('POST /api/shelf/entries — reuses existing book when title+author match', () => {
  it('does not insert a new book when one already exists', async () => {
    // Override ilike to return an existing book
    const existingIlike = vi.fn().mockResolvedValue({
      data: [{ id: 'book-existing', title: 'Pachinko', author: 'Min Jin Lee' }],
      error: null,
    })
    mockSelect.mockReturnValueOnce({ eq: mockEq, ilike: existingIlike, single: mockSingle })
    await POST(makeRequest({ memberId: 'member-1', bookData: BOOK_DATA, state: 'read', is_visible_to_club: true }))
    expect(mockInsert).not.toHaveBeenCalled()
    expect(mockUpsert).toHaveBeenCalled()
  })
})

// ── Direct bookId path ────────────────────────────────────────────────────────

describe('POST /api/shelf/entries — direct bookId', () => {
  it('skips book lookup and upserts shelf entry directly when bookId is provided', async () => {
    await POST(makeRequest({ memberId: 'member-1', bookId: 'book-existing', state: 'read', rating_tier: 4, is_visible_to_club: true }))
    expect(mockFrom).not.toHaveBeenCalledWith('books')
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ book_id: 'book-existing', state: 'read', rating_tier: 4 }),
      expect.any(Object)
    )
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ entry: expect.any(Object) }))
  })
})

// ── Success ───────────────────────────────────────────────────────────────────

describe('POST /api/shelf/entries — success', () => {
  it('returns the created entry', async () => {
    await POST(makeRequest({ memberId: 'member-1', bookData: BOOK_DATA, state: 'want_to_read', is_visible_to_club: true }))
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ entry: expect.any(Object) }))
  })
})

// ── finished_date logic ───────────────────────────────────────────────────────

describe('POST /api/shelf/entries — finished_date', () => {
  it('calls resolveFinishedDate and upserts finished_date when state is read and bookId is known', async () => {
    await POST(makeRequest({ memberId: 'member-1', bookId: 'book-existing', state: 'read', is_visible_to_club: true }))
    expect(resolveFinishedDate).toHaveBeenCalledWith('book-existing')
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ finished_date: '2023-11-04' }),
      expect.any(Object)
    )
  })

  it('uses today as finished_date when state is read and book is new (from bookData)', async () => {
    await POST(makeRequest({ memberId: 'member-1', bookData: BOOK_DATA, state: 'read', is_visible_to_club: true }))
    expect(resolveFinishedDate).not.toHaveBeenCalled()
    const today = new Date().toISOString().split('T')[0]
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ finished_date: today }),
      expect.any(Object)
    )
  })

  it('uses an explicit finished_date when provided', async () => {
    await POST(makeRequest({ memberId: 'member-1', bookId: 'book-existing', state: 'read', finished_date: '2024-01-20', is_visible_to_club: true }))
    expect(resolveFinishedDate).not.toHaveBeenCalled()
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ finished_date: '2024-01-20' }),
      expect.any(Object)
    )
  })

  it('upserts null for finished_date when state is not read', async () => {
    await POST(makeRequest({ memberId: 'member-1', bookId: 'book-existing', state: 'want_to_read', is_visible_to_club: true }))
    expect(resolveFinishedDate).not.toHaveBeenCalled()
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ finished_date: null }),
      expect.any(Object)
    )
  })
})

// ── Open Library descriptions ─────────────────────────────────────────────────

describe('POST /api/shelf/entries — Open Library results (#304)', () => {
  it('looks up the description when a new book is added', async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ description: 'A family saga.' }) })
    vi.stubGlobal('fetch', mockFetch)
    try {
      await POST(makeRequest({ bookData: { ...BOOK_DATA, open_library_id: 'OL1W' }, state: 'want_to_read' }))
    } finally {
      vi.unstubAllGlobals()
    }
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ description: 'A family saga.' }))
  })
})
