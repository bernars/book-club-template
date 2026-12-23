// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BookPageView from './BookPageView'
import type { Book, Meeting, ShelfEntry } from '@/lib/types'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn(), back: vi.fn() })),
  useSearchParams: vi.fn(() => new URLSearchParams()),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, onClick, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} onClick={onClick} {...rest}>{children}</a>
  ),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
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
  getTagsForMember: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/lib/utils', () => ({
  libraryUrl: vi.fn(() => 'https://library.test/search'),
  libraryAuthorUrl: vi.fn(() => 'https://library.test/author'),
}))

vi.mock('./SignInPrompt', () => ({
  default: ({ action }: { action: string }) => (
    <p data-testid="sign-in-prompt">Sign in to {action}</p>
  ),
}))

vi.mock('./ShelfAddSheet', () => ({
  default: ({ onSaved, onCancel }: { onSaved: (e: ShelfEntry) => void; onCancel: () => void }) => (
    <div data-testid="shelf-add-sheet">
      <button onClick={() => onSaved(makeEntry())} data-testid="mock-save">Save</button>
      <button onClick={onCancel} data-testid="mock-cancel">Cancel</button>
    </div>
  ),
}))

// The club-context cards are covered in BookClubContext.test.tsx; stub the
// component here so BookPageView tests stay focused on the shelf half.
vi.mock('./BookClubContext', () => ({
  default: () => <div data-testid="club-context" />,
}))

// The in-place entry editors are covered in ShelfEntryFields.test.tsx.
vi.mock('./ShelfEntryFields', () => ({
  default: () => <div data-testid="shelf-entry-fields" />,
}))

import { getShelfForMember } from '@/lib/data'
import { useMember } from '@/lib/MemberContext'
import { useSearchParams } from 'next/navigation'

// ── Fixtures ──────────────────────────────────────────────────────────────────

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
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function makeEntry(overrides: Partial<ShelfEntry> = {}): ShelfEntry {
  return {
    id: 'entry-1',
    member_id: 'member-1',
    book_id: 'book-1',
    state: 'want_to_read',
    rating_tier: null,
    personal_note: null,
    is_visible_to_club: true,
    finished_date: null,
    created_at: '2026-03-01T00:00:00Z',
    updated_at: '2026-03-01T00:00:00Z',
    book: makeBook(),
    ...overrides,
  }
}

function makeClubEntry(overrides: Partial<ShelfEntry> = {}): ShelfEntry {
  return {
    id: 'entry-2',
    member_id: 'member-2',
    book_id: 'book-1',
    state: 'read',
    rating_tier: 5,
    personal_note: null,
    is_visible_to_club: true,
    finished_date: null,
    created_at: '2026-02-01T00:00:00Z',
    updated_at: '2026-02-01T00:00:00Z',
    member: { id: 'member-2', name: 'Maya' },
    ...overrides,
  }
}

function makePastMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-1',
    date: '2025-11-01',
    book_id: 'book-1',
    host_id: null,
    start_time: null,
    date_changed_at: null,
    status: 'completed',
    discussion_notes: null,
    host_notes: null,
    created_at: '2025-11-01T00:00:00Z',
    book: makeBook(),
    ...overrides,
  }
}

function makeUpcomingMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-2',
    date: '2026-04-04',
    book_id: 'book-1',
    host_id: null,
    start_time: null,
    date_changed_at: null,
    status: 'upcoming',
    discussion_notes: null,
    host_notes: null,
    created_at: '2026-01-01T00:00:00Z',
    book: makeBook(),
    ...overrides,
  }
}

const BASE_PROPS = {
  book: makeBook(),
  upcomingMeeting: null,
  pastMeeting: null,
  isUpForVote: false,
  isInSuggestionPool: false,
  clubEntries: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getShelfForMember).mockResolvedValue([])
  vi.mocked(useMember).mockReturnValue({
    memberId: 'member-1',
    memberName: 'Alice',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
  vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams() as ReturnType<typeof useSearchParams>)
})

// ── Auth ──────────────────────────────────────────────────────────────────────

describe('BookPageView — unauthenticated', () => {
  it('shows sign-in prompt and book title when no member is signed in', async () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: '',
      memberName: '',
      isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.getByTestId('sign-in-prompt')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Pachinko' })).toBeInTheDocument()
    })
  })
})

// ── Breadcrumb ────────────────────────────────────────────────────────────────

