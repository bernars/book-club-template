// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BookClubContext from './BookClubContext'
import { getDiscussionQuestions, getMemberRankedVote } from '@/lib/data'
import type { Book, Meeting, DiscussionQuestion, RankedVote, MeetingRating, ClubStatus } from '@/lib/types'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn() })),
}))

// The interest button has its own tests; stub it so the pool card's job —
// rendering it with the book's interests — is what we assert here.
vi.mock('./BookInterestButton', () => ({
  default: ({ bookId, initialInterests }: { bookId: string; initialInterests: unknown[] }) => (
    <div data-testid="interest-button" data-book={bookId} data-count={initialInterests.length} />
  ),
}))

vi.mock('@/lib/data', () => ({
  getDiscussionQuestions: vi.fn().mockResolvedValue([]),
  getMemberRankedVote: vi.fn().mockResolvedValue(null),
}))

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'North Woods',
    author: 'Daniel Mason',
    cover_url: null,
    description: null,
    source: null,
    suggested_by: null,
    suggestion_note: null,
    is_nonfiction: false,
    archived: false,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

// A meeting date far enough in the future that the question window is open.
function makeUpcomingMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-up',
    date: '2099-03-14',
    book_id: 'book-1',
    host_id: 'member-h',
    start_time: null,
    date_changed_at: null,
    status: 'upcoming',
    discussion_notes: null,
    host_notes: null,
    created_at: '2026-01-01T00:00:00Z',
    book: makeBook(),
    host: { id: 'member-h', name: 'Nora K' } as Meeting['host'],
    ...overrides,
  }
}

function makePastMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-past',
    date: '2026-03-01',
    book_id: 'book-1',
    host_id: null,
    start_time: null,
    date_changed_at: null,
    status: 'completed',
    discussion_notes: null,
    host_notes: null,
    created_at: '2026-03-01T00:00:00Z',
    book: makeBook(),
    ...overrides,
  }
}

function makeQuestion(overrides: Partial<DiscussionQuestion> = {}): DiscussionQuestion {
  return {
    id: 'q1',
    meeting_id: 'meeting-up',
    question_text: 'What does the house want?',
    asked_by: 'member-2',
    created_at: '2026-02-01T00:00:00Z',
    asker_name: 'Carmen D',
    upvote_count: 0,
    upvoted_by_me: false,
    ...overrides,
  }
}

function makeRating(stars: number | null, id: string): MeetingRating {
  return {
    id,
    meeting_id: 'meeting-past',
    member_id: `m-${id}`,
    stars,
    reaction: null,
    reaction_is_private: false,
    created_at: '2026-03-02T00:00:00Z',
  }
}

const BASE = {
  book: makeBook(),
  memberId: 'member-1' as string | null,
  clubStatus: undefined as ClubStatus | undefined,
  upcomingMeeting: null as Meeting | null,
  pastMeeting: null as Meeting | null,
  activeVoteRoundId: null as string | null,
}

const CURRENT_PICK: ClubStatus = { type: 'current-pick' }
const selection = (date: string): ClubStatus => ({ type: 'club-selection', date })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getDiscussionQuestions).mockResolvedValue([])
  vi.mocked(getMemberRankedVote).mockResolvedValue(null)
})

// ── No club association ─────────────────────────────────────────────────────

