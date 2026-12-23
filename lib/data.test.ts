import { describe, it, expect, vi, beforeEach } from 'vitest'

// vi.hoisted() ensures mocks are available before vi.mock() is hoisted to the top.
// The mock query builder handles all Supabase chain patterns used in data.ts:
//   .update().eq()                  → update then filter (awaitable)
//   .update().eq().select().single()→ update, filter, then return a row
//   .upsert()                       → upsert (awaitable directly)
//   .insert()                       → awaitable OR chainable to .select().single()
//   .delete().eq().eq()             → delete then filter (chainable eq)
const { mockFrom, mockUpdate, mockUpsert, mockInsert, mockDelete, mockEq, mockSelect, mockSingle, mockSelectQuery, mockMaybySingle, mockGte, mockGteEq, mockOrder, mockLimit, mockIn } =
  vi.hoisted(() => {
    const mockSingle = vi.fn().mockResolvedValue({
      data: { id: '1', book_id: 'b1', member_id: 'm1', created_at: '' },
      error: null,
    })
    const mockSelect = vi.fn().mockReturnValue({ single: mockSingle })

    const mockMaybySingle = vi.fn().mockResolvedValue({ data: null, error: null })

    // Chain for .select().gte().eq().order()[.limit()] and
    // .select().in().order().limit().maybeSingle() (used by getActiveVoteRound)
    const mockLimit = vi.fn().mockReturnValue({
      maybeSingle: mockMaybySingle,
      then: (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null }).then(resolve, reject),
      catch: (reject: (r: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null }).catch(reject),
    })
    const mockOrder = vi.fn().mockReturnValue({
      limit: mockLimit,
      then: (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null }).then(resolve, reject),
      catch: (reject: (r: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null }).catch(reject),
    })
    const mockGteEq = vi.fn().mockReturnValue({ order: mockOrder })
    const mockGte = vi.fn().mockReturnValue({ eq: mockGteEq })
    const mockIn = vi.fn().mockReturnValue({ order: mockOrder })

    // mockEq chains to itself (for .eq().eq()), is awaitable, and chains to .select()
    // Also supports .in()/.order()/.limit()/.maybeSingle() for complex read queries.
    const mockEq = vi.fn()
    mockEq.mockReturnValue({
      eq: mockEq,
      maybeSingle: mockMaybySingle,
      in: vi.fn().mockReturnValue({
        order: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({ maybeSingle: mockMaybySingle }),
        }),
      }),
      select: mockSelect,
      then: (
        resolve: (value: unknown) => unknown,
        reject?: (reason?: unknown) => unknown
      ) => Promise.resolve({ error: null }).then(resolve, reject),
      catch: (reject: (reason?: unknown) => unknown) =>
        Promise.resolve({ error: null }).catch(reject),
    })

    const mockUpsert = vi.fn().mockReturnValue({
      select: mockSelect,
      then: (
        resolve: (value: unknown) => unknown,
        reject?: (reason?: unknown) => unknown
      ) => Promise.resolve({ error: null }).then(resolve, reject),
      catch: (reject: (reason?: unknown) => unknown) =>
        Promise.resolve({ error: null }).catch(reject),
    })
    const mockDelete = vi.fn().mockReturnValue({ eq: mockEq })
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq })

    // insert() is awaitable AND chainable to .select()
    const mockInsert = vi.fn().mockReturnValue({
      select: mockSelect,
      then: (
        resolve: (value: unknown) => unknown,
        reject?: (reason?: unknown) => unknown
      ) => Promise.resolve({ error: null }).then(resolve, reject),
      catch: (reject: (reason?: unknown) => unknown) =>
        Promise.resolve({ error: null }).catch(reject),
    })

    // mockSelectQuery supports top-level .from().select().eq(), .gte(), and .in() chains
    const mockSelectQuery = vi.fn().mockReturnValue({ eq: mockEq, gte: mockGte, in: mockIn })

    const mockFrom = vi.fn().mockReturnValue({
      update: mockUpdate,
      upsert: mockUpsert,
      insert: mockInsert,
      delete: mockDelete,
      select: mockSelectQuery,
    })

    return { mockFrom, mockUpdate, mockUpsert, mockInsert, mockDelete, mockEq, mockSelect, mockSingle, mockSelectQuery, mockMaybySingle, mockGte, mockGteEq, mockOrder, mockLimit, mockIn }
  })