describe('BookPageView — breadcrumb', () => {
  it('shows Books / My Book Shelf / title by default', async () => {
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Books' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'My Book Shelf' })).toBeInTheDocument()
    })
  })

  it('shows Meetings / title when from=meetings param is present', async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams('from=meetings') as ReturnType<typeof useSearchParams>
    )
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Meetings' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Books' })).not.toBeInTheDocument()
    })
  })

  it('shows Books / Club Suggestions / title when book is in the suggestion pool', async () => {
    render(<BookPageView {...BASE_PROPS} isInSuggestionPool={true} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Books' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Club Suggestions' })).toBeInTheDocument()
    })
  })

  it('shows Books / Club Suggestions / title when book is up for a vote', async () => {
    render(<BookPageView {...BASE_PROPS} isUpForVote={true} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Books' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Club Suggestions' })).toBeInTheDocument()
    })
  })

  it('shows Books / Coming Up / title when book has an upcoming meeting', async () => {
    render(<BookPageView {...BASE_PROPS} upcomingMeeting={makeUpcomingMeeting()} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Books' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Coming Up' })).toBeInTheDocument()
    })
  })

  it('shows Meetings / title when book is a past club read', async () => {
    render(<BookPageView {...BASE_PROPS} pastMeeting={makePastMeeting()} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Meetings' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Books' })).not.toBeInTheDocument()
    })
  })

  it('returns to the Club Books tab when from=club, linking both crumbs to ?tab=club', async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams('from=club') as ReturnType<typeof useSearchParams>
    )
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Books' })).toHaveAttribute('href', '/books?tab=club')
      expect(screen.getByRole('link', { name: 'Club Books' })).toHaveAttribute('href', '/books?tab=club')
    })
  })

  it('from=club overrides the book status so a suggestion still returns to Club Books', async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams('from=club') as ReturnType<typeof useSearchParams>
    )
    render(<BookPageView {...BASE_PROPS} isInSuggestionPool={true} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Club Books' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Club Suggestions' })).not.toBeInTheDocument()
    })
  })

  it('preserves the Club filter params on the breadcrumb so the filtered view is restored', async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams('from=club&within=all&fiction=fiction') as ReturnType<typeof useSearchParams>
    )
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Club Books' })).toHaveAttribute(
        'href',
        '/books?tab=club&within=all&fiction=fiction'
      )
    })
  })

  it('returns to My Book Shelf when from=books, with no tab param (shelf is the default)', async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams('from=books') as ReturnType<typeof useSearchParams>
    )
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Books' })).toHaveAttribute('href', '/books')
      expect(screen.getByRole('link', { name: 'My Book Shelf' })).toHaveAttribute('href', '/books')
    })
  })

  it('preserves the shelf filter params on the breadcrumb so the filtered view is restored', async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams(
        'from=books&states=want_to_read&fiction=nonfiction&ratings=4,5&sort=highest_rated'
      ) as ReturnType<typeof useSearchParams>
    )
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'My Book Shelf' })).toHaveAttribute(
        'href',
        '/books?states=want_to_read&fiction=nonfiction&ratings=4%2C5&sort=highest_rated'
      )
    })
  })

  it('from=books overrides book status, so a past club read still returns to the shelf', async () => {
    // Without the from=books branch this falls through to status inference and
    // strands the user on Meetings (#101).
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams('from=books&states=read') as ReturnType<typeof useSearchParams>
    )
    render(<BookPageView {...BASE_PROPS} pastMeeting={makePastMeeting()} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'My Book Shelf' })).toHaveAttribute(
        'href',
        '/books?states=read'
      )
      expect(screen.queryByRole('link', { name: 'Meetings' })).not.toBeInTheDocument()
    })
  })

  it('from=books overrides an up-for-vote book so it still returns to the shelf', async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams('from=books') as ReturnType<typeof useSearchParams>
    )
    render(<BookPageView {...BASE_PROPS} isUpForVote={true} />)
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'My Book Shelf' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Club Suggestions' })).not.toBeInTheDocument()
    })
  })
})

// ── Book header ───────────────────────────────────────────────────────────────

describe('BookPageView — book header', () => {
  it('renders title and author', async () => {
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Pachinko' })).toBeInTheDocument()
      expect(screen.getByText(/Min Jin Lee/)).toBeInTheDocument()
    })
  })
})

// ── Not on shelf ──────────────────────────────────────────────────────────────

describe('BookPageView — book not on shelf', () => {
  it('shows "Add to shelf" button when book is not on the member\'s shelf', async () => {
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Add to shelf/i })).toBeInTheDocument()
    })
  })

  it('shows the add form when "Add to shelf" is clicked', async () => {
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => screen.getByRole('button', { name: /Add to shelf/i }))
    await userEvent.click(screen.getByRole('button', { name: /Add to shelf/i }))
    expect(screen.getByTestId('shelf-add-sheet')).toBeInTheDocument()
  })
})

// ── State selector ────────────────────────────────────────────────────────────

describe('BookPageView — state selector', () => {
  it('shows state buttons with current state pressed when book is on shelf', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue([makeEntry({ state: 'currently_reading' })])
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      const btn = screen.getByRole('button', { name: 'Currently Reading' })
      expect(btn).toHaveAttribute('aria-pressed', 'true')
    })
  })
})

// ── Finishing moment ──────────────────────────────────────────────────────────

