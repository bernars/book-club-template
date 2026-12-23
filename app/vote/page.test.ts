import { describe, it, expect, vi, beforeEach } from 'vitest'

// The vote page preloads the viewer's existing ballot. It used to take the
// member from a `bbc_member` cookie, which the visitor's own browser supplies,
// so anyone could read any member's ballot before voting closed (#232). The
// member must come from the session.

const mocks = vi.hoisted(() => ({
  cookieValue: { current: undefined as string | undefined },
  getRequestMember: vi.fn(),
  getMemberRankedVoteServer: vi.fn(),
  activeRound: {
    current: { round: null, failed: false } as { round: unknown; failed: boolean },
  },
}))

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name === 'bbc_member' && mocks.cookieValue.current ? { value: mocks.cookieValue.current } : undefined),
  }),
}))
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mocks.getRequestMember }))
const OPEN_ROUND = { id: 'round-1', status: 'voting', vote_closes_at: '2099-01-01', extended_closes_at: null, nominations: [] }

vi.mock('@/lib/data-server', () => ({
  loadActiveVoteRound: async () => mocks.activeRound.current,
  getVoteRoundVoteCountServer: async () => 0,
  getMembersServer: async () => [],
  getMemberRankedVoteServer: mocks.getMemberRankedVoteServer,
}))
vi.mock('@/components/VoteRoundBallot', () => ({ default: () => null }))
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: unknown }) => createElement('a', { href }, children as never),
}))

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import VotePage from './page'
import { VOTE_UNAVAILABLE } from '@/lib/shared-messages'

const member = (id: string) => ({ id, name: 'Member', email: '', is_active: true, is_admin: false, auth_user_id: 'auth', created_at: '' })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.cookieValue.current = undefined
  mocks.getRequestMember.mockResolvedValue(null)
  mocks.getMemberRankedVoteServer.mockResolvedValue(null)
  mocks.activeRound.current = { round: OPEN_ROUND, failed: false }
})

describe('VotePage ballot preload', () => {
  it("doesn't load a ballot named by a bbc_member cookie", async () => {
    mocks.cookieValue.current = encodeURIComponent(JSON.stringify({ id: 'someone-else' }))
    await VotePage()
    expect(mocks.getMemberRankedVoteServer).not.toHaveBeenCalled()
  })

  it("loads the signed-in member's own ballot", async () => {
    mocks.getRequestMember.mockResolvedValue(member('me'))
    mocks.cookieValue.current = encodeURIComponent(JSON.stringify({ id: 'someone-else' }))
    await VotePage()
    expect(mocks.getMemberRankedVoteServer).toHaveBeenCalledWith('round-1', 'me')
  })

  it('still renders when the member lookup fails', async () => {
    mocks.getRequestMember.mockRejectedValue(new Error('down'))
    await expect(VotePage()).resolves.toBeTruthy()
    expect(mocks.getMemberRankedVoteServer).not.toHaveBeenCalled()
  })
})

// A failed read used to show "No vote is currently open", which could stop a
// member voting in a round that's actually open (#245).
describe('VotePage when the round read fails', () => {
  it('says there may be a vote open, without the browse link', async () => {
    mocks.activeRound.current = { round: null, failed: true }
    const html = renderToStaticMarkup(await VotePage())
    expect(html).toContain(VOTE_UNAVAILABLE.replace(/'/g, '&#x27;'))
    expect(html).not.toContain('No vote is currently open')
    expect(html).not.toContain('Browse suggestions')
  })

  it('still says no vote is open, with the browse link, when there genuinely is none', async () => {
    mocks.activeRound.current = { round: null, failed: false }
    const html = renderToStaticMarkup(await VotePage())
    expect(html).toContain('No vote is currently open')
    expect(html).toContain('Browse suggestions')
  })
})
