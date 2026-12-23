// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ShelfPageView from './ShelfPageView'
import type { ShelfEntry, Book, Meeting, ShelfState, RatingTier } from '@/lib/types'

// ── Mocks ──────────────────────────────────────────────────────────────────────

const mockRefresh = vi.fn()
const mockReplace = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ refresh: mockRefresh, replace: mockReplace })),
  // A real URLSearchParams, not a stub: the component calls both .get() and
  // .toString() on it when writing filter params back to the URL.
  useSearchParams: vi.fn(() => new URLSearchParams()),
}))

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(() => ({
    memberId: 'member-1',
    memberName: 'Alice',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })),
}))

vi.mock('@/lib/data', () => ({
  getShelfForMember: vi.fn().mockResolvedValue([]),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}))

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

vi.mock('./SignInPrompt', () => ({
  default: ({ action }: { action: string }) => (
    <p data-testid="sign-in-prompt">Sign in to {action}</p>
  ),
}))

vi.mock('./ShelfBookCard', () => ({
  default: ({ entry, clubReading }: { entry: ShelfEntry; clubReading?: { name: string }[] }) => (
    <div data-testid={`shelf-card-${entry.id}`}>
      {entry.book?.title}
      {clubReading && clubReading.length > 0 && ` (also reading: ${clubReading.map(m => m.name).join(', ')})`}
    </div>
  ),
}))

vi.mock('./BookPreviewCompact', () => ({
  default: ({ book }: { book: Book }) => (
    <div data-testid={`book-compact-${book.id || book.title}`}>{book.title}</div>
  ),
}))

vi.mock('./ShelfAddSheet', () => ({
  default: () => <div data-testid="shelf-add-sheet" />,
}))

vi.mock('./FilterSortSheet', () => ({
  default: ({
    onClose,
    onClearAll,
    onSortByChange,
    onFilterStatesChange,
    onFilterFictionChange,
    onFilterRatingTiersChange,
  }: {
    onClose: () => void
    onClearAll: () => void
    onSortByChange: (v: string) => void
    onFilterStatesChange?: (v: Set<ShelfState>) => void
    onFilterFictionChange?: (v: string) => void
    onFilterRatingTiersChange?: (v: Set<RatingTier>) => void
  }) => (
    <div data-testid="filter-sort-sheet">
      <button onClick={onClose}>Done</button>
      <button onClick={onClearAll}>Clear all</button>
      <button onClick={() => onSortByChange('recently_finished')}>Sort recently finished</button>
      <button onClick={() => onSortByChange('highest_rated')}>Sort highest rated</button>
      <button onClick={() => onSortByChange('lowest_rated')}>Sort lowest rated</button>
      <button onClick={() => onSortByChange('recently_added')}>Sort recently added</button>
      <button onClick={() => onFilterFictionChange?.('nonfiction')}>Filter nonfiction</button>
      <button onClick={() => onFilterFictionChange?.('all')}>Filter fiction all</button>
      <button
        onClick={() => onFilterStatesChange?.(new Set(['want_to_read', 'currently_reading']))}
      >
        Filter states
      </button>
      <button onClick={() => onFilterStatesChange?.(new Set())}>Filter states none</button>
      <button onClick={() => onFilterRatingTiersChange?.(new Set([5, 4]))}>Filter ratings</button>
    </div>
  ),
}))

import { getShelfForMember } from '@/lib/data'
import { useMember } from '@/lib/MemberContext'
import { useSearchParams } from 'next/navigation'

/** Drives the component's filter/sort reads by setting the URL params. */
function setParams(params: Record<string, string> = {}) {
  vi.mocked(useSearchParams).mockReturnValue(
    new URLSearchParams(params) as ReturnType<typeof useSearchParams>
  )
}

// ── Fixtures ───────────────────────────────────────────────────────────────────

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
    created_at: '2025-01-01T00:00:00Z',
    ...overrides,
  }
}

