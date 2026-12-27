import { describe, it, expect, vi, beforeEach } from 'vitest'

// The caller is the signed-in member, never a memberId in the body (#227), so
// these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockSelect, mockEq, mockUpdate, mockDelete, mockMaybeSingle, mockSingle, mockJson, mockIsQuestionsClosed, mockIsAdminRequest } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn()
  const mockSingle = vi.fn()
  const mockEq = vi.fn()
  const mockUpdate = vi.fn()
  const mockDelete = vi.fn()
  const mockSelect = vi.fn()
  const mockFrom = vi.fn()
  const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))
  const mockIsQuestionsClosed = vi.fn(() => false)
  const mockIsAdminRequest = vi.fn(() => true)

  const questionData = {
    id: 'q-1',
    asked_by: 'member-1',
    meeting: { date: '2026-04-04' },
  }

  mockMaybeSingle.mockResolvedValue({ data: questionData, error: null })
  mockSingle.mockResolvedValue({ data: { id: 'q-1', meeting_id: 'meeting-1', question_text: 'Updated?', asked_by: 'member-1', created_at: '2026-04-04T12:00:00Z' }, error: null })
  mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle, single: mockSingle, eq: mockEq })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockUpdate.mockReturnValue({ eq: mockEq })
  mockDelete.mockReturnValue({ eq: mockEq })
  mockFrom.mockReturnValue({ select: mockSelect, update: mockUpdate, delete: mockDelete })

  return { mockFrom, mockSelect, mockEq, mockUpdate, mockDelete, mockMaybeSingle, mockSingle, mockJson, mockIsQuestionsClosed, mockIsAdminRequest }
})

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

vi.mock('@/lib/data-server', () => ({ getClubToday: async () => '2026-04-04' }))
vi.mock('@/lib/utils', () => ({
  isQuestionsClosed: mockIsQuestionsClosed,
}))

vi.mock('@/lib/admin-auth', () => ({
  isAdminGranted: mockIsAdminRequest,
}))

import { PATCH, DELETE } from './route'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeRequest(body: Record<string, unknown> = {}, headers: Record<string, string> = {}): Request {
  return {
    json: vi.fn().mockResolvedValue(body),
    headers: { get: (key: string) => headers[key] ?? null },
  } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'q-1' }) }

beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  vi.clearAllMocks()
  mockIsQuestionsClosed.mockReturnValue(false)
  mockIsAdminRequest.mockReturnValue(true)
  const questionData = { id: 'q-1', asked_by: 'member-1', meeting: { date: '2026-04-04' } }
  mockMaybeSingle.mockResolvedValue({ data: questionData, error: null })
  mockSingle.mockResolvedValue({ data: { id: 'q-1', meeting_id: 'meeting-1', question_text: 'Updated?', asked_by: 'member-1', created_at: '2026-04-04T12:00:00Z' }, error: null })
  // update chain: update().eq().select().single() — so mockEq must expose select
  mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle, single: mockSingle, eq: mockEq, select: mockSelect })
  mockSelect.mockReturnValue({ eq: mockEq, single: mockSingle })
  mockUpdate.mockReturnValue({ eq: mockEq })
  mockDelete.mockReturnValue({ eq: mockEq })
  mockFrom.mockReturnValue({ select: mockSelect, update: mockUpdate, delete: mockDelete })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

// ── PATCH validation ──────────────────────────────────────────────────────────

describe('PATCH /api/questions/[id] — validation', () => {
  // The author check must use the session: a body naming the author proves nothing.
  it('returns 403 for a non-author even when the body names the author', async () => {
    mockGetRequestMember.mockResolvedValueOnce(sessionMember('other-member'))
    await PATCH(makeRequest({ memberId: 'member-1', questionText: 'Updated?' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
  })

  it('returns 400 when questionText is empty', async () => {
    await PATCH(makeRequest({ memberId: 'member-1', questionText: '' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('returns 404 when question not found', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    await PATCH(makeRequest({ memberId: 'member-1', questionText: 'Updated?' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 404 })
  })

  it('returns 403 when non-author tries to edit', async () => {
    mockGetRequestMember.mockResolvedValueOnce(sessionMember('other-member'))
    await PATCH(makeRequest({ questionText: 'Updated?' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 403 })
  })

  it('returns 400 when questions are closed', async () => {
    mockIsQuestionsClosed.mockReturnValueOnce(true)
    await PATCH(makeRequest({ memberId: 'member-1', questionText: 'Updated?' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })
})

// ── PATCH success ─────────────────────────────────────────────────────────────

describe('PATCH /api/questions/[id] — success', () => {
  it('returns the updated question and trims whitespace from questionText', async () => {
    await PATCH(makeRequest({ memberId: 'member-1', questionText: '  Updated?  ' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ question: expect.any(Object) }))
    const updateArgs = mockUpdate.mock.calls[0][0] as { question_text: string }
    expect(updateArgs.question_text).toBe('Updated?')
  })
})

// ── DELETE validation ─────────────────────────────────────────────────────────

describe('DELETE /api/questions/[id] — auth', () => {
  it('returns 401 when not admin', async () => {
    mockIsAdminRequest.mockReturnValueOnce(false)
    await DELETE(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 401 })
  })
})

// ── DELETE success ────────────────────────────────────────────────────────────

describe('DELETE /api/questions/[id] — success', () => {
  it('returns { deleted: true } and targets the discussion_questions table', async () => {
    mockEq.mockReturnValueOnce({ error: null })
    await DELETE(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith({ deleted: true })
    expect(mockFrom).toHaveBeenCalledWith('discussion_questions')
  })
})
