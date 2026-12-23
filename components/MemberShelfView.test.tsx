// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MemberShelfView from './MemberShelfView'
import { useMember } from '@/lib/MemberContext'
import type { Member, ShelfEntry, Book, Meeting } from '@/lib/types'

let mockSearchParams = { get: (_key: string) => null as string | null, toString: () => '' }
const mockReplace = vi.fn()

vi.mock('next/navigation', () => ({
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ replace: mockReplace }),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}))

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(),
}))

vi.mock('./SignInPrompt', () => ({
  default: ({ action }: { action: string }) => <div data-testid="sign-in-prompt">{action}</div>,
}))

vi.mock('./BookPreview', () => ({
  default: ({ book, meta }: { book: Book; meta?: React.ReactNode }) => (
    <div data-testid="book-preview">{book.title}{meta}</div>
  ),
}))

vi.mock('./BookPreviewCompact', () => ({
  default: ({ book }: { book: Book }) => <div data-testid="book-preview-compact">{book.title}</div>,
}))

const member: Member = {
  id: 'maya-id',
  name: 'Maya',
  email: 'maya@example.com',
  is_active: true,
  is_admin: false,
  auth_user_id: null,
  created_at: '',
}

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'The Midnight Library',
    author: 'Matt Haig',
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

function makeEntry(overrides: Partial<ShelfEntry> = {}): ShelfEntry {
  return {
    id: 'entry-1',
    member_id: 'maya-id',
    book_id: 'book-1',
    state: 'read',
    rating_tier: null,
    personal_note: null,
    is_visible_to_club: true,
    finished_date: null,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '',
    book: makeBook(),
    ...overrides,
  }
}

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-1',
    date: '2024-01-01',
    status: 'completed',
    host_id: 'maya-id',
    book_id: 'book-1',
    start_time: null,
    date_changed_at: null,
    discussion_notes: null,
    host_notes: null,
    created_at: '',
    book: makeBook(),
    ...overrides,
  }
}

beforeEach(() => {
  mockSearchParams = { get: (_key: string) => null, toString: () => '' }
  mockReplace.mockClear()
  vi.mocked(useMember).mockReturnValue({
    memberId: 'wren-id',
    memberName: 'Wren',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
})

describe('MemberShelfView — self redirect', () => {
  it('redirects to /books when the viewer is the profile owner', () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: 'maya-id',
      memberName: 'Maya',
      isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<MemberShelfView member={member} shelf={[]} />)
    expect(mockReplace).toHaveBeenCalledWith('/books')
  })
})

describe('MemberShelfView — auth gate', () => {
  it('shows sign-in prompt when not authenticated', () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: '',
      memberName: '',
      isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<MemberShelfView member={member} shelf={[]} />)
    expect(screen.getByTestId('sign-in-prompt')).toBeInTheDocument()
    expect(screen.getByTestId('sign-in-prompt').textContent).toContain("Maya's shelf")
  })

  it('shows loading state while auth is resolving', () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: '',
      memberName: '',
      isLoadingAuth: true, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<MemberShelfView member={member} shelf={[]} />)
    expect(screen.getByText(/loading/i)).toBeInTheDocument()
    expect(screen.queryByTestId('sign-in-prompt')).not.toBeInTheDocument()
  })
})