describe('BookClubContext — no club association', () => {
  it('offers to suggest the book when signed in and no association exists', () => {
    render(<BookClubContext {...BASE} />)
    expect(
      screen.getByRole('button', { name: /Suggest this book for book club/i })
    ).toBeInTheDocument()
  })

  it('renders nothing when not signed in and no association exists', () => {
    const { container } = render(<BookClubContext {...BASE} memberId={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})

// ── In the suggestion pool ──────────────────────────────────────────────────

describe('BookClubContext — suggestion pool', () => {
  it('shows the pool label, suggester, interest button, and a quiet suggestions link', () => {
    const book = makeBook({
      suggested_by_member: { id: 'member-3', name: 'Maya L' } as Book['suggested_by_member'],
      interests: [{ id: 'i1' }, { id: 'i2' }] as Book['interests'],
    })
    render(<BookClubContext {...BASE} book={book} clubStatus={{ type: 'in-pool' }} />)

    expect(screen.getByText('In the suggestion pool')).toBeInTheDocument()

    const suggester = screen.getByRole('link', { name: 'Maya L' })
    expect(suggester).toHaveAttribute('href', '/members/member-3')

    const button = screen.getByTestId('interest-button')
    expect(button).toHaveAttribute('data-count', '2')

    expect(screen.getByRole('link', { name: /See all suggestions/i })).toHaveAttribute(
      'href',
      '/books?tab=club'
    )
  })

  it('passes an empty interest list to the button when the book has none', () => {
    render(<BookClubContext {...BASE} clubStatus={{ type: 'in-pool' }} />)
    expect(screen.getByTestId('interest-button')).toHaveAttribute('data-count', '0')
  })
})

// ── Current pick ──────────────────────────────────────────────────────────────

describe('BookClubContext — current pick', () => {
  it('labels it the current club pick, with the date, linked host, and meeting link', async () => {
    render(<BookClubContext {...BASE} clubStatus={CURRENT_PICK} upcomingMeeting={makeUpcomingMeeting()} />)

    expect(screen.getByText('Current club pick')).toBeInTheDocument()
    expect(screen.getByText(/March 14/)).toBeInTheDocument()
    const host = screen.getByRole('link', { name: 'Nora K' })
    expect(host).toHaveAttribute('href', '/members/member-h')
    expect(screen.getByRole('link', { name: /See meeting details/i })).toHaveAttribute(
      'href',
      '/meetings/meeting-up'
    )
    await waitFor(() => expect(getDiscussionQuestions).toHaveBeenCalledWith('meeting-up', 'member-1'))
  })

  it('lists questions with attribution and the total count', async () => {
    vi.mocked(getDiscussionQuestions).mockResolvedValue([
      makeQuestion({ id: 'q1', question_text: 'Is this a ghost story?', asker_name: 'Tess B' }),
    ])
    render(<BookClubContext {...BASE} clubStatus={CURRENT_PICK} upcomingMeeting={makeUpcomingMeeting()} />)

    await waitFor(() => {
      expect(screen.getByText(/Is this a ghost story\?/)).toBeInTheDocument()
      expect(screen.getByText(/Tess B/)).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: /Discussion questions \(1\)/i })).toBeInTheDocument()
    })
  })

  it('caps the list at three and links the rest to the meeting page', async () => {
    vi.mocked(getDiscussionQuestions).mockResolvedValue(
      [1, 2, 3, 4, 5].map(n => makeQuestion({ id: `q${n}`, question_text: `Question ${n}` }))
    )
    render(<BookClubContext {...BASE} clubStatus={CURRENT_PICK} upcomingMeeting={makeUpcomingMeeting()} />)

    await waitFor(() => {
      expect(screen.getByText('Question 1', { exact: false })).toBeInTheDocument()
    })
    expect(screen.queryByText('Question 4', { exact: false })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Discussion questions \(5\)/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /\+2 more on the meeting page/i })).toHaveAttribute(
      'href',
      '/meetings/meeting-up'
    )
  })

  it('lets a signed-in member add a question through the meeting questions API', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ question: {} }) })
    global.fetch = fetchMock as unknown as typeof fetch

    render(<BookClubContext {...BASE} clubStatus={CURRENT_PICK} upcomingMeeting={makeUpcomingMeeting()} />)

    const openBtn = await screen.findByRole('button', { name: /Add a discussion question for North Woods/i })
    await userEvent.click(openBtn)

    const textarea = screen.getByLabelText(/Your discussion question/i)
    await userEvent.type(textarea, 'Which era felt most alive?')
    await userEvent.click(screen.getByRole('button', { name: /Add question/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/meetings/meeting-up/questions',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ questionText: 'Which era felt most alive?' }),
        })
      )
    })
  })

  it('does not show the add-question control when signed out', async () => {
    render(<BookClubContext {...BASE} memberId={null} clubStatus={CURRENT_PICK} upcomingMeeting={makeUpcomingMeeting()} />)
    await waitFor(() => expect(getDiscussionQuestions).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: /Add a discussion question/i })).not.toBeInTheDocument()
  })
})

