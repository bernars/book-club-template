// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import MeetingBookSection from './MeetingBookSection'
import { useMember } from '@/lib/MemberContext'
import { getMemberRankedVote } from '@/lib/data'
import type { Meeting, VoteRound, Book } from '@/lib/types'

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

vi.mock('./BookPreview', () => ({
  default: ({ book }: { book: Book }) => <div>{book.title}</div>,
}))

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(),
}))

vi.mock('@/lib/data', () => ({
  getMemberRankedVote: vi.fn(),
}))

function mockMemberCtx(memberId = '') {
  vi.mocked(useMember).mockReturnValue({
    memberId,
    memberName: '',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
}

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-1',
    date: '2026-04-04',
    book_id: null,
    host_id: null,
    start_time: null,
    date_changed_at: null,
    status: 'upcoming',
    discussion_notes: null,
    host_notes: null,
    created_at: '',
    ...overrides,
  }
}

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Pachinko',
    author: 'Min Jin Lee',
    cover_url: null,
    description: null,
    source: null,
    suggested_by: null,
    suggestion_note: null,
    is_nonfiction: false,
    archived: false,
    created_at: '',
    ...overrides,
  }
}

function makeVoteRound(overrides: Partial<VoteRound> = {}): VoteRound {
  return {
    id: 'round-1',
    target_meeting_id: 'meeting-1',
    suggestion_opens_at: null,
    suggestion_closes_at: null,
    vote_opens_at: '',
    vote_closes_at: '',
    extended_closes_at: null,
    status: 'suggesting',
    winner_book_id: null,
    rcv_trace: null,
    created_at: '',
    ...overrides,
  }
}

beforeEach(() => {
  mockMemberCtx()
  vi.mocked(getMemberRankedVote).mockResolvedValue(null)
})

// ── Book assigned ─────────────────────────────────────────────────────────────

describe('MeetingBookSection — book assigned', () => {
  it('shows the book title when a book is assigned', () => {
    render(
      <MeetingBookSection
        meeting={makeMeeting({ book: makeBook() })}
        activeVoteRound={null}
        completedVoteRound={null}
      />
    )
    expect(screen.getByText('Pachinko')).toBeInTheDocument()
  })
})

// ── CTA states ────────────────────────────────────────────────────────────────

describe('MeetingBookSection — vote round CTAs', () => {
  it('shows "Suggest books" CTA during a suggesting round for this meeting', () => {
    render(
      <MeetingBookSection
        meeting={makeMeeting()}
        activeVoteRound={makeVoteRound({ status: 'suggesting' })}
        completedVoteRound={null}
      />
    )
    expect(screen.getByText(/Suggest books/)).toBeInTheDocument()
  })

  it('shows "Vote" CTA during a voting round for this meeting', () => {
    render(
      <MeetingBookSection
        meeting={makeMeeting()}
        activeVoteRound={makeVoteRound({ status: 'voting' })}
        completedVoteRound={null}
      />
    )
    expect(screen.getByText(/Vote on the book/)).toBeInTheDocument()
  })

  it('shows "Vote" CTA during an extended round', () => {
    render(
      <MeetingBookSection
        meeting={makeMeeting()}
        activeVoteRound={makeVoteRound({ status: 'extended' })}
        completedVoteRound={null}
      />
    )
    expect(screen.getByText(/Vote on the book/)).toBeInTheDocument()
  })

  it('shows "Thanks for voting!" when the round is complete and the member voted', async () => {
    mockMemberCtx('member-1')
    vi.mocked(getMemberRankedVote).mockResolvedValue({ id: 'vote-1' } as never)
    render(
      <MeetingBookSection
        meeting={makeMeeting()}
        activeVoteRound={null}
        completedVoteRound={makeVoteRound({ status: 'complete' })}
      />
    )
    await waitFor(() =>
      expect(screen.getByText(/Thanks for voting/)).toBeInTheDocument()
    )
  })

  it('ignores a round that targets a different meeting', () => {
    render(
      <MeetingBookSection
        meeting={makeMeeting()}
        activeVoteRound={makeVoteRound({ status: 'suggesting', target_meeting_id: 'meeting-99' })}
        completedVoteRound={null}
      />
    )
    expect(screen.queryByText(/Suggest books/)).not.toBeInTheDocument()
    expect(screen.getByText('Book TBD')).toBeInTheDocument()
  })
})

// ── Fallback ──────────────────────────────────────────────────────────────────

describe('MeetingBookSection — fallback', () => {
  it('shows "Book TBD" when there is no book and no applicable round', () => {
    render(
      <MeetingBookSection
        meeting={makeMeeting()}
        activeVoteRound={null}
        completedVoteRound={null}
      />
    )
    expect(screen.getByText('Book TBD')).toBeInTheDocument()
  })
})
