import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockEq, mockOrder } = vi.hoisted(() => {
  const mockOrder = vi.fn()
  const mockEq = vi.fn()
  const mockSelect = vi.fn()
  const mockFrom = vi.fn()

  // Shelf read chain: .from().select().eq().order() — awaitable at .order()
  mockOrder.mockResolvedValue({ data: [], error: null })
  mockEq.mockReturnValue({ eq: mockEq, order: mockOrder })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockFrom.mockReturnValue({ select: mockSelect })

  return { mockFrom, mockEq, mockOrder }
})

vi.mock('./supabase', () => ({
  supabase: { from: mockFrom },
}))

import { getShelfForMember } from './data'

const SAMPLE_ENTRY = {
  id: 'entry-1',
  member_id: 'member-1',
  book_id: 'book-1',
  state: 'read' as const,
  rating_tier: 5,
  personal_note: 'Great read',
  is_visible_to_club: true,
  created_at: '2026-03-10T00:00:00Z',
  updated_at: '2026-03-10T00:00:00Z',
  book: { id: 'book-1', title: 'Pachinko', author: 'Min Jin Lee' },
  tags: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  mockOrder.mockResolvedValue({ data: [], error: null })
  mockEq.mockReturnValue({ eq: mockEq, order: mockOrder })
})

// ── getShelfForMember ─────────────────────────────────────────────────────────

describe('getShelfForMember', () => {
  it('returns entries sorted newest first when data is present', async () => {
    mockOrder.mockResolvedValueOnce({ data: [SAMPLE_ENTRY], error: null })
    const result = await getShelfForMember('member-1')
    expect(result).toEqual([SAMPLE_ENTRY])
    expect(mockEq).toHaveBeenCalledWith('member_id', 'member-1')
    expect(mockOrder).toHaveBeenCalledWith('updated_at', { ascending: false })
  })

  it('returns [] when there are no entries', async () => {
    const result = await getShelfForMember('member-1')
    expect(result).toEqual([])
  })

  it('returns [] and logs an error when the query fails', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mockOrder.mockResolvedValueOnce({ data: null, error: { message: 'DB error' } })
    const result = await getShelfForMember('member-1')
    expect(result).toEqual([])
    expect(consoleSpy).toHaveBeenCalled()
    consoleSpy.mockRestore()
  })
})

// ── getShelfForMember({ visibleOnly: true }) ───────────────────────────────────

describe('getShelfForMember with visibleOnly', () => {
  it('filters to is_visible_to_club = true when visibleOnly is set', async () => {
    mockOrder.mockResolvedValueOnce({ data: [SAMPLE_ENTRY], error: null })
    const result = await getShelfForMember('member-1', { visibleOnly: true })
    expect(result).toEqual([SAMPLE_ENTRY])
    expect(mockEq).toHaveBeenCalledWith('is_visible_to_club', true)
  })

  it('returns [] when there are no visible entries', async () => {
    const result = await getShelfForMember('member-1', { visibleOnly: true })
    expect(result).toEqual([])
  })
})

// ── getShelfForMember({ bookId }) ─────────────────────────────────────────────

describe('getShelfForMember with bookId', () => {
  it('filters to the given book_id', async () => {
    mockOrder.mockResolvedValueOnce({ data: [SAMPLE_ENTRY], error: null })
    const result = await getShelfForMember('member-1', { bookId: 'book-1' })
    expect(result).toEqual([SAMPLE_ENTRY])
    expect(mockEq).toHaveBeenCalledWith('book_id', 'book-1')
  })

  it('returns [] when no entry exists for that book', async () => {
    const result = await getShelfForMember('member-1', { bookId: 'book-99' })
    expect(result).toEqual([])
  })
})
