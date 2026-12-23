// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BooksTabView from './BooksTabView'
import type { Book, BookInterest, Meeting } from '@/lib/types'
import { useMember } from '@/lib/MemberContext'

// ── Mocks ──────────────────────────────────────────────────────────────────────

const mockRefresh = vi.fn()
const mockReplace = vi.fn()
let currentParams = new URLSearchParams()

/** Sets what useSearchParams returns for the next render (the URL-driven filters). */
function setSearchParams(query: string) {
  currentParams = new URLSearchParams(query)
}

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ refresh: mockRefresh, replace: mockReplace })),
  useSearchParams: vi.fn(() => currentParams),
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
  isAutoHidden: vi.fn(() => false),
  removeBookInterest: vi.fn(),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}))

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

vi.mock('./SuggestBookForm', () => ({
  default: () => <div data-testid="suggest-book-form" />,
}))

vi.mock('./BookInterestButton', () => ({
  default: () => null,
}))

import { removeBookInterest, isAutoHidden } from '@/lib/data'

// ── Fixtures ───────────────────────────────────────────────────────────────────

function makeInterest(memberId: string, isInterested = true): BookInterest {
  return {
    id: `interest-${memberId}`,
    book_id: 'book-1',
    member_id: memberId,
    is_interested: isInterested,
    already_read: false,
    dismissed: false,
    read_note: null,
    created_at: '',
  }
}

// Default created_at is recent so books appear under the default '2months' recency filter
function recentIso(daysAgo = 7): string {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  return d.toISOString()
}

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Test Book',
    author: 'Test Author',
    cover_url: null,
    description: null,
    source: null,
    suggested_by: 'member-1',
    suggestion_note: null,
    is_nonfiction: false,
    archived: false,
    created_at: recentIso(7),
    interests: [makeInterest('member-1')],
    ...overrides,
  }
}

const defaultProps = { pastReads: [] as Meeting[], suggestions: [], readBookIds: [] }

beforeEach(() => {
  vi.clearAllMocks()
  mockRefresh.mockReset()
  mockReplace.mockReset()
  currentParams = new URLSearchParams()
  vi.mocked(removeBookInterest).mockResolvedValue({ error: null })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }))
  vi.mocked(useMember).mockReturnValue({
    memberId: 'member-1',
    memberName: 'Alice',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
})

// ── Filter chips render ─────────────────────────────────────────────────────────

describe('BooksTabView — filter chips', () => {
  it('renders All, Fiction, and Nonfiction filter chips', () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    expect(screen.getByRole('button', { name: /^All$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Fiction$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Nonfiction$/i })).toBeInTheDocument()
  })

  it('renders the "Haven\'t weighed in" chip when signed in', () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    expect(
      screen.getByRole('button', { name: /Haven't weighed in/i })
    ).toBeInTheDocument()
  })

  it('does not render the "Haven\'t weighed in" chip when signed out', () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: '',
      memberName: '',
      isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    expect(
      screen.queryByRole('button', { name: /Haven't weighed in/i })
    ).not.toBeInTheDocument()
  })

  it('marks "All" as pressed by default', () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    expect(screen.getByRole('button', { name: /^All$/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^Fiction$/i })).toHaveAttribute('aria-pressed', 'false')
  })
})

// ── Recency filter chips ───────────────────────────────────────────────────────