describe('MemberShelfView — heading', () => {
  it('renders possessive heading with member name', () => {
    render(<MemberShelfView member={member} shelf={[]} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent("Maya's Book Shelf")
  })
})

describe('MemberShelfView — breadcrumb', () => {
  it('shows Books breadcrumb by default', () => {
    render(<MemberShelfView member={member} shelf={[]} />)
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(nav).toBeInTheDocument()
    expect(nav.querySelector('a[href="/books"]')).toBeInTheDocument()
  })

  it('shows Club Books breadcrumb when from=club', () => {
    mockSearchParams = { get: (key: string) => key === 'from' ? 'club' : null, toString: () => 'from=club' }
    render(<MemberShelfView member={member} shelf={[]} />)
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(nav.querySelector('a[href="/books?tab=club"]')).toBeInTheDocument()
  })

  it('shows My Book Shelf breadcrumb when from=shelf', () => {
    mockSearchParams = { get: (key: string) => key === 'from' ? 'shelf' : null, toString: () => 'from=shelf' }
    render(<MemberShelfView member={member} shelf={[]} />)
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(nav).toHaveTextContent('My Book Shelf')
  })
})

describe('MemberShelfView — stats line', () => {
  it('shows read count when member has read books', () => {
    const shelf = [makeEntry({ state: 'read' }), makeEntry({ id: 'entry-2', book_id: 'book-2', state: 'read', book: makeBook({ id: 'book-2', title: 'Book 2' }) })]
    render(<MemberShelfView member={member} shelf={shelf} />)
    expect(screen.getByText(/read 2 books/i)).toBeInTheDocument()
  })

  it('uses singular "book" when read count is 1', () => {
    render(<MemberShelfView member={member} shelf={[makeEntry({ state: 'read' })]} />)
    expect(screen.getByText('Read 1 book')).toBeInTheDocument()
  })

  it('shows hosted count when hosted meetings are provided', () => {
    render(<MemberShelfView member={member} shelf={[]} hosted={[makeMeeting(), makeMeeting({ id: 'meeting-2' })]} />)
    expect(screen.getByText(/hosted 2 meetings/i)).toBeInTheDocument()
  })

  it('omits hosted stat when hosted is empty', () => {
    render(<MemberShelfView member={member} shelf={[makeEntry({ state: 'read' })]} hosted={[]} />)
    expect(screen.queryByText(/hosted/i)).not.toBeInTheDocument()
  })

  it('shows suggested count when suggested books are provided', () => {
    const book = makeBook({ id: 'suggested-1', title: 'Suggested Book' })
    render(<MemberShelfView member={member} shelf={[]} suggested={[book]} />)
    expect(screen.getByText(/suggested 1 for the club/i)).toBeInTheDocument()
  })

  it('omits stats line entirely when shelf is empty and no hosted or suggested', () => {
    render(<MemberShelfView member={member} shelf={[]} />)
    expect(screen.queryByText(/read \d/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/hosted/i)).not.toBeInTheDocument()
  })
})

describe('MemberShelfView — currently reading', () => {
  it('shows Currently Reading section when member has a currently_reading entry', () => {
    const entry = makeEntry({ state: 'currently_reading' })
    render(<MemberShelfView member={member} shelf={[entry]} />)
    expect(screen.getByRole('heading', { level: 2, name: /currently reading/i })).toBeInTheDocument()
    expect(screen.getByText('The Midnight Library')).toBeInTheDocument()
  })

  it('does not show Currently Reading section when no such entries exist', () => {
    render(<MemberShelfView member={member} shelf={[makeEntry({ state: 'read' })]} />)
    expect(screen.queryByRole('heading', { level: 2, name: /currently reading/i })).not.toBeInTheDocument()
  })

  it('does not show currently_reading entries in grouped shelf sections', () => {
    const entry = makeEntry({ state: 'currently_reading' })
    render(<MemberShelfView member={member} shelf={[entry]} />)
    // The grouped sections for want_to_read, on_pause, read, left_behind should not include it
    expect(screen.queryByRole('region', { name: /want to read/i })).not.toBeInTheDocument()
    // Only one heading for the book (in Currently Reading)
    const previews = screen.getAllByTestId('book-preview')
    expect(previews).toHaveLength(1)
  })
})

describe('MemberShelfView — what member loves', () => {
  it('shows "What Maya loves" section when member has entries rated 4 or 5', () => {
    const entry = makeEntry({ state: 'read', rating_tier: 5, book: makeBook({ cover_url: 'http://cover.jpg' }) })
    render(<MemberShelfView member={member} shelf={[entry]} />)
    expect(screen.getByRole('heading', { level: 2, name: /what maya loves/i })).toBeInTheDocument()
  })

  it('does not show loves section when no entries have rating_tier >= 4', () => {
    const entry = makeEntry({ state: 'read', rating_tier: 3 })
    render(<MemberShelfView member={member} shelf={[entry]} />)
    expect(screen.queryByRole('heading', { level: 2, name: /what maya loves/i })).not.toBeInTheDocument()
  })

  it('does not show loves section when shelf is empty', () => {
    render(<MemberShelfView member={member} shelf={[]} />)
    expect(screen.queryByRole('heading', { level: 2, name: /what maya loves/i })).not.toBeInTheDocument()
  })

  it('renders accessible link for each loved book', () => {
    const entry = makeEntry({ state: 'read', rating_tier: 4 })
    render(<MemberShelfView member={member} shelf={[entry]} />)
    const link = screen.getByRole('link', { name: /the midnight library by matt haig/i })
    expect(link).toBeInTheDocument()
    expect(link).toHaveAttribute('href', '/books/book-1?from=books')
  })

  it('shows at most 4 loved books', () => {
    const shelf = Array.from({ length: 6 }, (_, i) =>
      makeEntry({
        id: `entry-${i}`,
        book_id: `book-${i}`,
        state: 'read',
        rating_tier: 5,
        book: makeBook({ id: `book-${i}`, title: `Book ${i}` }),
      })
    )
    render(<MemberShelfView member={member} shelf={shelf} />)
    const section = screen.getByRole('region', { name: /what maya loves/i })
    const links = section.querySelectorAll('a')
    expect(links).toHaveLength(4)
  })
})

describe('MemberShelfView — shelf content', () => {
  it('shows empty state message when shelf is empty', () => {
    render(<MemberShelfView member={member} shelf={[]} />)
    expect(screen.getByText(/hasn't shared any books yet/i)).toBeInTheDocument()
  })

  it('renders book title when shelf has entries', () => {
    const entry = makeEntry({ state: 'read', book: makeBook({ title: 'The Midnight Library' }) })
    render(<MemberShelfView member={member} shelf={[entry]} />)
    expect(screen.getByText('The Midnight Library')).toBeInTheDocument()
  })

  it('shows state section heading for entries', () => {
    const entry = makeEntry({ state: 'read' })
    render(<MemberShelfView member={member} shelf={[entry]} />)
    expect(screen.getByRole('heading', { level: 2, name: /read/i })).toBeInTheDocument()
  })

  it('shows rating tier label when entry has a rating', () => {
    const entry = makeEntry({ state: 'read', rating_tier: 5 })
    render(<MemberShelfView member={member} shelf={[entry]} />)
    expect(screen.getByText(/stayed with me/i)).toBeInTheDocument()
  })

  it('does not show edit or remove controls', () => {
    const entry = makeEntry({ state: 'read' })
    render(<MemberShelfView member={member} shelf={[entry]} />)
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /remove/i })).not.toBeInTheDocument()
  })
})

