import { describe, it, expect, vi, beforeEach } from 'vitest'

// The vote job records whether its run had errors, so Setup checks can say
// "ran, but part of the run failed" (#252).

const { mockRecord, mockLoad, mockAdvance, mockSendEmail } = vi.hoisted(() => ({
  mockRecord: vi.fn<(job: string, status?: string) => Promise<{ error: null }>>(async () => ({ error: null })),
  mockLoad: vi.fn(),
  mockAdvance: vi.fn(),
  mockSendEmail: vi.fn(),
}))

vi.mock('@/lib/cron-auth', () => ({ isCronRequest: () => true }))
vi.mock('@/lib/setup-checks', () => ({ recordCronRun: mockRecord }))
vi.mock('@/lib/data-server', () => ({
  loadActiveVoteRound: mockLoad,
  advanceVoteRoundToVoting: mockAdvance,
  extendVoteRound: vi.fn(),
  closeVoteRound: vi.fn(),
  loadVotesNeeded: vi.fn(async () => 5),
  sendVoteEmailDirect: mockSendEmail,
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => ({ select: () => ({ eq: () => Promise.resolve({ count: 3, error: null }) }) }) },
}))

import { GET } from './route'

const req = () => new Request('http://localhost/api/vote-cron', { headers: { authorization: 'Bearer x' } })
const lastStatus = () => mockRecord.mock.calls.at(-1)
const suggestingRound = {
  id: 'r-1',
  status: 'suggesting',
  suggestion_closes_at: new Date(Date.now() - 3600e3).toISOString(),
}

beforeEach(() => {
  vi.clearAllMocks()
  mockLoad.mockResolvedValue({ round: suggestingRound, failed: false })
  mockAdvance.mockResolvedValue({ ok: true })
  mockSendEmail.mockResolvedValue({ ok: true, sent: true })
})

describe('GET /api/vote-cron — run status', () => {
  it('records a clean run as ok', async () => {
    await GET(req())
    expect(lastStatus()).toEqual(['vote_cron', 'ok'])
  })

  it('records a quiet day with no open round as ok', async () => {
    mockLoad.mockResolvedValue({ round: null, failed: false })
    await GET(req())
    expect(lastStatus()).toEqual(['vote_cron', 'ok'])
  })

  it.each([
    ['the round could not be read', () => mockLoad.mockResolvedValue({ round: null, failed: true })],
    ['the round could not advance to voting', () => mockAdvance.mockResolvedValue({ ok: false, error: 'boom' })],
    ['the voting email failed', () => mockSendEmail.mockResolvedValue({ ok: false, error: 'boom' })],
  ])('records an error when %s', async (_label, fail) => {
    fail()
    await GET(req())
    expect(lastStatus()).toEqual(['vote_cron', 'error'])
  })
})