vi.mock('./supabase', () => ({
  supabase: { from: mockFrom },
}))

import {
  upsertRating,
  suggestBook,
  isAutoHidden,
  upsertPollResponse,
  addBookInterest,
  removeBookInterest,
  markAsRead,
  upsertRsvp,
} from './data'

beforeEach(() => {
  vi.clearAllMocks()
  // Re-apply return values after clearAllMocks() wipes them
  mockSingle.mockResolvedValue({
    data: { id: '1', book_id: 'b1', member_id: 'm1', created_at: '' },
    error: null,
  })
  mockSelect.mockReturnValue({ single: mockSingle })
  mockMaybySingle.mockResolvedValue({ data: null, error: null })
  mockEq.mockReturnValue({
    eq: mockEq,
    maybeSingle: mockMaybySingle,
    in: vi.fn().mockReturnValue({
      order: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({ maybeSingle: mockMaybySingle }),
      }),
    }),
    select: mockSelect,
    then: (
      resolve: (value: unknown) => unknown,
      reject?: (reason?: unknown) => unknown
    ) => Promise.resolve({ error: null }).then(resolve, reject),
    catch: (reject: (reason?: unknown) => unknown) =>
      Promise.resolve({ error: null }).catch(reject),
  })
  mockUpsert.mockReturnValue({
    select: mockSelect,
    then: (
      resolve: (value: unknown) => unknown,
      reject?: (reason?: unknown) => unknown
    ) => Promise.resolve({ error: null }).then(resolve, reject),
    catch: (reject: (reason?: unknown) => unknown) =>
      Promise.resolve({ error: null }).catch(reject),
  })
  mockDelete.mockReturnValue({ eq: mockEq })
  mockUpdate.mockReturnValue({ eq: mockEq })
  mockInsert.mockReturnValue({
    select: mockSelect,
    then: (
      resolve: (value: unknown) => unknown,
      reject?: (reason?: unknown) => unknown
    ) => Promise.resolve({ error: null }).then(resolve, reject),
    catch: (reject: (reason?: unknown) => unknown) =>
      Promise.resolve({ error: null }).catch(reject),
  })
  mockLimit.mockReturnValue({
    maybeSingle: mockMaybySingle,
    then: (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null }).then(resolve, reject),
    catch: (reject: (r: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null }).catch(reject),
  })
  mockOrder.mockReturnValue({
    limit: mockLimit,
    then: (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null }).then(resolve, reject),
    catch: (reject: (r: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null }).catch(reject),
  })
  mockGteEq.mockReturnValue({ order: mockOrder })
  mockGte.mockReturnValue({ eq: mockGteEq })
  mockIn.mockReturnValue({ order: mockOrder })
  mockSelectQuery.mockReturnValue({ eq: mockEq, gte: mockGte, in: mockIn })
  mockFrom.mockReturnValue({
    update: mockUpdate,
    upsert: mockUpsert,
    insert: mockInsert,
    delete: mockDelete,
    select: mockSelectQuery,
  })
})

// ─── upsertRating ─────────────────────────────────────────────────────────────

