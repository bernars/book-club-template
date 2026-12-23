import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DATABASE_UNAVAILABLE } from '@/lib/shared-messages'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockJson, mockMaybeSingle, mockCountEq, mockFrom, mockCreateVoteRound, mockIsAdminRequest } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn()
  const mockCountEq = vi.fn()
  return {
    mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
    mockMaybeSingle,
    mockCountEq,
    mockFrom: vi.fn((table: string) => {
      if (table === 'vote_rounds') {
        return {
          select: () => ({
            in: () => ({
              order: () => ({
                limit: () => ({ maybeSingle: mockMaybeSingle }),
              }),
            }),
          }),
        }
      }
      // ranked_votes count query
      return { select: () => ({ eq: mockCountEq }) }
    }),
    mockCreateVoteRound: vi.fn(),
    mockIsAdminRequest: vi.fn(() => true),
  }
})

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: mockFrom },
}))

vi.mock('@/lib/data-server', () => ({
  createVoteRound: mockCreateVoteRound,
}))

vi.mock('@/lib/admin-auth', () => ({
  isAdminGranted: mockIsAdminRequest,
}))

import { GET } from './route'

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdminRequest.mockReturnValue(true)
  mockMaybeSingle.mockResolvedValue({ data: null, error: null })
  mockCountEq.mockResolvedValue({ count: 0 })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

describe('GET /api/vote-rounds', () => {
  it('returns 401 when not admin, without querying', async () => {
    mockIsAdminRequest.mockReturnValueOnce(false)
    await GET()
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 401 })
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('returns { round: null, voteCount: 0 } when no active round exists', async () => {
    await GET()
    expect(mockJson).toHaveBeenCalledWith({ round: null, voteCount: 0 })
  })

  // The panel shows `error` as-is; a failed read is an outage, not a bare 500 (#245).
  it('answers the admin outage message when the round read fails', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
    await GET()
    expect(mockJson).toHaveBeenCalledWith({ error: DATABASE_UNAVAILABLE.admin, code: 'database_unavailable' }, { status: 503 })
  })

  // A failed count used to show 0 votes, which could lead an admin to close a
  // round thinking nobody had voted.
  it('answers the admin outage message, not 0 votes, when the count fails', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'round-1', status: 'voting', vote_closes_at: '2099-01-01', extended_closes_at: null }, error: null })
    mockCountEq.mockResolvedValueOnce({ count: null, error: { message: 'boom' } })
    await GET()
    expect(mockJson).toHaveBeenCalledWith({ error: DATABASE_UNAVAILABLE.admin, code: 'database_unavailable' }, { status: 503 })
  })

  it('returns an open round with its vote count', async () => {
    const round = {
      id: 'round-1',
      status: 'voting',
      vote_closes_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      extended_closes_at: null,
    }
    mockMaybeSingle.mockResolvedValueOnce({ data: round, error: null })
    mockCountEq.mockResolvedValueOnce({ count: 6 })
    await GET()
    expect(mockJson).toHaveBeenCalledWith({ round, voteCount: 6 })
  })

  // Regression: #132. A round past its close date but not yet closed (stranded)
  // must stay visible to the admin — it's exactly the round they need to close.
  // The old code mirrored the member-facing expiry guard and returned null here,
  // hiding the Close button at the moment it was needed.
  it('returns a voting round whose close date has passed (stranded round stays visible)', async () => {
    const round = {
      id: 'round-1',
      status: 'voting',
      vote_closes_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
      extended_closes_at: null,
    }
    mockMaybeSingle.mockResolvedValueOnce({ data: round, error: null })
    mockCountEq.mockResolvedValueOnce({ count: 8 })
    await GET()
    expect(mockJson).toHaveBeenCalledWith({ round, voteCount: 8 })
  })

  it('returns an extended round whose extended close date has passed', async () => {
    const round = {
      id: 'round-1',
      status: 'extended',
      vote_closes_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
      extended_closes_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    }
    mockMaybeSingle.mockResolvedValueOnce({ data: round, error: null })
    mockCountEq.mockResolvedValueOnce({ count: 4 })
    await GET()
    expect(mockJson).toHaveBeenCalledWith({ round, voteCount: 4 })
  })
})
