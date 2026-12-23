import { describe, it, expect, vi, beforeEach } from 'vitest'

// The caller is the signed-in member, never a memberId in the body (#227), so
// these tests vary the session rather than the request.
const mockGetRequestMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
const sessionMember = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

const { mockJson, mockMaybeSingle, mockUpsertSingle, mockUpsert, mockFrom } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn()
  const mockUpsertSingle = vi.fn()
  const mockUpsert = vi.fn(() => ({ select: () => ({ single: mockUpsertSingle }) }))
  const mockFrom = vi.fn((table: string) => {
    if (table === 'ranked_votes') return { upsert: mockUpsert }
    return { select: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }) }
  })
  return {
    mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
    mockMaybeSingle, mockUpsertSingle, mockUpsert, mockFrom,
  }
})

vi.mock('next/server', () => ({ NextResponse: { json: mockJson } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))

import { POST } from './route'

function makeRequest(body: unknown): Request {
  return { json: vi.fn().mockResolvedValue(body) } as unknown as Request
}
const params = { params: Promise.resolve({ id: 'round-1' }) }
const future = new Date(Date.now() + 86400000).toISOString()
const past = new Date(Date.now() - 86400000).toISOString()
const validBody = { memberId: 'member-1', rank1: 'book-1' }

function round(overrides: Record<string, unknown> = {}) {
  return { id: 'round-1', status: 'voting', vote_closes_at: future, extended_closes_at: null, ...overrides }
}

beforeEach(() => {
  mockGetRequestMember.mockResolvedValue(sessionMember('member-1'))
  vi.clearAllMocks()
  mockMaybeSingle.mockResolvedValue({ data: round(), error: null })
  mockUpsertSingle.mockResolvedValue({ data: { id: 'vote-1' }, error: null })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

describe('POST /api/vote-rounds/[id]/vote — validation', () => {
  it("records the session member's ballot, ignoring a memberId in the body", async () => {
    await POST(makeRequest({ memberId: 'someone-else', rank1: 'book-1' }), params)
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ member_id: 'member-1' }), expect.anything())
  })

  it('returns 400 without a first choice', async () => {
    await POST(makeRequest({ memberId: 'member-1' }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('records the vote while the round is open', async () => {
    await POST(makeRequest(validBody), params)
    expect(mockUpsert).toHaveBeenCalled()
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ vote: expect.anything() }))
  })
})

// Regression: #129 — the deadline was enforced only by hiding the ballot, so a
// stale tab or a direct POST could land a vote that got counted at close.
describe('POST /api/vote-rounds/[id]/vote — the deadline is enforced server-side', () => {
  it('rejects a vote after vote_closes_at has passed', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: round({ vote_closes_at: past }), error: null })
    await POST(makeRequest(validBody), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringMatching(/closed/i), code: 'voting_closed' }), { status: 409 })
    expect(mockUpsert).not.toHaveBeenCalled()
  })

  it('rejects a vote after an extended deadline has passed', async () => {
    mockMaybeSingle.mockResolvedValueOnce({
      data: round({ status: 'extended', vote_closes_at: past, extended_closes_at: past }), error: null,
    })
    await POST(makeRequest(validBody), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 409 })
    expect(mockUpsert).not.toHaveBeenCalled()
  })

  it('accepts a vote before an extended deadline', async () => {
    mockMaybeSingle.mockResolvedValueOnce({
      data: round({ status: 'extended', vote_closes_at: past, extended_closes_at: future }), error: null,
    })
    await POST(makeRequest(validBody), params)
    expect(mockUpsert).toHaveBeenCalled()
  })

  it('rejects a vote once the round is complete', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: round({ status: 'complete' }), error: null })
    await POST(makeRequest(validBody), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 409 })
    expect(mockUpsert).not.toHaveBeenCalled()
  })

  it('returns 404 when the round does not exist', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
    await POST(makeRequest(validBody), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String), code: 'vote_round_not_found' }), { status: 404 })
  })
})