describe('upsertRating', () => {
  it('upserts into the meeting_ratings table with the correct fields and returns { error: null }', async () => {
    const result = await upsertRating('meeting-1', 'member-1', 4, 'Loved it', false)
    expect(mockFrom).toHaveBeenCalledWith('meeting_ratings')
    expect(mockUpsert).toHaveBeenCalledWith(
      {
        meeting_id: 'meeting-1',
        member_id: 'member-1',
        stars: 4,
        reaction: 'Loved it',
        reaction_is_private: false,
      },
      { onConflict: 'meeting_id,member_id' }
    )
    expect(result).toEqual({ error: null })
  })

  it('supports null stars and reaction', async () => {
    await upsertRating('meeting-1', 'member-1', null, null, true)
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ stars: null, reaction: null, reaction_is_private: true }),
      expect.any(Object)
    )
  })

  it('returns { error } when upsert fails', async () => {
    mockUpsert.mockReturnValueOnce({
      select: mockSelect,
      then: (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) =>
        Promise.resolve({ error: { message: 'db error' } }).then(resolve, reject),
      catch: (reject: (r: unknown) => unknown) =>
        Promise.resolve({ error: { message: 'db error' } }).catch(reject),
    })
    const result = await upsertRating('meeting-1', 'member-1', 4, null, false)
    expect(result.error).toBeTruthy()
  })
})

// ─── suggestBook ──────────────────────────────────────────────────────────────

describe('suggestBook', () => {
  const mockFetch = vi.fn()

  beforeEach(() => {
    global.fetch = mockFetch
    mockFetch.mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue({ book: { id: '1' } }) })
  })

  it('posts to /api/books with the correct body and returns { error: null } on success', async () => {
    const result = await suggestBook({
      title: 'Pachinko',
      author: 'Min Jin Lee',
      note: 'A must-read',
      source: 'NYT',
      description: 'A novel',
      coverUrl: 'https://example.com/cover.jpg',
      isNonfiction: false,
      alreadyRead: true,
      readNote: 'Loved it',
    })
    expect(mockFetch).toHaveBeenCalledWith('/api/books', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        title: 'Pachinko',
        author: 'Min Jin Lee',
        note: 'A must-read',
        source: 'NYT',
        description: 'A novel',
        coverUrl: 'https://example.com/cover.jpg',
        isNonfiction: false,
        alreadyRead: true,
        readNote: 'Loved it',
      }),
    }))
    expect(result).toEqual({ error: null })
  })

  it('returns { error } when the API responds with a non-ok status', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      json: vi.fn().mockResolvedValue({ error: 'Failed to add book' }),
    })
    const result = await suggestBook({ title: 'Pachinko', author: 'Min Jin Lee', note: null, source: null })
    expect(result.error).toBeTruthy()
  })

})

// ─── isAutoHidden ─────────────────────────────────────────────────────────────
// This function silently removes books from the suggestions pool with no UI
// feedback, so regressions are invisible until someone notices a book is gone.
// The extra edge-case coverage here is intentional.