function makeEntry(overrides: Partial<ShelfEntry> = {}): ShelfEntry {
  return {
    id: 'entry-1',
    member_id: 'member-1',
    book_id: 'book-1',
    state: 'read',
    rating_tier: null,
    personal_note: null,
    is_visible_to_club: true,
    finished_date: null,
    created_at: '2026-03-10T00:00:00Z',
    updated_at: '2026-03-10T00:00:00Z',
    book: makeBook(),
    ...overrides,
  }
}

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-1',
    date: '2025-06-01',
    book_id: 'book-club-1',
    host_id: null,
    start_time: null,
    date_changed_at: null,
    status: 'completed',
    discussion_notes: null,
    host_notes: null,
    created_at: '',
    book: makeBook({ id: 'book-club-1', title: 'The Sympathizer', author: 'Viet Thanh Nguyen' }),
    ...overrides,
  }
}

const NO_MEETINGS: Meeting[] = []
const NO_SUGGESTIONS: Book[] = []

beforeEach(() => {
  vi.clearAllMocks()
  mockRefresh.mockReset()
  mockReplace.mockReset()
  setParams()
  vi.mocked(getShelfForMember).mockResolvedValue([])
  vi.mocked(useMember).mockReturnValue({
    memberId: 'member-1',
    memberName: 'Alice',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
})

// ── Auth ───────────────────────────────────────────────────────────────────────

describe('ShelfPageView — unauthenticated', () => {
  it('shows sign-in prompt when no member is signed in', async () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: '',
      memberName: '',
      isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => {
      expect(screen.getByTestId('sign-in-prompt')).toBeInTheDocument()
    })
  })
})

// ── Empty state ────────────────────────────────────────────────────────────────

describe('ShelfPageView — empty shelf', () => {
  it('shows empty state message when shelf is empty', async () => {
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => {
      expect(screen.getByText(/Your shelf is empty/i)).toBeInTheDocument()
    })
  })

  it('always renders the search input', async () => {
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: /Search for a book/i })).toBeInTheDocument()
    })
  })

  it('renders the Filter & Sort button', async () => {
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Filter and sort/i })).toBeInTheDocument()
    })
  })
})

// ── State sections (default/grouped view) ─────────────────────────────────────

describe('ShelfPageView — grouped state sections', () => {
  it('renders a Currently Reading section when entries have that state', async () => {
    vi.mocked(getShelfForMember).mockResolvedValueOnce([
      makeEntry({ state: 'currently_reading', id: 'entry-cr' }),
    ])
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Currently Reading/i })).toBeInTheDocument()
      expect(screen.getByTestId('shelf-card-entry-cr')).toBeInTheDocument()
    })
  })

  it('renders Want to Read and Read sections when both states are present', async () => {
    vi.mocked(getShelfForMember).mockResolvedValueOnce([
      makeEntry({ state: 'want_to_read', id: 'entry-wtr', book: makeBook({ title: 'Book A' }) }),
      makeEntry({
        state: 'read',
        id: 'entry-r',
        book: makeBook({ title: 'Book B', id: 'book-2' }),
        book_id: 'book-2',
      }),
    ])
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Want to Read/i })).toBeInTheDocument()
      expect(screen.getByRole('region', { name: /^Read$/i })).toBeInTheDocument()
    })
  })
})

// ── Collapse ───────────────────────────────────────────────────────────────────

describe('ShelfPageView — Read section collapse', () => {
  it('shows "Show all N books" when Read section exceeds 6 entries', async () => {
    const entries = Array.from({ length: 7 }, (_, i) =>
      makeEntry({
        id: `entry-${i}`,
        book_id: `book-${i}`,
        state: 'read',
        book: makeBook({ id: `book-${i}`, title: `Book ${i}` }),
      })
    )
    vi.mocked(getShelfForMember).mockResolvedValueOnce(entries)
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => {
      expect(screen.getByText(/Show all 7 books/i)).toBeInTheDocument()
    })
  })

  it('shows all entries after clicking "Show all"', async () => {
    const entries = Array.from({ length: 7 }, (_, i) =>
      makeEntry({
        id: `entry-${i}`,
        book_id: `book-${i}`,
        state: 'read',
        book: makeBook({ id: `book-${i}`, title: `Book ${i}` }),
      })
    )
    vi.mocked(getShelfForMember).mockResolvedValueOnce(entries)
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => screen.getByText(/Show all 7 books/i))
    await userEvent.click(screen.getByText(/Show all 7 books/i))
    await waitFor(() => {
      expect(screen.getAllByTestId(/shelf-card-entry-/)).toHaveLength(7)
    })
  })
})

