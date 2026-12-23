import { describe, it, expect, vi, beforeEach } from 'vitest'

// The caller is the signed-in member, never a memberId in the body (#227), so
// these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

// ── Mocks (all hoisted so they're available inside vi.mock factories) ─────────

const { mockFrom, mockUpdate, mockEq, mockJson } = vi.hoisted(() => {
  const mockEq = vi.fn().mockResolvedValue({ error: null })
  const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq })
  const mockFrom = vi.fn().mockReturnValue({ update: mockUpdate })
  const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))
  return { mockFrom, mockUpdate, mockEq, mockJson }
})

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

import { PATCH } from './route'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeRequest(body: Record<string, unknown>): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'book-123' }) }

beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  vi.clearAllMocks()
  mockEq.mockResolvedValue({ error: null })
  mockUpdate.mockReturnValue({ eq: mockEq })
  mockFrom.mockReturnValue({ update: mockUpdate })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

// ── Whitelist ─────────────────────────────────────────────────────────────────

describe('PATCH /api/books/[id] — whitelist', () => {
  it('passes all whitelisted fields through to the update', async () => {
    await PATCH(makeRequest({
      description: 'A great book',
      is_nonfiction: true,
      cover_url: 'https://example.com/cover.jpg',
      suggestion_note: 'You will love this',
      source: 'NYT Book Review',
    }), params)
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({
      description: 'A great book',
      is_nonfiction: true,
      cover_url: 'https://example.com/cover.jpg',
      suggestion_note: 'You will love this',
      source: 'NYT Book Review',
    }))
  })

  it('strips unknown fields', async () => {
    await PATCH(makeRequest({ description: 'ok', title: 'Injected title', suggested_by: 'hacker' }), params)
    const [updates] = mockUpdate.mock.calls[0] as [Record<string, unknown>]
    expect(updates).not.toHaveProperty('title')
    expect(updates).not.toHaveProperty('suggested_by')
  })

  it('coerces null description to null (not undefined)', async () => {
    await PATCH(makeRequest({ description: null }), params)
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ description: null }))
  })

  it('coerces null suggestion_note to null', async () => {
    await PATCH(makeRequest({ suggestion_note: null }), params)
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ suggestion_note: null }))
  })
})

// ── Validation ────────────────────────────────────────────────────────────────

describe('PATCH /api/books/[id] — validation', () => {
  it('returns 400 when body has no recognised fields', async () => {
    await PATCH(makeRequest({ title: 'Ignored' }), params)
    expect(mockJson).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.any(String) }),
      { status: 400 }
    )
  })

  it('does not call Supabase when body has no recognised fields', async () => {
    await PATCH(makeRequest({ title: 'Ignored' }), params)
    expect(mockUpdate).not.toHaveBeenCalled()
  })
})

// ── Database errors ───────────────────────────────────────────────────────────

describe('PATCH /api/books/[id] — database errors', () => {
  it('returns 500 when Supabase returns an error', async () => {
    mockEq.mockResolvedValueOnce({ error: { message: 'db failure' } })
    await PATCH(makeRequest({ description: 'hello' }), params)
    expect(mockJson).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.any(String) }),
      { status: 500 }
    )
  })
})

// ── Success ───────────────────────────────────────────────────────────────────

describe('PATCH /api/books/[id] — success', () => {
  it('returns { updated: true }, targets the books table, and filters by book id', async () => {
    await PATCH(makeRequest({ description: 'hello' }), params)
    expect(mockJson).toHaveBeenCalledWith({ updated: true })
    expect(mockFrom).toHaveBeenCalledWith('books')
    expect(mockEq).toHaveBeenCalledWith('id', 'book-123')
  })
})