describe('BooksTabView — recency filter chips', () => {
  it('renders the three recency options', () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    expect(screen.getByRole('button', { name: /In the last month/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /In the last 2 months/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /All time/i })).toBeInTheDocument()
  })

  it('defaults to "In the last 2 months" pressed', () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    expect(screen.getByRole('button', { name: /In the last 2 months/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /All time/i })).toHaveAttribute('aria-pressed', 'false')
  })

  it('hides books older than 2 months by default', () => {
    const old = makeBook({ id: 'b1', title: 'Old Book', created_at: recentIso(100) })
    const recent = makeBook({ id: 'b2', title: 'Recent Book', created_at: recentIso(7) })
    render(<BooksTabView {...defaultProps} suggestions={[old, recent]} />)
    expect(screen.getByText('Recent Book')).toBeInTheDocument()
    expect(screen.queryByText('Old Book')).not.toBeInTheDocument()
  })

  it('shows all books when the URL has within=all', () => {
    setSearchParams('within=all')
    const old = makeBook({ id: 'b1', title: 'Old Book', created_at: recentIso(100) })
    const recent = makeBook({ id: 'b2', title: 'Recent Book', created_at: recentIso(7) })
    render(<BooksTabView {...defaultProps} suggestions={[old, recent]} />)
    expect(screen.getByText('Old Book')).toBeInTheDocument()
    expect(screen.getByText('Recent Book')).toBeInTheDocument()
  })

  it('writes within=all to the URL when "All time" is clicked', async () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    await userEvent.click(screen.getByRole('button', { name: /All time/i }))
    expect(mockReplace).toHaveBeenCalledWith('/books?within=all', { scroll: false })
  })

  it('clears the recency param (returns to default) when "In the last 2 months" is clicked', async () => {
    setSearchParams('within=all')
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    await userEvent.click(screen.getByRole('button', { name: /In the last 2 months/i }))
    expect(mockReplace).toHaveBeenCalledWith('/books', { scroll: false })
  })
})

// ── Fiction/nonfiction filter ──────────────────────────────────────────────────

describe('BooksTabView — fiction/nonfiction filter', () => {
  it('shows only nonfiction books when the URL has fiction=nonfiction', () => {
    setSearchParams('fiction=nonfiction')
    const fiction = makeBook({ id: 'b1', title: 'Fiction Book', is_nonfiction: false })
    const nonfiction = makeBook({ id: 'b2', title: 'Nonfiction Book', is_nonfiction: true, interests: [makeInterest('member-1')] })
    render(<BooksTabView {...defaultProps} suggestions={[fiction, nonfiction]} />)
    expect(screen.getByText('Nonfiction Book')).toBeInTheDocument()
    expect(screen.queryByText('Fiction Book')).not.toBeInTheDocument()
  })

  it('shows only fiction books when the URL has fiction=fiction', () => {
    setSearchParams('fiction=fiction')
    const fiction = makeBook({ id: 'b1', title: 'Fiction Book', is_nonfiction: false })
    const nonfiction = makeBook({ id: 'b2', title: 'Nonfiction Book', is_nonfiction: true, interests: [makeInterest('member-1')] })
    render(<BooksTabView {...defaultProps} suggestions={[fiction, nonfiction]} />)
    expect(screen.getByText('Fiction Book')).toBeInTheDocument()
    expect(screen.queryByText('Nonfiction Book')).not.toBeInTheDocument()
  })

  it('writes fiction=fiction to the URL when the Fiction chip is clicked', async () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    await userEvent.click(screen.getByRole('button', { name: /^Fiction$/i }))
    expect(mockReplace).toHaveBeenCalledWith('/books?fiction=fiction', { scroll: false })
  })
})

// ── "Haven't weighed in" filter ────────────────────────────────────────────────

