import { describe, it, expect, vi, beforeEach } from 'vitest'

// The caller is the signed-in member, never a memberId in the body (#227), so
// these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockFrom, mockJson, mockIsQuestionsClosed } = vi.hoisted(() => {
  const mockJson = vi.fn((body: unknown, init?: ResponseInit) => ({ body, init }))
  const mockIsQuestionsClosed = vi.fn(() => false)

  // We'll set up the from mock in beforeEach for more control
  const mockFrom = vi.fn()

  return { mockFrom, mockJson, mockIsQuestionsClosed }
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

const params = { params: Promise.resolve({ id: 'q-1' }) }

// Default question data
const questionData = { id: 'q-1', asked_by: 'member-2', meeting: { date: '2026-04-04' } }

// Helper to set up from chain per-call
function setupFromChain({ question = questionData, existingUpvote = null as { id: string } | null, count = 1 as number | null, countError = null as unknown } = {}) {
  mockFrom.mockImplementation((table: string) => {
    if (table === 'discussion_questions') {
      return {
        select: () => ({
          eq: () => ({ maybeSingle: vi.fn().mockResolvedValue({ data: question, error: null }) }),
        }),
      }
    }
    if (table === 'question_upvotes') {
      return {
        select: (fields: string, opts?: { count?: string; head?: boolean }) => {
          if (opts?.head) {
            // count query: .select('*', { count: 'exact', head: true }).eq('question_id', questionId)
            // Only one .eq() call, so resolve directly from it
            return { eq: vi.fn().mockResolvedValue({ count, error: countError }) }
          }
          // existence check
          return {
            eq: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: existingUpvote, error: null }),
              }),
            }),
          }
        },
        delete: () => ({ eq: () => ({ error: null }) }),
        insert: () => ({ error: null }),
      }
    }
    return {}
  })
}

beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  vi.clearAllMocks()
  mockIsQuestionsClosed.mockReturnValue(false)
  mockJson.mockImplementation((body, init) => ({ body, init }))
  setupFromChain()
})

// ── Validation ────────────────────────────────────────────────────────────────

describe('POST /api/questions/[id]/upvote — validation', () => {
  // "Can't upvote your own question" must use the session, or naming someone
  // else in the body would get around it.
  it('blocks upvoting your own question even when the body names another member', async () => {
    setupFromChain({ question: { ...questionData, asked_by: 'member-1' } })
    await POST(makeRequest({ memberId: 'member-2' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('returns 404 when question not found', async () => {
    mockFrom.mockImplementationOnce(() => ({
      select: () => ({
        eq: () => ({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) }),
      }),
    }))
    await POST(makeRequest({ memberId: 'member-1' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 404 })
  })

  it('returns 400 when member tries to upvote own question', async () => {
    setupFromChain({ question: { ...questionData, asked_by: 'member-1' } })
    await POST(makeRequest({ memberId: 'member-1' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('returns 400 when questions are closed', async () => {
    mockIsQuestionsClosed.mockReturnValueOnce(true)
    await POST(makeRequest({ memberId: 'member-1' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })
})

// ── Toggle ────────────────────────────────────────────────────────────────────

describe('POST /api/questions/[id]/upvote — success', () => {
  it('returns upvoted=true and count when adding a new upvote', async () => {
    setupFromChain({ existingUpvote: null, count: 1 })
    await POST(makeRequest({ memberId: 'member-1' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ upvoted: true, upvote_count: 1 }))
  })

  it('returns upvoted=false and count when removing an upvote', async () => {
    setupFromChain({ existingUpvote: { id: 'upvote-1' }, count: 0 })
    await POST(makeRequest({ memberId: 'member-1' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ upvoted: false, upvote_count: 0 }))
  })
})

// The count is read after the upvote is saved, so a failed count isn't a failed
// upvote: answering 503 would say it didn't go through when it did (#245).
describe('POST /api/questions/[id]/upvote — count read fails', () => {
  it('reports the upvote with no count', async () => {
    setupFromChain({ count: null, countError: { message: 'database unreachable' } })
    await POST(makeRequest({}), params)
    expect(mockJson).toHaveBeenCalledWith({ upvoted: true, upvote_count: null })
  })
})
