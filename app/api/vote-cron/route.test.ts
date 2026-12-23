import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const {
  mockGetActiveVoteRoundServer,
  mockAdvanceVoteRoundToVoting,
  mockExtendVoteRound,
  mockCloseVoteRound,
  mockSendVoteEmailDirect,
  mockVoteCountEq,
  mockLoadVotesNeeded,
} = vi.hoisted(() => ({
  mockGetActiveVoteRoundServer: vi.fn(),
  mockAdvanceVoteRoundToVoting: vi.fn().mockResolvedValue({ ok: true }),
  mockExtendVoteRound: vi.fn().mockResolvedValue({ error: null }),
  mockCloseVoteRound: vi.fn().mockResolvedValue('book-id'),
  mockSendVoteEmailDirect: vi.fn().mockResolvedValue({ ok: true, sent: true, recipients: 8 }),
  mockVoteCountEq: vi.fn().mockResolvedValue({ count: 0 }),
  mockLoadVotesNeeded: vi.fn(),
}))

vi.mock('@/lib/data-server', () => ({
  // The route reads the round through loadActiveVoteRound so it can tell a
  // failed read from "no round open" (#252); these tests drive the round itself.
  loadActiveVoteRound: async (opts: unknown) => ({ round: await mockGetActiveVoteRoundServer(opts), failed: false }),
  advanceVoteRoundToVoting: mockAdvanceVoteRoundToVoting,
  extendVoteRound: mockExtendVoteRound,
  closeVoteRound: mockCloseVoteRound,
  loadVotesNeeded: mockLoadVotesNeeded,
  sendVoteEmailDirect: mockSendVoteEmailDirect,
}))

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: mockVoteCountEq }),
      // The heartbeat write the route now makes right after auth (#105).
      upsert: vi.fn().mockResolvedValue({ error: null }),
    }),
  },
}))

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) =>
      new Response(JSON.stringify(body), {
        status: init?.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  },
}))

import { GET } from './route'

// ── Helpers ───────────────────────────────────────────────────────────────────

const PAST = new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString()      // 2h ago
const FUTURE = new Date(Date.now() + 1000 * 60 * 60 * 72).toISOString()   // 3 days from now
const WITHIN_48H = new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString() // 24h from now

/** Vercel sends CRON_SECRET as an Authorization header, not a query param (#174). */
function makeRequest(secret = 'test-secret') {
  return new Request('http://localhost/api/vote-cron', {
    headers: { authorization: `Bearer ${secret}` },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = 'test-secret'
  mockAdvanceVoteRoundToVoting.mockResolvedValue({ ok: true })
  mockExtendVoteRound.mockResolvedValue({ error: null })
  mockCloseVoteRound.mockResolvedValue('book-id')
  mockSendVoteEmailDirect.mockResolvedValue({ ok: true, sent: true, recipients: 8 })
  mockVoteCountEq.mockResolvedValue({ count: 0 })
  mockLoadVotesNeeded.mockResolvedValue(5)
})

afterEach(() => {
  delete process.env.CRON_SECRET
})

// ── Auth ──────────────────────────────────────────────────────────────────────

describe('GET /api/vote-cron — auth', () => {
  it('returns 401 with a wrong secret', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue(null)
    const res = await GET(makeRequest('wrong'))
    expect(res.status).toBe(401)
  })

  // The secret used to travel in the query string, which is how it ended up
  // committed to vercel.json (#174). It must no longer be accepted there.
  it('returns 401 when the secret is passed as a query parameter', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue(null)
    const res = await GET(new Request('http://localhost/api/vote-cron?secret=test-secret'))
    expect(res.status).toBe(401)
  })

  it('returns 401 when CRON_SECRET is not set', async () => {
    delete process.env.CRON_SECRET
    const res = await GET(makeRequest('test-secret'))
    expect(res.status).toBe(401)
  })
})

// ── No active round ───────────────────────────────────────────────────────────

describe('GET /api/vote-cron — no active round', () => {
  it('returns { noop: true } when there is no active round', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue(null)
    const res = await GET(makeRequest())
    expect(await res.json()).toEqual({ noop: true })
  })
})

