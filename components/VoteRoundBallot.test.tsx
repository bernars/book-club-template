// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import VoteRoundBallot from './VoteRoundBallot'
import type { VoteRoundNomination, RankedVote } from '@/lib/types'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const mockRefresh = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ refresh: mockRefresh })),
}))

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(() => ({
    memberId: 'member-1',
    memberName: 'Alice',
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })),
}))

vi.mock('@/lib/data', () => ({}))

import { useMember } from '@/lib/MemberContext'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeNomination(bookId: string, title: string): VoteRoundNomination {
  return {
    id: `nom-${bookId}`,
    round_id: 'round-1',
    book_id: bookId,
    interest_count_snapshot: 1,
    book: {
      id: bookId,
      title,
      author: 'Some Author',
      cover_url: null,
      description: null,
      source: null,
      suggested_by: null,
      suggestion_note: null,
      is_nonfiction: false,
      archived: false,
      created_at: '',
    },
  }
}

const NOMS = [makeNomination('book-a', 'Book A'), makeNomination('book-b', 'Book B')]

const defaultProps = {
  roundId: 'round-1',
  nominations: NOMS,
  voteCloseDate: '2026-04-04',
  voteCount: 3,
  totalMembers: 8,
  existingVote: null,
}

const mockFetch = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  mockRefresh.mockReset()
  vi.mocked(useMember).mockReturnValue({
    memberId: 'member-1',
    memberName: 'Alice',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
  global.fetch = mockFetch
  mockFetch.mockResolvedValue({
    ok: true,
    json: vi.fn().mockResolvedValue({ updated: true }),
  })
})

// ── Rendering ─────────────────────────────────────────────────────────────────

describe('VoteRoundBallot — rendering', () => {
  it('renders all nomination titles', () => {
    render(<VoteRoundBallot {...defaultProps} />)
    expect(screen.getByText('Book A')).toBeInTheDocument()
    expect(screen.getByText('Book B')).toBeInTheDocument()
  })
})

// ── Rank selection ────────────────────────────────────────────────────────────

describe('VoteRoundBallot — rank selection', () => {
  it('marks a book as 1st choice when the 1st button is clicked', async () => {
    render(<VoteRoundBallot {...defaultProps} />)
    await userEvent.click(screen.getByRole('button', { name: /Set as 1st choice: Book A/i }))
    expect(
      screen.getByRole('button', { name: /Remove 1st choice: Book A/i })
    ).toHaveAttribute('aria-pressed', 'true')
  })

  it('deselects a book when its already-pressed rank button is clicked again', async () => {
    render(<VoteRoundBallot {...defaultProps} />)
    await userEvent.click(screen.getByRole('button', { name: /Set as 1st choice: Book A/i }))
    await userEvent.click(screen.getByRole('button', { name: /Remove 1st choice: Book A/i }))
    expect(
      screen.getByRole('button', { name: /Set as 1st choice: Book A/i })
    ).toHaveAttribute('aria-pressed', 'false')
  })

  it('moves a book from rank 2 to rank 1 when rank 1 is selected', async () => {
    render(<VoteRoundBallot {...defaultProps} />)
    await userEvent.click(screen.getByRole('button', { name: /Set as 2nd choice: Book A/i }))
    await userEvent.click(screen.getByRole('button', { name: /Set as 1st choice: Book A/i }))
    expect(
      screen.getByRole('button', { name: /Set as 2nd choice: Book A/i })
    ).toHaveAttribute('aria-pressed', 'false')
    expect(
      screen.getByRole('button', { name: /Remove 1st choice: Book A/i })
    ).toHaveAttribute('aria-pressed', 'true')
  })
})

// ── Submit button state ───────────────────────────────────────────────────────

describe('VoteRoundBallot — submit button state', () => {
  it('submit button is disabled when no 1st choice is selected', () => {
    render(<VoteRoundBallot {...defaultProps} />)
    expect(screen.getByRole('button', { name: /Submit my picks/i })).toBeDisabled()
  })

  it('submit button is enabled after a 1st choice is selected', async () => {
    render(<VoteRoundBallot {...defaultProps} />)
    await userEvent.click(screen.getByRole('button', { name: /Set as 1st choice: Book A/i }))
    expect(screen.getByRole('button', { name: /Submit my picks/i })).not.toBeDisabled()
  })
})