describe('BookPageView — finishing moment', () => {
  it('triggers finishing moment when state changes to Read from a non-ratable state', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue([makeEntry({ state: 'currently_reading' })])

    const patchedEntry = makeEntry({ state: 'read' })
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ entry: patchedEntry }),
    })

    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => screen.getByRole('button', { name: 'Read' }))
    await userEvent.click(screen.getByRole('button', { name: 'Read' }))

    await waitFor(() => {
      expect(screen.getByText('How did it land?')).toBeInTheDocument()
    })
  })

  it('does NOT trigger finishing moment on page load when book is already Read', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue([makeEntry({ state: 'read' })])
    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => {
      expect(screen.queryByText('How did it land?')).not.toBeInTheDocument()
    })
  })

  it('Skip on rating step advances to the note step', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue([makeEntry({ state: 'currently_reading' })])
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ entry: makeEntry({ state: 'read' }) }),
    })

    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => screen.getByRole('button', { name: 'Read' }))
    await userEvent.click(screen.getByRole('button', { name: 'Read' }))
    await waitFor(() => screen.getByText('How did it land?'))

    await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(screen.getByText('Say more…')).toBeInTheDocument()
  })

  it('Skip on note step advances to the suggest step when book is not a club book', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue([makeEntry({ state: 'currently_reading' })])
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ entry: makeEntry({ state: 'read' }) }),
    })

    render(<BookPageView {...BASE_PROPS} />)
    await waitFor(() => screen.getByRole('button', { name: 'Read' }))
    await userEvent.click(screen.getByRole('button', { name: 'Read' }))
    await waitFor(() => screen.getByText('How did it land?'))

    await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => screen.getByText('Say more…'))
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(screen.getByText('Want to suggest this to the club?')).toBeInTheDocument()
  })

  it('Skip on note step skips the suggest step when book is already a club book', async () => {
    vi.mocked(getShelfForMember).mockResolvedValue([makeEntry({ state: 'currently_reading' })])
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ entry: makeEntry({ state: 'read' }) }),
    })

    render(<BookPageView {...BASE_PROPS} upcomingMeeting={makeUpcomingMeeting()} />)
    await waitFor(() => screen.getByRole('button', { name: 'Read' }))
    await userEvent.click(screen.getByRole('button', { name: 'Read' }))
    await waitFor(() => screen.getByText('How did it land?'))

    await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
    await waitFor(() => screen.getByText('Say more…'))
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }))

    await waitFor(() => {
      expect(screen.queryByText('Want to suggest this to the club?')).not.toBeInTheDocument()
      expect(screen.queryByText('How did it land?')).not.toBeInTheDocument()
    })
  })
})

// ── On members' shelves ───────────────────────────────────────────────────────

describe('BookPageView — on members\' shelves', () => {
  it('does not render the section when clubEntries is empty', async () => {
    render(<BookPageView {...BASE_PROPS} clubEntries={[]} />)
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: "On members' shelves" })).not.toBeInTheDocument()
    })
  })

  it('shows other members\' name and verb phrase for their state', async () => {
    const entry = makeClubEntry({ state: 'read', rating_tier: 5 })
    render(<BookPageView {...BASE_PROPS} clubEntries={[entry]} />)
    await waitFor(() => {
      expect(screen.getByText('Maya')).toBeInTheDocument()
      expect(screen.getByText('has read this')).toBeInTheDocument()
    })
  })

  it('does not show the current member\'s own entry in the club section', async () => {
    const ownEntry = makeClubEntry({ member_id: 'member-1', member: { id: 'member-1', name: 'Alice' } })
    render(<BookPageView {...BASE_PROPS} clubEntries={[ownEntry]} />)
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: "On members' shelves" })).not.toBeInTheDocument()
    })
  })

  it('shows multiple members with their respective verb phrases', async () => {
    const entries = [
      makeClubEntry({ id: 'e2', member_id: 'member-2', state: 'read', rating_tier: 4, member: { id: 'member-2', name: 'Maya' } }),
      makeClubEntry({ id: 'e3', member_id: 'member-3', state: 'currently_reading', rating_tier: null, member: { id: 'member-3', name: 'Elena' } }),
    ]
    render(<BookPageView {...BASE_PROPS} clubEntries={entries} />)
    await waitFor(() => {
      expect(screen.getByText('Maya')).toBeInTheDocument()
      expect(screen.getByText('Elena')).toBeInTheDocument()
      expect(screen.getByText('has read this')).toBeInTheDocument()
      expect(screen.getByText('is reading this')).toBeInTheDocument()
    })
  })
})

// ── Description ───────────────────────────────────────────────────────────────

describe('BookPageView — description', () => {
  it('shows the description when the book has one', async () => {
    const book = makeBook({ description: 'A sweeping saga of identity and belonging.' })
    render(<BookPageView {...BASE_PROPS} book={book} />)
    await waitFor(() => {
      expect(screen.getByText('A sweeping saga of identity and belonging.')).toBeInTheDocument()
    })
  })

  it('shows nothing for description when the book has none', async () => {
    render(<BookPageView {...BASE_PROPS} book={makeBook({ description: null })} />)
    await waitFor(() => {
      expect(screen.queryByText(/sweeping saga/)).not.toBeInTheDocument()
    })
  })
})