// ── status = suggesting ───────────────────────────────────────────────────────

describe('GET /api/vote-cron — status=suggesting', () => {
  it('advances to voting and sends vote_opens when the suggestion window has closed', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({
      id: 'round-1',
      status: 'suggesting',
      suggestion_closes_at: PAST,
      vote_closes_at: FUTURE,
    })
    const res = await GET(makeRequest())
    const body = await res.json()
    expect(mockAdvanceVoteRoundToVoting).toHaveBeenCalledWith('round-1')
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'vote_opens')
    expect(body.actions).toContain('advanced_to_voting')
    expect(body.actions).toContain('sent_vote_opens')
  })

  it('does nothing when the suggestion window is still open', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({
      id: 'round-1',
      status: 'suggesting',
      suggestion_closes_at: FUTURE,
      vote_closes_at: FUTURE,
    })
    const res = await GET(makeRequest())
    const body = await res.json()
    expect(mockAdvanceVoteRoundToVoting).not.toHaveBeenCalled()
    expect(body.actions).toHaveLength(0)
  })

  it('does nothing when there is no suggestion_closes_at', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({
      id: 'round-1',
      status: 'suggesting',
      suggestion_closes_at: null,
      vote_closes_at: FUTURE,
    })
    await GET(makeRequest())
    expect(mockAdvanceVoteRoundToVoting).not.toHaveBeenCalled()
  })
})

// ── status = voting ───────────────────────────────────────────────────────────

describe('GET /api/vote-cron — status=voting', () => {
  it('sends vote_opens catch-up email on every voting run (dedup prevents double-send)', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({
      id: 'round-1',
      status: 'voting',
      vote_closes_at: FUTURE,
      extended_closes_at: null,
    })
    mockVoteCountEq.mockResolvedValue({ count: 7 })
    const res = await GET(makeRequest())
    const body = await res.json()
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'vote_opens')
    expect(body.actions).toContain('sent_vote_opens')
    expect(mockCloseVoteRound).not.toHaveBeenCalled()
    expect(mockExtendVoteRound).not.toHaveBeenCalled()
  })

  it('extends and sends quorum_warning when deadline passed and votes < 5', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({
      id: 'round-1',
      status: 'voting',
      vote_closes_at: PAST,
      extended_closes_at: null,
    })
    mockVoteCountEq.mockResolvedValue({ count: 3 })
    const res = await GET(makeRequest())
    const body = await res.json()
    expect(mockExtendVoteRound).toHaveBeenCalledWith('round-1')
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'vote_opens')
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'quorum_warning')
    expect(body.actions).toContain('extended')
    expect(body.actions).toContain('sent_quorum_warning')
  })

  it('closes and sends winner when deadline passed and votes >= 5', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({
      id: 'round-1',
      status: 'voting',
      vote_closes_at: PAST,
      extended_closes_at: null,
    })
    mockVoteCountEq.mockResolvedValue({ count: 6 })
    const res = await GET(makeRequest())
    const body = await res.json()
    expect(mockCloseVoteRound).toHaveBeenCalledWith('round-1')
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'vote_opens')
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'winner')
    expect(body.actions).toContain('closed')
    expect(body.actions).toContain('sent_winner')
  })

  // A club of four could never reach the old fixed minimum of 5, so every
  // round was extended even when everyone had voted.
  it.each([
    [3, 'closes', true],
    [2, 'extends', false],
  ])('with 3 votes needed and %i cast, %s the round', async (votes, _verb, closes) => {
    mockGetActiveVoteRoundServer.mockResolvedValue({ id: 'round-1', status: 'voting', vote_closes_at: PAST, extended_closes_at: null })
    mockLoadVotesNeeded.mockResolvedValue(3)
    mockVoteCountEq.mockResolvedValue({ count: votes })
    await GET(makeRequest())
    expect(mockCloseVoteRound).toHaveBeenCalledTimes(closes ? 1 : 0)
    expect(mockExtendVoteRound).toHaveBeenCalledTimes(closes ? 0 : 1)
  })

  it('makes no decision when the club size cannot be read', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({ id: 'round-1', status: 'voting', vote_closes_at: PAST, extended_closes_at: null })
    mockLoadVotesNeeded.mockResolvedValue(null)
    mockVoteCountEq.mockResolvedValue({ count: 6 })
    const body = await (await GET(makeRequest())).json()
    expect(mockCloseVoteRound).not.toHaveBeenCalled()
    expect(mockExtendVoteRound).not.toHaveBeenCalled()
    expect(body.actions).toContain('vote_count_failed')
  })

  it('sends quorum_warning when voting is within 48h and votes < 5', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({
      id: 'round-1',
      status: 'voting',
      vote_closes_at: WITHIN_48H,
      extended_closes_at: null,
    })
    mockVoteCountEq.mockResolvedValue({ count: 2 })
    const res = await GET(makeRequest())
    const body = await res.json()
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'vote_opens')
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'quorum_warning')
    expect(body.actions).toContain('sent_quorum_warning')
    expect(mockCloseVoteRound).not.toHaveBeenCalled()
    expect(mockExtendVoteRound).not.toHaveBeenCalled()
  })
})