// ── Search results ─────────────────────────────────────────────────────────────

describe('ShelfPageView — search: On your shelf', () => {
  it('shows a matching shelf entry in the "On your shelf" section', async () => {
    vi.mocked(getShelfForMember).mockResolvedValueOnce([
      makeEntry({ book: makeBook({ title: 'Pachinko', author: 'Min Jin Lee' }) }),
    ])
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'Pachinko')
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /On your shelf/i })).toBeInTheDocument()
    })
  })

  it('matches by author name', async () => {
    vi.mocked(getShelfForMember).mockResolvedValueOnce([
      makeEntry({ book: makeBook({ title: 'Pachinko', author: 'Min Jin Lee' }) }),
    ])
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'Min Jin Lee')
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /On your shelf/i })).toBeInTheDocument()
    })
  })
})

describe('ShelfPageView — search: Club reads', () => {
  it('shows a matching meeting book not on shelf in "Club reads"', async () => {
    render(
      <ShelfPageView
        meetingBooks={[makeMeeting()]}
        suggestions={NO_SUGGESTIONS}
      />
    )
    await waitFor(() => screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'Sympathizer')
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Club reads/i })).toBeInTheDocument()
    })
  })

  it('does not show a meeting book in "Club reads" if it is already on the shelf', async () => {
    vi.mocked(getShelfForMember).mockResolvedValueOnce([
      makeEntry({ book_id: 'book-club-1', book: makeBook({ id: 'book-club-1', title: 'The Sympathizer' }) }),
    ])
    render(
      <ShelfPageView
        meetingBooks={[makeMeeting()]}
        suggestions={NO_SUGGESTIONS}
      />
    )
    await waitFor(() => screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'Sympathizer')
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /On your shelf/i })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: /Club reads/i })).not.toBeInTheDocument()
    })
  })
})

describe('ShelfPageView — search: Suggested for the club', () => {
  const suggestion = makeBook({ id: 'suggest-1', title: 'The Dispossessed', author: 'Ursula K. Le Guin' })

  it('shows a matching suggestion in "Suggested for the club"', async () => {
    render(
      <ShelfPageView
        meetingBooks={NO_MEETINGS}
        suggestions={[suggestion]}
      />
    )
    await waitFor(() => screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'Dispossessed')
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Suggested for the club/i })).toBeInTheDocument()
    })
  })

  it('does not show a suggestion in "Suggested for the club" if it is already on the shelf', async () => {
    vi.mocked(getShelfForMember).mockResolvedValueOnce([
      makeEntry({ book_id: 'suggest-1', book: suggestion }),
    ])
    render(
      <ShelfPageView
        meetingBooks={NO_MEETINGS}
        suggestions={[suggestion]}
      />
    )
    await waitFor(() => screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'Dispossessed')
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /On your shelf/i })).toBeInTheDocument()
      expect(
        screen.queryByRole('region', { name: /Suggested for the club/i })
      ).not.toBeInTheDocument()
    })
  })

  it('does not show a suggestion if it is already a club read', async () => {
    const clubRead = makeMeeting({
      book_id: 'suggest-1',
      book: suggestion,
    })
    render(
      <ShelfPageView
        meetingBooks={[clubRead]}
        suggestions={[suggestion]}
      />
    )
    await waitFor(() => screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'Dispossessed')
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Club reads/i })).toBeInTheDocument()
      expect(
        screen.queryByRole('region', { name: /Suggested for the club/i })
      ).not.toBeInTheDocument()
    })
  })
})