// ── Club selection (later upcoming, and cancelled) ───────────────────────────

describe('BookClubContext — club selection', () => {
  it('labels a later upcoming pick a club selection with its month and year', () => {
    render(
      <BookClubContext
        {...BASE}
        clubStatus={selection('2099-03-14')}
        upcomingMeeting={makeUpcomingMeeting()}
      />
    )
    expect(screen.getByText(/Club selection/)).toBeInTheDocument()
    expect(screen.getByText(/March 2099/)).toBeInTheDocument()
    expect(screen.queryByText('Current club pick')).not.toBeInTheDocument()
  })

  it('shows a bare club-selection label when the meeting is gone (cancelled)', () => {
    render(<BookClubContext {...BASE} clubStatus={selection('2026-03-01')} />)
    expect(screen.getByText(/Club selection/)).toBeInTheDocument()
    expect(screen.getByText(/March 2026/)).toBeInTheDocument()
    // Nothing to discuss — no meeting link.
    expect(screen.queryByRole('link', { name: /See the discussion|See meeting details/i })).not.toBeInTheDocument()
  })
})

// ── Up for a vote ────────────────────────────────────────────────────────────

describe('BookClubContext — up for a vote', () => {
  it('points the ballot link at the vote page, not the books page', async () => {
    render(<BookClubContext {...BASE} clubStatus={{ type: 'up-for-vote' }} activeVoteRoundId="round-1" />)
    expect(screen.getByText('Up for a vote right now')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Rank your picks/i })
    expect(link).toHaveAttribute('href', '/vote')
  })

  it('shows a "not ranked yet" state when the member has no ballot', async () => {
    vi.mocked(getMemberRankedVote).mockResolvedValue(null)
    render(<BookClubContext {...BASE} clubStatus={{ type: 'up-for-vote' }} activeVoteRoundId="round-1" />)
    await waitFor(() => {
      expect(screen.getByText(/haven’t ranked yet/i)).toBeInTheDocument()
    })
  })

  it('shows a "ranked" state when the member has already voted', async () => {
    vi.mocked(getMemberRankedVote).mockResolvedValue({ id: 'rv-1' } as RankedVote)
    render(<BookClubContext {...BASE} clubStatus={{ type: 'up-for-vote' }} activeVoteRoundId="round-1" />)
    await waitFor(() => {
      expect(screen.getByText(/ranked your picks/i)).toBeInTheDocument()
    })
  })
})

// ── Club selection (past, held) ──────────────────────────────────────────────

describe('BookClubContext — club selection, past and held', () => {
  it('shows the month, the ratings verdict, and a link to the meeting discussion', () => {
    const meeting = makePastMeeting({
      ratings: [makeRating(5, 'a'), makeRating(4, 'b')],
    })
    render(<BookClubContext {...BASE} clubStatus={selection('2026-03-01')} pastMeeting={meeting} />)

    expect(screen.getByText(/Club selection/)).toBeInTheDocument()
    expect(screen.getByText(/March 2026/)).toBeInTheDocument()
    expect(screen.getByText(/4\.5\/5 · 2 ratings/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /See the discussion/i })).toHaveAttribute(
      'href',
      '/meetings/meeting-past'
    )
  })

  it('omits the verdict line when the meeting has no ratings', () => {
    render(<BookClubContext {...BASE} clubStatus={selection('2026-03-01')} pastMeeting={makePastMeeting({ ratings: [] })} />)
    expect(screen.queryByText(/\/5 ·/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /See the discussion/i })).toBeInTheDocument()
  })
})
