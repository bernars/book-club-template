// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import BooksPageView from './BooksPageView'
import type { BooksPageViewProps } from './BooksPageView'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const mockReplace = vi.fn()
let mockSearchParams = new URLSearchParams()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => mockSearchParams,
}))

vi.mock('./ShelfPageView', () => ({
  default: ({ embedded }: { embedded?: boolean }) => (
    <div data-testid="shelf-page-view" data-embedded={embedded ? 'true' : 'false'}>
      My Book Shelf Content
    </div>
  ),
}))

vi.mock('./BooksTabView', () => ({
  default: () => <div data-testid="books-tab-view">Club Books Content</div>,
}))

vi.mock('./VoteRoundBanner', () => ({
  default: ({ clubTab }: { clubTab?: boolean }) => (
    <div data-testid="vote-round-banner" data-club-tab={clubTab ? 'true' : 'false'}>
      Vote Banner
    </div>
  ),
}))

// ── Fixtures ──────────────────────────────────────────────────────────────────

const BASE_PROPS: BooksPageViewProps = {
  pastReads: [],
  suggestions: [],
  readBookIds: [],
  meetingBooks: [],
  activeVoteRound: null,
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('BooksPageView', () => {
  beforeEach(() => {
    mockSearchParams = new URLSearchParams()
    mockReplace.mockClear()
  })

  it('renders the Books heading', () => {
    render(<BooksPageView {...BASE_PROPS} />)
    expect(screen.getByRole('heading', { name: 'Books' })).toBeInTheDocument()
  })

  it('renders both My Book Shelf and Club tabs', () => {
    render(<BooksPageView {...BASE_PROPS} />)
    expect(screen.getByRole('tab', { name: 'My Book Shelf' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Club Books' })).toBeInTheDocument()
  })

  it('selects My Book Shelf tab by default', () => {
    render(<BooksPageView {...BASE_PROPS} />)
    expect(screen.getByRole('tab', { name: 'My Book Shelf' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Club Books' })).toHaveAttribute('aria-selected', 'false')
  })

  it('selects Club tab when ?tab=club is in the URL', () => {
    mockSearchParams = new URLSearchParams('tab=club')
    render(<BooksPageView {...BASE_PROPS} />)
    expect(screen.getByRole('tab', { name: 'Club Books' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'My Book Shelf' })).toHaveAttribute('aria-selected', 'false')
  })

  it('calls router.replace with ?tab=club when Club tab is clicked', () => {
    render(<BooksPageView {...BASE_PROPS} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Club Books' }))
    expect(mockReplace).toHaveBeenCalledWith('/books?tab=club')
  })

  it('calls router.replace without tab param when My Book Shelf tab is clicked from Club', () => {
    mockSearchParams = new URLSearchParams('tab=club')
    render(<BooksPageView {...BASE_PROPS} />)
    fireEvent.click(screen.getByRole('tab', { name: 'My Book Shelf' }))
    expect(mockReplace).toHaveBeenCalledWith('/books')
  })

  it('clears the focus param when switching to Club tab', () => {
    mockSearchParams = new URLSearchParams('focus=search')
    render(<BooksPageView {...BASE_PROPS} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Club Books' }))
    expect(mockReplace).toHaveBeenCalledWith('/books?tab=club')
  })

  it('passes clubTab=true to VoteRoundBanner when Club Books tab is active', () => {
    mockSearchParams = new URLSearchParams('tab=club')
    const round = {
      id: 'round-1',
      status: 'voting' as const,
      vote_closes_at: '2026-04-01',
      extended_closes_at: null,
      suggestion_opens_at: null,
      suggestion_closes_at: null,
      vote_opens_at: '2026-03-15',
      target_meeting_id: null,
      winner_book_id: null,
      rcv_trace: null,
      created_at: '',
      nominations: [],
    }
    render(<BooksPageView {...BASE_PROPS} activeVoteRound={round} />)
    expect(screen.getByTestId('vote-round-banner')).toHaveAttribute('data-club-tab', 'true')
  })

  it('passes embedded=true to ShelfPageView', () => {
    render(<BooksPageView {...BASE_PROPS} />)
    expect(screen.getByTestId('shelf-page-view')).toHaveAttribute('data-embedded', 'true')
  })
})