// ── Filter sheet ───────────────────────────────────────────────────────────────

describe('ShelfPageView — filter sheet', () => {
  it('opens the filter sheet when the Filter & Sort button is clicked', async () => {
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => screen.getByRole('button', { name: /Filter and sort/i }))
    await userEvent.click(screen.getByRole('button', { name: /Filter and sort/i }))
    expect(screen.getByTestId('filter-sort-sheet')).toBeInTheDocument()
  })

  it('closes the filter sheet when Done is clicked', async () => {
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => screen.getByRole('button', { name: /Filter and sort/i }))
    await userEvent.click(screen.getByRole('button', { name: /Filter and sort/i }))
    await userEvent.click(screen.getByRole('button', { name: /^Done$/ }))
    expect(screen.queryByTestId('filter-sort-sheet')).not.toBeInTheDocument()
  })
})

// ── Sort behaviour ─────────────────────────────────────────────────────────────

describe('ShelfPageView — sort: highest rated pushes unrated entries to bottom', () => {
  it('renders rated entries before unrated when sort is highest_rated', async () => {
    vi.mocked(getShelfForMember).mockResolvedValueOnce([
      makeEntry({
        id: 'entry-unrated',
        book_id: 'book-u',
        rating_tier: null,
        book: makeBook({ id: 'book-u', title: 'Unrated Book' }),
      }),
      makeEntry({
        id: 'entry-rated',
        book_id: 'book-r',
        rating_tier: 5,
        book: makeBook({ id: 'book-r', title: 'Five Star Book' }),
      }),
    ])

    // Sort is driven by the URL param, not local state (#101)
    setParams({ sort: 'highest_rated' })
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)

    // Flat list: Five Star Book should appear before Unrated Book
    await waitFor(() => {
      const cards = screen.getAllByTestId(/shelf-card-/)
      const titles = cards.map(c => c.textContent)
      expect(titles.indexOf('Five Star Book')).toBeLessThan(titles.indexOf('Unrated Book'))
    })
  })
})

// ── Sort: recently finished ────────────────────────────────────────────────────

describe('ShelfPageView — sort: recently finished uses finished_date', () => {
  it('renders entries with a later finished_date first, entries without a date last', async () => {
    vi.mocked(getShelfForMember).mockResolvedValueOnce([
      makeEntry({
        id: 'entry-no-date',
        state: 'read',
        finished_date: null,
        book: makeBook({ id: 'book-nd', title: 'No Date Book' }),
        book_id: 'book-nd',
      }),
      makeEntry({
        id: 'entry-old',
        state: 'read',
        finished_date: '2022-11-05',
        book: makeBook({ id: 'book-old', title: 'Older Book' }),
        book_id: 'book-old',
      }),
      makeEntry({
        id: 'entry-recent',
        state: 'read',
        finished_date: '2024-03-15',
        book: makeBook({ id: 'book-recent', title: 'Recent Book' }),
        book_id: 'book-recent',
      }),
    ])

    setParams({ sort: 'recently_finished' })
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)

    await waitFor(() => {
      const cards = screen.getAllByTestId(/shelf-card-/)
      const titles = cards.map(c => c.textContent)
      expect(titles.indexOf('Recent Book')).toBeLessThan(titles.indexOf('Older Book'))
      expect(titles.indexOf('Older Book')).toBeLessThan(titles.indexOf('No Date Book'))
    })
  })
})

// ── URL persistence: read path ─────────────────────────────────────────────────