describe('MemberShelfView — collapse/expand', () => {
  function makeReadEntries(count: number): ShelfEntry[] {
    return Array.from({ length: count }, (_, i) =>
      makeEntry({
        id: `entry-${i}`,
        book_id: `book-${i}`,
        state: 'read',
        book: makeBook({ id: `book-${i}`, title: `Book ${i}` }),
      })
    )
  }

  it('shows all entries when read count is at or below collapse threshold', () => {
    const shelf = makeReadEntries(6)
    render(<MemberShelfView member={member} shelf={shelf} />)
    expect(screen.getAllByTestId('book-preview')).toHaveLength(6)
    expect(screen.queryByRole('button', { name: /show all/i })).not.toBeInTheDocument()
  })

  it('collapses read section when entries exceed threshold', () => {
    const shelf = makeReadEntries(8)
    render(<MemberShelfView member={member} shelf={shelf} />)
    expect(screen.getAllByTestId('book-preview')).toHaveLength(6)
    expect(screen.getByRole('button', { name: /show all 8 books/i })).toBeInTheDocument()
  })

  it('expands read section when expand button is clicked', async () => {
    const user = userEvent.setup()
    const shelf = makeReadEntries(8)
    render(<MemberShelfView member={member} shelf={shelf} />)
    await user.click(screen.getByRole('button', { name: /show all 8 books/i }))
    expect(screen.getAllByTestId('book-preview')).toHaveLength(8)
    expect(screen.getByRole('button', { name: /show fewer/i })).toBeInTheDocument()
  })
})

describe('MemberShelfView — suggested for the club', () => {
  it('shows Suggested for the club section when suggested books are provided', () => {
    const book = makeBook({ id: 'suggested-1', title: 'A Suggested Book' })
    render(<MemberShelfView member={member} shelf={[]} suggested={[book]} />)
    expect(screen.getByRole('heading', { level: 2, name: /suggested for the club/i })).toBeInTheDocument()
    expect(screen.getByTestId('book-preview-compact')).toBeInTheDocument()
    expect(screen.getByText('A Suggested Book')).toBeInTheDocument()
  })

  it('does not show suggested section when suggested is empty', () => {
    render(<MemberShelfView member={member} shelf={[]} suggested={[]} />)
    expect(screen.queryByRole('heading', { level: 2, name: /suggested for the club/i })).not.toBeInTheDocument()
  })

  it('does not show empty state when shelf is empty but suggested books exist', () => {
    const book = makeBook({ id: 'suggested-1', title: 'A Suggested Book' })
    render(<MemberShelfView member={member} shelf={[]} suggested={[book]} />)
    expect(screen.queryByText(/hasn't shared any books yet/i)).not.toBeInTheDocument()
  })
})
