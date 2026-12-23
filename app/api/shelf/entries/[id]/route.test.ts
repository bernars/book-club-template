import { describe, it, expect, vi, beforeEach } from 'vitest'

// The caller is the signed-in member, never a memberId in the body (#227), so
// these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockSelect, mockEq, mockUpdate, mockDelete, mockMaybeSingle, mockSingle, mockJson } =
  vi.hoisted(() => {
    const mockMaybeSingle = vi.fn()
    const mockSingle = vi.fn()
    const mockEq = vi.fn()
    const mockSelect = vi.fn()
    const mockUpdate = vi.fn()
    const mockDelete = vi.fn()
    const mockFrom = vi.fn()
    const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))

    const entryRow = { id: 'entry-1', member_id: 'member-1', book_id: 'book-1', finished_date: null }
    const updatedRow = { id: 'entry-1', member_id: 'member-1', state: 'read', rating_tier: 5, book: {} }

    mockMaybeSingle.mockResolvedValue({ data: entryRow, error: null })
    mockSingle.mockResolvedValue({ data: updatedRow, error: null })
    mockEq.mockReturnValue({
      maybeSingle: mockMaybeSingle,
      single: mockSingle,
      eq: mockEq,
      select: mockSelect,
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve),
    })
    mockSelect.mockReturnValue({ eq: mockEq, single: mockSingle })
    mockUpdate.mockReturnValue({ eq: mockEq })
    mockDelete.mockReturnValue({ eq: mockEq })
    mockFrom.mockReturnValue({ select: mockSelect, update: mockUpdate, delete: mockDelete })

    return { mockFrom, mockSelect, mockEq, mockUpdate, mockDelete, mockMaybeSingle, mockSingle, mockJson }
  })

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

// Mock resolveFinishedDate so tests don't need to wire a meetings Supabase chain
vi.mock('@/lib/data-server', () => ({
  resolveFinishedDate: vi.fn().mockResolvedValue('2024-06-15'),
}))

import { PATCH, DELETE } from './route'
import { resolveFinishedDate } from '@/lib/data-server'

function makeRequest(body: Record<string, unknown>): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'entry-1' }) }

beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  vi.clearAllMocks()
  mockJson.mockImplementation((body, init) => ({ body, init }))
  ;(resolveFinishedDate as ReturnType<typeof vi.fn>).mockResolvedValue('2024-06-15')

  const entryRow = { id: 'entry-1', member_id: 'member-1', book_id: 'book-1', finished_date: null }
  const updatedRow = { id: 'entry-1', member_id: 'member-1', state: 'read', rating_tier: 5, book: {} }
  mockMaybeSingle.mockResolvedValue({ data: entryRow, error: null })
  mockSingle.mockResolvedValue({ data: updatedRow, error: null })
  mockEq.mockReturnValue({
    maybeSingle: mockMaybeSingle,
    single: mockSingle,
    eq: mockEq,
    select: mockSelect,
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve),
  })
  mockSelect.mockReturnValue({ eq: mockEq, single: mockSingle })
  mockUpdate.mockReturnValue({ eq: mockEq })
  mockDelete.mockReturnValue({ eq: mockEq })
  mockFrom.mockReturnValue({ select: mockSelect, update: mockUpdate, delete: mockDelete })
})

// ── PATCH validation ──────────────────────────────────────────────────────────

describe('PATCH /api/shelf/entries/[id] — validation', () => {
  it("updates the session member's own entry without a memberId in the body", async () => {
    await PATCH(makeRequest({ state: 'read' }), params)
    expect(mockUpdate).toHaveBeenCalled()
  })

  it('returns 404 when entry is not found', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    await PATCH(makeRequest({ memberId: 'member-1', state: 'read' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 404 })
  })

  // Ownership must use the session: a body naming the owner proves nothing.
  it('returns 403 when caller is not the entry owner', async () => {
    mockGetRequestMember.mockResolvedValueOnce(sessionMember('other-member'))
    await PATCH(makeRequest({ memberId: 'member-1', state: 'read' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
  })
})

// ── PATCH success ─────────────────────────────────────────────────────────────

describe('PATCH /api/shelf/entries/[id] — success', () => {
  it('returns updated entry and targets shelf_entries table', async () => {
    await PATCH(makeRequest({ memberId: 'member-1', state: 'read', rating_tier: 5 }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ entry: expect.any(Object) }))
    expect(mockFrom).toHaveBeenCalledWith('shelf_entries')
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ state: 'read', rating_tier: 5 }))
  })
})

// ── PATCH finished_date logic ─────────────────────────────────────────────────

describe('PATCH /api/shelf/entries/[id] — finished_date', () => {
  it('auto-computes finished_date when transitioning to read for the first time', async () => {
    // entry.finished_date is null (default mock)
    await PATCH(makeRequest({ memberId: 'member-1', state: 'read' }), params)
    expect(resolveFinishedDate).toHaveBeenCalledWith('book-1')
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ finished_date: '2024-06-15' }))
  })

  it('does not auto-compute finished_date when the entry already has one', async () => {
    mockMaybeSingle.mockResolvedValueOnce({
      data: { id: 'entry-1', member_id: 'member-1', book_id: 'book-1', finished_date: '2023-01-15' },
      error: null,
    })
    await PATCH(makeRequest({ memberId: 'member-1', state: 'read' }), params)
    expect(resolveFinishedDate).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledWith(expect.not.objectContaining({ finished_date: expect.anything() }))
  })

  it('uses an explicit finished_date when provided, overriding auto-compute', async () => {
    await PATCH(makeRequest({ memberId: 'member-1', state: 'read', finished_date: '2024-03-15' }), params)
    expect(resolveFinishedDate).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ finished_date: '2024-03-15' }))
  })

  it('does not set finished_date when state is not read', async () => {
    await PATCH(makeRequest({ memberId: 'member-1', state: 'want_to_read' }), params)
    expect(resolveFinishedDate).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledWith(expect.not.objectContaining({ finished_date: expect.anything() }))
  })
})

// ── DELETE validation ─────────────────────────────────────────────────────────

describe('DELETE /api/shelf/entries/[id] — validation', () => {
  it("deletes the session member's own entry without a memberId in the body", async () => {
    await DELETE(makeRequest({}), params)
    expect(mockDelete).toHaveBeenCalled()
  })

  it('returns 403 when caller is not the entry owner', async () => {
    mockGetRequestMember.mockResolvedValueOnce(sessionMember('other-member'))
    await DELETE(makeRequest({ memberId: 'member-1' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
  })
})

// ── DELETE success ────────────────────────────────────────────────────────────

describe('DELETE /api/shelf/entries/[id] — success', () => {
  it('returns { deleted: true } and deletes from shelf_entries', async () => {
    // mockEq is awaitable (has .then()) so delete().eq() resolves with { error: null }
    await DELETE(makeRequest({ memberId: 'member-1' }), params)
    expect(mockJson).toHaveBeenCalledWith({ deleted: true })
    expect(mockFrom).toHaveBeenCalledWith('shelf_entries')
    expect(mockDelete).toHaveBeenCalled()
  })
})