// ── Sign-in gate ──────────────────────────────────────────────────────────────

describe('VoteRoundBallot — unauthenticated', () => {
  it('shows a sign-in prompt instead of the ballot when no memberId is set', () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: '',
      memberName: '',
      isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<VoteRoundBallot {...defaultProps} />)
    expect(screen.getByRole('button', { name: /Sign in to vote/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Submit my picks/i })).not.toBeInTheDocument()
  })
})

// ── Submit ────────────────────────────────────────────────────────────────────

describe('VoteRoundBallot — submit', () => {
  it('submits correctly: calls fetch with the right payload, shows success message, and refreshes', async () => {
    render(<VoteRoundBallot {...defaultProps} />)
    await userEvent.click(screen.getByRole('button', { name: /Set as 1st choice: Book A/i }))
    await userEvent.click(screen.getByRole('button', { name: /Submit my picks/i }))
    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/vote-rounds/round-1/vote',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ rank1: 'book-a', rank2: null, rank3: null }),
        })
      )
      expect(screen.getByRole('status')).toHaveTextContent('Your picks are saved.')
      expect(mockRefresh).toHaveBeenCalledOnce()
    })
  })

  it('shows an error message when fetch fails', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, json: vi.fn().mockResolvedValue({}) })
    render(<VoteRoundBallot {...defaultProps} />)
    await userEvent.click(screen.getByRole('button', { name: /Set as 1st choice: Book A/i }))
    await userEvent.click(screen.getByRole('button', { name: /Submit my picks/i }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        "Your picks weren't saved, so you haven't voted yet. Select Submit my picks again."
      )
    })
  })
})

// ── Existing vote ─────────────────────────────────────────────────────────────

describe('VoteRoundBallot — existingVote', () => {
  const existingVote: RankedVote = {
    id: 'vote-1',
    round_id: 'round-1',
    member_id: 'member-1',
    rank_1_book_id: 'book-a',
    rank_2_book_id: null,
    rank_3_book_id: null,
    submitted_at: '',
    updated_at: '',
  }

  it('pre-populates rank 1 from an existing vote', () => {
    render(<VoteRoundBallot {...defaultProps} existingVote={existingVote} />)
    expect(
      screen.getByRole('button', { name: /Remove 1st choice: Book A/i })
    ).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows "Update my picks" button after changing a pick', async () => {
    render(<VoteRoundBallot {...defaultProps} existingVote={existingVote} />)
    // Changing a pick sets submitted=false, revealing the submit button
    await userEvent.click(screen.getByRole('button', { name: /Set as 2nd choice: Book B/i }))
    expect(screen.getByRole('button', { name: /Update my picks/i })).toBeInTheDocument()
  })
})

// A closed round costs a first vote and a changed vote differently (#247).
describe('VoteRoundBallot — voting closed', () => {
  const closed = { ok: false, status: 409, json: vi.fn().mockResolvedValue({ error: 'Voting has closed for this round.', code: 'voting_closed' }) }

  it("tells a first-time voter their picks weren't counted", async () => {
    mockFetch.mockResolvedValueOnce(closed)
    render(<VoteRoundBallot {...defaultProps} />)
    await userEvent.click(screen.getByRole('button', { name: /Set as 1st choice: Book A/i }))
    await userEvent.click(screen.getByRole('button', { name: /Submit my picks/i }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent("Voting has closed, so your picks weren't counted."),
    )
  })

  it('tells someone changing their vote that their earlier picks still count', async () => {
    mockFetch.mockResolvedValueOnce(closed)
    const existingVote = {
      id: 'v1', round_id: 'round-1', member_id: 'member-1', rank_1_book_id: NOMS[0].book_id,
      rank_2_book_id: null, rank_3_book_id: null, submitted_at: '', updated_at: '',
    } as unknown as RankedVote
    render(<VoteRoundBallot {...defaultProps} existingVote={existingVote} />)
    // A saved ballot shows "Your picks are saved." until a pick changes.
    await userEvent.click(screen.getByRole('button', { name: /Set as 2nd choice: Book B/i }))
    await userEvent.click(screen.getByRole('button', { name: /Update my picks/i }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        "Voting has closed, so your changes weren't saved. Your earlier picks still count.",
      ),
    )
  })
})
