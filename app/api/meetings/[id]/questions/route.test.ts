import { describe, it, expect, vi, beforeEach } from 'vitest'

// The caller is the signed-in member, never a memberId in the body (#227), so
// these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockSelect, mockEq, mockMaybeSingle, mockInsert, mockSingle, mockJson, mockIsQuestionsClosed } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn()
  const mockSingle = vi.fn()
  const mockEq = vi.fn()
  const mockInsert = vi.fn()
  const mockSelect = vi.fn()
  const mockFrom = vi.fn()
  const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))
  const mockIsQuestionsClosed = vi.fn(() => false)

  // Default chain: from → select → eq → maybeSingle
  mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', date: '2026-04-04' }, error: null })
  mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle, single: mockSingle })
  mockSelect.mockReturnValue({ eq: mockEq, single: mockSingle })
  mockSingle.mockResolvedValue({ data: { id: 'q-1', meeting_id: 'meeting-1', question_text: 'A question?', asked_by: 'member-1', created_at: '2026-04-04T12:00:00Z' }, error: null })
  mockInsert.mockReturnValue({ select: mockSelect })
  mockFrom.mockReturnValue({ select: mockSelect, insert: mockInsert })

  return { mockFrom, mockSelect, mockEq, mockMaybeSingle, mockInsert, mockSingle, mockJson, mockIsQuestionsClosed }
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

import { POST } from './route'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeRequest(body: Record<string, unknown>): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'meeting-1' }) }

beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  vi.clearAllMocks()
  mockIsQuestionsClosed.mockReturnValue(false)
  mockMaybeSingle.mockResolvedValue({ data: { id: 'meeting-1', date: '2026-04-04' }, error: null })
  mockEq.mockReturnValue({ maybeSingle: mockMaybeSingle, single: mockSingle })
  mockSelect.mockReturnValue({ eq: mockEq, single: mockSingle })
  mockSingle.mockResolvedValue({ data: { id: 'q-1', meeting_id: 'meeting-1', question_text: 'A question?', asked_by: 'member-1', created_at: '2026-04-04T12:00:00Z' }, error: null })
  mockInsert.mockReturnValue({ select: mockSelect })
  mockFrom.mockReturnValue({ select: mockSelect, insert: mockInsert })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

// ── Validation ────────────────────────────────────────────────────────────────

describe('POST /api/meetings/[id]/questions — validation', () => {
  it('records the session member as the author, ignoring a memberId in the body', async () => {
    await POST(makeRequest({ memberId: 'someone-else', questionText: 'A question?' }), params)
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ asked_by: 'member-1' }))
  })

  it('returns 400 when questionText is missing', async () => {
    await POST(makeRequest({ memberId: 'member-1' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('returns 400 when questionText is whitespace only', async () => {
    await POST(makeRequest({ memberId: 'member-1', questionText: '   ' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('returns 404 when meeting is not found', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    await POST(makeRequest({ memberId: 'member-1', questionText: 'A question?' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 404 })
  })

  it('returns 400 when questions are closed', async () => {
    mockIsQuestionsClosed.mockReturnValueOnce(true)
    await POST(makeRequest({ memberId: 'member-1', questionText: 'A question?' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })
})

// ── Database errors ───────────────────────────────────────────────────────────

describe('POST /api/meetings/[id]/questions — database errors', () => {
  it('returns 500 when insert fails', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'db failure' } })
    await POST(makeRequest({ memberId: 'member-1', questionText: 'A question?' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 500 })
  })
})

// ── Success ───────────────────────────────────────────────────────────────────

describe('POST /api/meetings/[id]/questions — success', () => {
  it('returns the new question, trims whitespace, and inserts into discussion_questions', async () => {
    await POST(makeRequest({ memberId: 'member-1', questionText: '  A question?  ' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ question: expect.any(Object) }))
    const insertArgs = mockInsert.mock.calls[0][0] as { question_text: string }
    expect(insertArgs.question_text).toBe('A question?')
    expect(mockFrom).toHaveBeenCalledWith('discussion_questions')
  })
})