describe('isAutoHidden', () => {
  const old = new Date()
  old.setFullYear(old.getFullYear() - 2)
  const oldDate = old.toISOString()

  const recent = new Date()
  recent.setMonth(recent.getMonth() - 1)
  const recentDate = recent.toISOString()

  const threeInterests = [{ id: 'i1', is_interested: true }, { id: 'i2', is_interested: true }, { id: 'i3', is_interested: true }]
  const twoInterests = [{ id: 'i1', is_interested: true }, { id: 'i2', is_interested: true }]
  const oneInterest = [{ id: 'i1', is_interested: true }]
  const noInterests: { id: string; is_interested?: boolean }[] = []

  it('is not hidden when it has 3+ interests, even if old', () => {
    expect(isAutoHidden({ created_at: oldDate, interests: threeInterests })).toBe(false)
  })

  it('is not hidden when it has 3+ interests and is recent', () => {
    expect(isAutoHidden({ created_at: recentDate, interests: threeInterests })).toBe(false)
  })

  it('is hidden when it has 2 interests and is old', () => {
    expect(isAutoHidden({ created_at: oldDate, interests: twoInterests })).toBe(true)
  })

  it('is hidden when it has 1 interest and is older than 3 months', () => {
    expect(isAutoHidden({ created_at: oldDate, interests: oneInterest })).toBe(true)
  })

  it('is hidden when it has 0 interests and is older than 3 months', () => {
    expect(isAutoHidden({ created_at: oldDate, interests: noInterests })).toBe(true)
  })

  it('is not hidden when it has 1 interest but is recent', () => {
    expect(isAutoHidden({ created_at: recentDate, interests: oneInterest })).toBe(false)
  })

  it('is not hidden when it has 0 interests but is recent', () => {
    expect(isAutoHidden({ created_at: recentDate, interests: noInterests })).toBe(false)
  })

  it('is not hidden when created_at is null', () => {
    expect(isAutoHidden({ created_at: null, interests: noInterests })).toBe(false)
  })

  it('treats missing interests array as zero interests', () => {
    expect(isAutoHidden({ created_at: oldDate })).toBe(true)
  })

  it('is hidden when archived is true, regardless of interest count or age', () => {
    expect(isAutoHidden({ archived: true, created_at: recentDate, interests: twoInterests })).toBe(true)
  })

  it('is not hidden when archived is false and other conditions do not trigger', () => {
    expect(isAutoHidden({ archived: false, created_at: recentDate, interests: noInterests })).toBe(false)
  })

  it('does not count is_interested=false rows toward the threshold', () => {
    const twoRowsButNotInterested = [
      { id: 'i1', is_interested: false },
      { id: 'i2', is_interested: false },
    ]
    expect(isAutoHidden({ created_at: oldDate, interests: twoRowsButNotInterested })).toBe(true)
  })

  it('counts only is_interested=true rows toward the threshold', () => {
    const mixedInterests = [
      { id: 'i1', is_interested: true },
      { id: 'i2', is_interested: false },
    ]
    // Only 1 active interest → old book should be hidden
    expect(isAutoHidden({ created_at: oldDate, interests: mixedInterests })).toBe(true)
  })

  it('is not hidden when 3+ rows have is_interested=true even if some are false', () => {
    const mixedInterests = [
      { id: 'i1', is_interested: true },
      { id: 'i2', is_interested: true },
      { id: 'i3', is_interested: true },
      { id: 'i4', is_interested: false },
    ]
    expect(isAutoHidden({ created_at: oldDate, interests: mixedInterests })).toBe(false)
  })
})


// ─── upsertPollResponse ───────────────────────────────────────────────────────

describe('upsertPollResponse', () => {
  it('upserts into the schedule_poll_responses table with correct fields and returns { error: null }', async () => {
    const result = await upsertPollResponse('poll-1', 'member-1', ['2026-04-04', '2026-04-11'])
    expect(mockFrom).toHaveBeenCalledWith('schedule_poll_responses')
    expect(mockUpsert).toHaveBeenCalledWith(
      { poll_id: 'poll-1', member_id: 'member-1', available_dates: ['2026-04-04', '2026-04-11'] },
      { onConflict: 'poll_id,member_id' }
    )
    expect(result).toEqual({ error: null })
  })

  it('handles an empty dates array', async () => {
    await upsertPollResponse('poll-1', 'member-1', [])
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ available_dates: [] }),
      expect.any(Object)
    )
  })

  it('returns { error } when upsert fails', async () => {
    mockUpsert.mockReturnValueOnce({
      select: mockSelect,
      then: (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) =>
        Promise.resolve({ error: { message: 'db error' } }).then(resolve, reject),
      catch: (reject: (r: unknown) => unknown) =>
        Promise.resolve({ error: { message: 'db error' } }).catch(reject),
    })
    const result = await upsertPollResponse('poll-1', 'member-1', [])
    expect(result.error).toBeTruthy()
  })
})

// ─── addBookInterest ──────────────────────────────────────────────────────────

describe('addBookInterest', () => {
  it('upserts into the book_interests table', async () => {
    await addBookInterest('book-1', 'member-1')
    expect(mockFrom).toHaveBeenCalledWith('book_interests')
    expect(mockUpsert).toHaveBeenCalled()
  })

  it('sends the correct fields with is_interested true and onConflict', async () => {
    await addBookInterest('book-1', 'member-1')
    expect(mockUpsert).toHaveBeenCalledWith(
      { book_id: 'book-1', member_id: 'member-1', is_interested: true },
      { onConflict: 'book_id,member_id' }
    )
  })

  it('selects back with member join', async () => {
    await addBookInterest('book-1', 'member-1')
    expect(mockSelect).toHaveBeenCalledWith('*, member:members(id, name)')
  })


})