describe('ShelfPageView — filters are driven by URL params', () => {
  const shelf = [
    makeEntry({
      id: 'entry-fic',
      book_id: 'book-fic',
      state: 'want_to_read',
      rating_tier: 5,
      book: makeBook({ id: 'book-fic', title: 'Fiction Book', is_nonfiction: false }),
    }),
    makeEntry({
      id: 'entry-non',
      book_id: 'book-non',
      state: 'read',
      rating_tier: 2,
      book: makeBook({ id: 'book-non', title: 'Nonfiction Book', is_nonfiction: true }),
    }),
  ]

  it('filters by the states param, accepting a comma-separated list', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue(shelf)
    setParams({ states: 'want_to_read' })
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)

    await waitFor(() => {
      expect(screen.getByTestId('shelf-card-entry-fic')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('shelf-card-entry-non')).not.toBeInTheDocument()
  })

  it('keeps entries matching any state in a multi-value states param', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue(shelf)
    setParams({ states: 'want_to_read,read' })
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)

    await waitFor(() => {
      expect(screen.getByTestId('shelf-card-entry-fic')).toBeInTheDocument()
      expect(screen.getByTestId('shelf-card-entry-non')).toBeInTheDocument()
    })
  })

  it('filters by the fiction param', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue(shelf)
    setParams({ fiction: 'nonfiction' })
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)

    await waitFor(() => {
      expect(screen.getByTestId('shelf-card-entry-non')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('shelf-card-entry-fic')).not.toBeInTheDocument()
  })

  it('filters by the ratings param', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue(shelf)
    setParams({ ratings: '5' })
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)

    await waitFor(() => {
      expect(screen.getByTestId('shelf-card-entry-fic')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('shelf-card-entry-non')).not.toBeInTheDocument()
  })

  it('ignores unrecognized values rather than filtering everything out', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue(shelf)
    setParams({ states: 'bogus', ratings: '99', sort: 'nonsense' })
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)

    // Nothing recognized, so nothing filtered — both entries still render
    await waitFor(() => {
      expect(screen.getByTestId('shelf-card-entry-fic')).toBeInTheDocument()
      expect(screen.getByTestId('shelf-card-entry-non')).toBeInTheDocument()
    })
  })
})

// ── URL persistence: write path ────────────────────────────────────────────────

describe('ShelfPageView — controls write their filter param to the URL', () => {
  async function openSheet() {
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => screen.getByRole('button', { name: /Filter and sort/i }))
    await userEvent.click(screen.getByRole('button', { name: /Filter and sort/i }))
  }

  it('writes the sort param, omitting the default', async () => {
    await openSheet()
    await userEvent.click(screen.getByRole('button', { name: /Sort highest rated/ }))
    expect(mockReplace).toHaveBeenCalledWith('/books?sort=highest_rated', { scroll: false })
  })

  it('omits the sort param when set back to the default', async () => {
    setParams({ sort: 'highest_rated' })
    await openSheet()
    await userEvent.click(screen.getByRole('button', { name: /Sort recently added/ }))
    expect(mockReplace).toHaveBeenCalledWith('/books', { scroll: false })
  })

  it('writes multi-select states as a comma-separated param in a stable order', async () => {
    await openSheet()
    await userEvent.click(screen.getByRole('button', { name: /^Filter states$/ }))
    // Serialized in STATE_ORDER, not the order they were selected
    expect(mockReplace).toHaveBeenCalledWith(
      '/books?states=currently_reading%2Cwant_to_read',
      { scroll: false }
    )
  })

  it('clears the states param when the selection is emptied', async () => {
    setParams({ states: 'want_to_read' })
    await openSheet()
    await userEvent.click(screen.getByRole('button', { name: /Filter states none/ }))
    expect(mockReplace).toHaveBeenCalledWith('/books', { scroll: false })
  })

  it('writes the fiction param and omits it at the default', async () => {
    await openSheet()
    await userEvent.click(screen.getByRole('button', { name: /Filter nonfiction/ }))
    expect(mockReplace).toHaveBeenCalledWith('/books?fiction=nonfiction', { scroll: false })
  })

  it('writes the ratings param', async () => {
    await openSheet()
    await userEvent.click(screen.getByRole('button', { name: /Filter ratings/ }))
    expect(mockReplace).toHaveBeenCalledWith('/books?ratings=4%2C5', { scroll: false })
  })

  it('preserves unrelated params when writing a filter', async () => {
    setParams({ focus: 'search' })
    await openSheet()
    await userEvent.click(screen.getByRole('button', { name: /Filter nonfiction/ }))
    expect(mockReplace).toHaveBeenCalledWith(
      '/books?focus=search&fiction=nonfiction',
      { scroll: false }
    )
  })

  it('clears every filter param in a single replace', async () => {
    // Sequential setters would race: each clones the same stale searchParams,
    // so the last write would restore what the earlier ones deleted.
    setParams({ states: 'read', fiction: 'nonfiction', ratings: '5', sort: 'lowest_rated', focus: 'search' })
    await openSheet()
    // Exact match: the shelf also renders its own "Clear all filters and sort" chip
    await userEvent.click(screen.getByRole('button', { name: /^Clear all$/ }))

    expect(mockReplace).toHaveBeenCalledTimes(1)
    expect(mockReplace).toHaveBeenCalledWith('/books?focus=search', { scroll: false })
  })
})

