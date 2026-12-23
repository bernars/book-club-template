// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import VoteRoundBanner from './VoteRoundBanner'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(() => ({
    memberId: '', memberName: '', isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(), clearMember: vi.fn(),
  })),
}))

vi.mock('@/lib/data', () => ({
  getMemberRankedVote: vi.fn(),
}))

vi.mock('@/lib/utils', () => ({
  formatShortDate: vi.fn((d: string) => d),
}))

import { useMember } from '@/lib/MemberContext'
import { getMemberRankedVote } from '@/lib/data'

const VOTE_ROUND = {
  id: 'round-1',
  status: 'voting' as const,
  vote_closes_at: '2026-03-22T00:00:00Z',
  suggestion_closes_at: null,
  suggestion_opens_at: null,
  vote_opens_at: '2026-03-15T00:00:00Z',
  extended_closes_at: null,
  target_meeting_id: null,
  winner_book_id: null,
  rcv_trace: null,
  created_at: '2026-03-01T00:00:00Z',
}

const SUGGEST_ROUND = {
  ...VOTE_ROUND,
  status: 'suggesting' as const,
  suggestion_opens_at: '2026-03-01T00:00:00Z',
  suggestion_closes_at: '2026-03-14T00:00:00Z',
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getMemberRankedVote).mockResolvedValue(null)
})

// ── Voting banner ─────────────────────────────────────────────────────────────

describe('VoteRoundBanner — voting', () => {
  it('shows full voting banner when not signed in', () => {
    vi.mocked(useMember).mockReturnValue({ memberId: '', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: '', setMember: vi.fn(), clearMember: vi.fn() })
    render(<VoteRoundBanner round={VOTE_ROUND} />)
    expect(screen.getByText(/Time to vote/i)).toBeTruthy()
    expect(screen.getByRole('link', { name: /Vote now/i })).toBeTruthy()
  })

  it('shows full voting banner when signed in but has not voted', async () => {
    vi.mocked(useMember).mockReturnValue({ memberId: 'member-1', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: 'Wren', setMember: vi.fn(), clearMember: vi.fn() })
    vi.mocked(getMemberRankedVote).mockResolvedValue(null)
    render(<VoteRoundBanner round={VOTE_ROUND} />)
    await waitFor(() => {
      expect(screen.getByText(/Time to vote/i)).toBeTruthy()
    })
  })

  it('shows dimmed row with "You\'ve voted" and change link after voting', async () => {
    vi.mocked(useMember).mockReturnValue({ memberId: 'member-1', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: 'Wren', setMember: vi.fn(), clearMember: vi.fn() })
    vi.mocked(getMemberRankedVote).mockResolvedValue({
      id: 'vote-1', round_id: 'round-1', member_id: 'member-1',
      rank_1_book_id: 'book-1', rank_2_book_id: null, rank_3_book_id: null,
      submitted_at: '2026-03-15T12:00:00Z', updated_at: '2026-03-15T12:00:00Z',
    })
    render(<VoteRoundBanner round={VOTE_ROUND} />)
    await waitFor(() => {
      expect(screen.getByText("You've voted")).toBeTruthy()
      expect(screen.getByRole('link', { name: /Change your vote/i })).toBeTruthy()
    })
    expect(screen.queryByText(/Time to vote/i)).toBeNull()
  })
})

// ── Suggesting banner ─────────────────────────────────────────────────────────

describe('VoteRoundBanner — suggesting', () => {
  it('shows full suggesting banner when not signed in', () => {
    vi.mocked(useMember).mockReturnValue({ memberId: '', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: '', setMember: vi.fn(), clearMember: vi.fn() })
    render(<VoteRoundBanner round={SUGGEST_ROUND} />)
    expect(screen.getByText(/Help us pick/i)).toBeTruthy()
    expect(screen.getByRole('link', { name: /Browse books/i })).toBeTruthy()
  })

  it('always shows full suggesting banner when signed in', async () => {
    vi.mocked(useMember).mockReturnValue({ memberId: 'member-1', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: 'Wren', setMember: vi.fn(), clearMember: vi.fn() })
    render(<VoteRoundBanner round={SUGGEST_ROUND} />)
    await waitFor(() => {
      expect(screen.getByText(/Help us pick/i)).toBeTruthy()
      expect(screen.getByRole('link', { name: /Browse books/i })).toBeTruthy()
    })
    expect(screen.queryByText(/You've weighed in/i)).toBeNull()
  })
})