describe('BooksTabView — haven\'t weighed in filter', () => {
  it('hides books the current member has already expressed interest in when the URL has unweighed=1', () => {
    setSearchParams('unweighed=1')
    const weighed = makeBook({
      id: 'b1',
      title: 'Already Interested',
      interests: [makeInterest('member-1')],
    })
    const unweighed = makeBook({
      id: 'b2',
      title: 'Not Yet Weighed In',
      interests: [],
    })
    render(<BooksTabView {...defaultProps} suggestions={[weighed, unweighed]} />)
    expect(screen.getByText('Not Yet Weighed In')).toBeInTheDocument()
    expect(screen.queryByText('Already Interested')).not.toBeInTheDocument()
  })

  it('writes unweighed=1 to the URL when the "Haven\'t weighed in" chip is clicked', async () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    await userEvent.click(screen.getByRole('button', { name: /Haven't weighed in/i }))
    expect(mockReplace).toHaveBeenCalledWith('/books?unweighed=1', { scroll: false })
  })
})

// ── Sort: recently added ───────────────────────────────────────────────────────

describe('BooksTabView — sort by recently added', () => {
  it('shows most recently suggested books first', () => {
    const older = makeBook({
      id: 'b1',
      title: 'Older Suggestion',
      created_at: recentIso(30),
      interests: [makeInterest('member-1')],
    })
    const newer = makeBook({
      id: 'b2',
      title: 'Newer Suggestion',
      created_at: recentIso(7),
      interests: [makeInterest('member-2')],
    })
    render(<BooksTabView {...defaultProps} suggestions={[older, newer]} />)
    const cards = screen.getAllByText(/Suggestion/)
    expect(cards[0].textContent).toBe('Newer Suggestion')
    expect(cards[1].textContent).toBe('Older Suggestion')
  })
})

// ── Low interest collapse ──────────────────────────────────────────────────────

describe('BooksTabView — low interest collapse', () => {
  beforeEach(() => {
    vi.mocked(isAutoHidden).mockImplementation((book) => !!(book as { id?: string }).id?.startsWith('dormant-'))
  })

  it('shows the Low interest toggle when dormant books exist', () => {
    const dormant = makeBook({ id: 'dormant-1', title: 'Dormant Book' })
    render(<BooksTabView {...defaultProps} suggestions={[dormant]} />)
    expect(screen.getByRole('button', { name: /Low interest/i })).toBeInTheDocument()
  })

  it('does not show dormant books by default', () => {
    const dormant = makeBook({ id: 'dormant-1', title: 'Dormant Book' })
    render(<BooksTabView {...defaultProps} suggestions={[dormant]} />)
    expect(screen.queryByText('Dormant Book')).not.toBeInTheDocument()
  })

  it('reveals dormant books after clicking the toggle', async () => {
    const dormant = makeBook({ id: 'dormant-1', title: 'Dormant Book' })
    render(<BooksTabView {...defaultProps} suggestions={[dormant]} />)
    await userEvent.click(screen.getByRole('button', { name: /Low interest/i }))
    expect(screen.getByText('Dormant Book')).toBeInTheDocument()
  })

  it('shows the count of dormant books in the toggle label', () => {
    const d1 = makeBook({ id: 'dormant-1', title: 'Dormant 1' })
    const d2 = makeBook({ id: 'dormant-2', title: 'Dormant 2', interests: [] })
    render(<BooksTabView {...defaultProps} suggestions={[d1, d2]} />)
    expect(screen.getByRole('button', { name: /Low interest \(2\)/i })).toBeInTheDocument()
  })
})

// ── "You've read this" indicator ──────────────────────────────────────────────

describe('BooksTabView — book detail links carry Club tab context', () => {
  it('links a suggestion to its book page with from=club so the breadcrumb returns to the Club tab', () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook({ id: 'book-1', title: 'Test Book' })]} />)
    expect(screen.getByRole('link', { name: /Test Book/i })).toHaveAttribute(
      'href',
      '/books/book-1?from=club'
    )
  })

  it('threads active filters onto the book link so the breadcrumb restores the filtered view', () => {
    setSearchParams('tab=club&within=all&fiction=fiction')
    render(<BooksTabView {...defaultProps} suggestions={[makeBook({ id: 'book-1', title: 'Test Book', is_nonfiction: false, created_at: recentIso(200) })]} />)
    expect(screen.getByRole('link', { name: /Test Book/i })).toHaveAttribute(
      'href',
      '/books/book-1?from=club&fiction=fiction&within=all'
    )
  })
})

describe('BooksTabView — you\'ve read this indicator', () => {
  it('shows "You\'ve read this" when the current member has a finished shelf entry', () => {
    const book = makeBook({ id: 'book-1' })
    const shelfEntry = {
      id: 'entry-1',
      book_id: 'book-1',
      member_id: 'member-1',
      state: 'read' as const,
      is_visible_to_club: true,
      rating_tier: null,
      finished_date: null,
      personal_note: null,
      updated_at: '',
      created_at: '',
      member: { id: 'member-1', name: 'Alice' },
    }
    render(<BooksTabView {...defaultProps} suggestions={[book]} clubShelfEntries={[shelfEntry]} />)
    expect(screen.getByText("You've read this")).toBeInTheDocument()
  })

  it('shows "You\'ve read this" when the current member has already_read on their interest row', () => {
    const book = makeBook({
      id: 'book-1',
      interests: [{ ...makeInterest('member-1'), already_read: true }],
    })
    render(<BooksTabView {...defaultProps} suggestions={[book]} />)
    expect(screen.getByText("You've read this")).toBeInTheDocument()
  })

  it('does not show "You\'ve read this" for shelf entries belonging to other members', () => {
    const book = makeBook({ id: 'book-1' })
    const otherEntry = {
      id: 'entry-2',
      book_id: 'book-1',
      member_id: 'member-2',
      state: 'read' as const,
      is_visible_to_club: true,
      rating_tier: null,
      finished_date: null,
      personal_note: null,
      updated_at: '',
      created_at: '',
      member: { id: 'member-2', name: 'Bob' },
    }
    render(<BooksTabView {...defaultProps} suggestions={[book]} clubShelfEntries={[otherEntry]} />)
    expect(screen.queryByText("You've read this")).not.toBeInTheDocument()
  })
})