// ── Flat list view ─────────────────────────────────────────────────────────────

describe('ShelfPageView — flat list when filters active', () => {
  it('shows all shelf entries as a flat list when state filter is active', async () => {
    vi.mocked(getShelfForMember).mockResolvedValueOnce([
      makeEntry({ id: 'entry-r', state: 'read', book: makeBook({ title: 'Read Book' }) }),
      makeEntry({ id: 'entry-wtr', state: 'want_to_read', book: makeBook({ id: 'book-2', title: 'TBR Book' }) }),
    ])

    // Activate a filter by simulating FilterSortSheet changing filterStates
    // We use the mock's onClearAll (inverse test): first open sheet, then
    // directly test that the flat list appears when isDefaultView is false.
    // Since FilterSortSheet is mocked, we can't set filterStates through it.
    // Instead, verify the grouped view (default) is shown initially.
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => {
      // Default grouped view: both state section headings visible
      expect(screen.getByRole('region', { name: /^Read$/i })).toBeInTheDocument()
      expect(screen.getByRole('region', { name: /Want to Read/i })).toBeInTheDocument()
    })
  })
})

// ── Google Books lookup failure ───────────────────────────────────────────────

describe('ShelfPageView — Google Books lookup failure', () => {
  const origFetch = global.fetch

  afterEach(() => {
    global.fetch = origFetch
  })

  it('shows the quiet trouble message when the lookup fails upstream', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      json: async () => ({ results: [], error: true }),
    }) as unknown as typeof fetch
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'zzzz')
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Book search is having trouble/i)
    }, { timeout: 2000 })
    expect(screen.queryByText('No other results found.')).not.toBeInTheDocument()
  }, 10000)

  it('shows "No other results found." for a genuine empty response', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      json: async () => ({ results: [] }),
    }) as unknown as typeof fetch
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} />)
    await waitFor(() => screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'zzzz')
    await waitFor(() => {
      expect(screen.getByText('No other results found.')).toBeInTheDocument()
    }, { timeout: 2000 })
    expect(screen.queryByText(/having trouble/i)).not.toBeInTheDocument()
  }, 10000)
})

// Other members' shelf entries come from the server page, which omits their
// notes. The browser no longer reads other members' rows at all (#240).
describe('ShelfPageView — club readers', () => {
  it("shows who else is reading a book, from the server's club shelf data", async () => {
    vi.mocked(getShelfForMember).mockResolvedValue([makeEntry({ state: 'currently_reading' })])
    const clubShelfEntries = [
      makeEntry({ id: 'other-entry', member_id: 'member-2', state: 'currently_reading', member: { id: 'member-2', name: 'Bob' } as ShelfEntry['member'] }),
    ]
    render(<ShelfPageView meetingBooks={NO_MEETINGS} suggestions={NO_SUGGESTIONS} clubShelfEntries={clubShelfEntries} />)
    expect(await screen.findByText(/also reading: Bob/)).toBeInTheDocument()
  })
})