// ─── removeBookInterest ───────────────────────────────────────────────────────

describe('removeBookInterest', () => {
  it('updates is_interested to false, filters by ids, deletes when already_read is false, and returns { error: null }', async () => {
    mockSingle.mockResolvedValueOnce({ data: { already_read: false }, error: null })
    const result = await removeBookInterest('book-1', 'member-1')
    expect(mockFrom).toHaveBeenCalledWith('book_interests')
    expect(mockUpdate).toHaveBeenCalledWith({ is_interested: false })
    expect(mockEq).toHaveBeenCalledWith('book_id', 'book-1')
    expect(mockEq).toHaveBeenCalledWith('member_id', 'member-1')
    expect(mockDelete).toHaveBeenCalled()
    expect(result).toEqual({ error: null })
  })

  it('does not delete the row when already_read is true', async () => {
    mockSingle.mockResolvedValueOnce({ data: { already_read: true }, error: null })
    await removeBookInterest('book-1', 'member-1')
    expect(mockDelete).not.toHaveBeenCalled()
  })

  it('returns { error } when the update fails', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'db error' } })
    const result = await removeBookInterest('book-1', 'member-1')
    expect(result.error).toBeTruthy()
  })
})

// ─── markAsRead ───────────────────────────────────────────────────────────────

describe('markAsRead', () => {
  it('upserts into the book_interests table with correct fields and returns { error: null }', async () => {
    const result = await markAsRead('book-1', 'member-1')
    expect(mockFrom).toHaveBeenCalledWith('book_interests')
    expect(mockUpsert).toHaveBeenCalledWith(
      { book_id: 'book-1', member_id: 'member-1', already_read: true, read_note: null },
      { onConflict: 'book_id,member_id' }
    )
    expect(result).toEqual({ error: null })
  })

  it('includes a read note when provided', async () => {
    await markAsRead('book-1', 'member-1', 'Loved it')
    expect(mockUpsert).toHaveBeenCalledWith(
      { book_id: 'book-1', member_id: 'member-1', already_read: true, read_note: 'Loved it' },
      { onConflict: 'book_id,member_id' }
    )
  })

  it('does not include is_interested (preserves existing value on conflict)', async () => {
    await markAsRead('book-1', 'member-1')
    const [payload] = mockUpsert.mock.calls[0] as [Record<string, unknown>]
    expect(payload).not.toHaveProperty('is_interested')
  })

  it('returns { error } when upsert fails', async () => {
    mockUpsert.mockReturnValueOnce({
      select: mockSelect,
      then: (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) =>
        Promise.resolve({ error: { message: 'db error' } }).then(resolve, reject),
      catch: (reject: (r: unknown) => unknown) =>
        Promise.resolve({ error: { message: 'db error' } }).catch(reject),
    })
    const result = await markAsRead('book-1', 'member-1')
    expect(result.error).toBeTruthy()
  })
})

// ─── upsertRsvp ───────────────────────────────────────────────────────────────

describe('upsertRsvp', () => {
  it('upserts into the meeting_rsvps table', async () => {
    await upsertRsvp('meeting-1', 'member-1', 'yes')
    expect(mockFrom).toHaveBeenCalledWith('meeting_rsvps')
  })

  it('sends meeting_id, member_id, and status', async () => {
    await upsertRsvp('meeting-1', 'member-1', 'yes')
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ meeting_id: 'meeting-1', member_id: 'member-1', status: 'yes' }),
      expect.any(Object)
    )
  })

  it('includes an updated_at timestamp', async () => {
    await upsertRsvp('meeting-1', 'member-1', 'no')
    const [payload] = mockUpsert.mock.calls[0] as [Record<string, unknown>]
    expect(payload).toHaveProperty('updated_at')
    expect(typeof payload.updated_at).toBe('string')
  })

  it('uses onConflict meeting_id,member_id', async () => {
    await upsertRsvp('meeting-1', 'member-1', 'yes')
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.any(Object),
      { onConflict: 'meeting_id,member_id' }
    )
  })
})