// ── Withdraw button visibility ─────────────────────────────────────────────────

describe('BooksTabView — withdraw button visibility', () => {
  it('shows "Withdraw my suggestion" when current member is the sole supporter', () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    expect(
      screen.getByRole('button', { name: /Withdraw my suggestion/i })
    ).toBeInTheDocument()
  })

  it('hides "Withdraw my suggestion" when another member is also interested', () => {
    const book = makeBook({
      interests: [makeInterest('member-1'), makeInterest('member-2')],
    })
    render(<BooksTabView {...defaultProps} suggestions={[book]} />)
    expect(
      screen.queryByRole('button', { name: /Withdraw my suggestion/i })
    ).not.toBeInTheDocument()
  })

  it('hides "Withdraw my suggestion" when the book was suggested by someone else', () => {
    const book = makeBook({ suggested_by: 'member-2' })
    render(<BooksTabView {...defaultProps} suggestions={[book]} />)
    expect(
      screen.queryByRole('button', { name: /Withdraw my suggestion/i })
    ).not.toBeInTheDocument()
  })
})

// ── Withdraw action ────────────────────────────────────────────────────────────

describe('BooksTabView — withdraw action', () => {
  // Archiving first means a failure there leaves nothing changed, so the
  // message can say so, and trying again works (#227).
  it('archives the book before removing the interest', async () => {
    const order: string[] = []
    vi.mocked(fetch).mockImplementation(async () => {
      order.push('archive')
      return { ok: true, json: async () => ({}) } as Response
    })
    vi.mocked(removeBookInterest).mockImplementation(async () => {
      order.push('interest')
      return { error: null }
    })
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    await userEvent.click(screen.getByRole('button', { name: /Withdraw my suggestion/i }))
    await waitFor(() => expect(order).toEqual(['archive', 'interest']))
  })

  it('changes nothing and says so when archiving fails', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, json: async () => ({}) } as Response)
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    await userEvent.click(screen.getByRole('button', { name: /Withdraw my suggestion/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Your suggestion wasn't withdrawn, so nothing has changed. Select Withdraw my suggestion again."
    )
    expect(removeBookInterest).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Withdraw my suggestion/i })).toBeEnabled()
  })

  // The book is already out of the suggestions; a leftover interest row is
  // hidden while the book is archived, so this still counts as withdrawn.
  it('still shows the suggestion as withdrawn if removing the interest fails afterwards', async () => {
    vi.mocked(removeBookInterest).mockResolvedValue({ error: 'db error' })
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    await userEvent.click(screen.getByRole('button', { name: /Withdraw my suggestion/i }))
    expect(await screen.findByText('✓ Suggestion withdrawn.')).toBeInTheDocument()
  })

  it('calls removeBookInterest and PATCH /api/books/[id], then refreshes and shows confirmation', async () => {
    render(<BooksTabView {...defaultProps} suggestions={[makeBook()]} />)
    await userEvent.click(screen.getByRole('button', { name: /Withdraw my suggestion/i }))
    await waitFor(() => {
      expect(removeBookInterest).toHaveBeenCalledWith('book-1', 'member-1')
      expect(fetch).toHaveBeenCalledWith('/api/books/book-1', expect.objectContaining({ method: 'PATCH' }))
      expect(mockRefresh).toHaveBeenCalledOnce()
      expect(screen.getByText('✓ Suggestion withdrawn.')).toBeInTheDocument()
    })
  })
})