// ── read and close failures ───────────────────────────────────────────────────

describe('GET /api/vote-cron — failures', () => {
  // A failed count used to read as zero votes, driving the extend/close
  // decision and quorum warnings from a number that wasn't real.
  it.each([
    ['the deadline has passed', PAST],
    ['the deadline is within 48 hours', WITHIN_48H],
  ])('makes no vote-count decision when the count fails and %s', async (_label, closesAt) => {
    mockGetActiveVoteRoundServer.mockResolvedValue({ id: 'round-1', status: 'voting', vote_closes_at: closesAt, extended_closes_at: null })
    mockVoteCountEq.mockResolvedValue({ count: null, error: { message: 'database unreachable' } })
    const body = await (await GET(makeRequest())).json()
    expect(mockExtendVoteRound).not.toHaveBeenCalled()
    expect(mockCloseVoteRound).not.toHaveBeenCalled()
    expect(mockSendVoteEmailDirect).not.toHaveBeenCalledWith('round-1', 'quorum_warning')
    expect(body.actions).toContain('vote_count_failed')
  })

  // The close result used to be ignored, so a failed close still announced a winner.
  it.each([
    ['voting', { status: 'voting', vote_closes_at: PAST, extended_closes_at: null }, 6],
    ['extended', { status: 'extended', vote_closes_at: PAST, extended_closes_at: PAST }, 0],
  ])('sends no winner email when closing the %s round fails', async (_label, round, votes) => {
    mockGetActiveVoteRoundServer.mockResolvedValue({ id: 'round-1', ...round })
    mockVoteCountEq.mockResolvedValue({ count: votes })
    mockCloseVoteRound.mockResolvedValue(null)
    const body = await (await GET(makeRequest())).json()
    expect(mockSendVoteEmailDirect).not.toHaveBeenCalledWith('round-1', 'winner')
    expect(body.actions).toContain('close_failed')
    expect(body.actions).not.toContain('closed')
  })
})

// ── status = extended ─────────────────────────────────────────────────────────

describe('GET /api/vote-cron — status=extended', () => {
  it('closes and sends winner when the extended deadline has passed', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({
      id: 'round-1',
      status: 'extended',
      vote_closes_at: PAST,
      extended_closes_at: PAST,
    })
    const res = await GET(makeRequest())
    const body = await res.json()
    expect(mockCloseVoteRound).toHaveBeenCalledWith('round-1')
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'winner')
    expect(body.actions).toContain('closed')
    expect(body.actions).toContain('sent_winner')
  })

  it('does nothing when the extended deadline is still in the future', async () => {
    mockGetActiveVoteRoundServer.mockResolvedValue({
      id: 'round-1',
      status: 'extended',
      vote_closes_at: PAST,
      extended_closes_at: FUTURE,
    })
    const res = await GET(makeRequest())
    const body = await res.json()
    expect(mockCloseVoteRound).not.toHaveBeenCalled()
    expect(body.actions).toHaveLength(0)
  })
})
