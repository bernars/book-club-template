// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BookInterestButton from './BookInterestButton'
import type { BookInterest } from '@/lib/types'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const mockRefresh = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ refresh: mockRefresh })),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>{children}</a>
  ),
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
  addBookInterest: vi.fn(),
  removeBookInterest: vi.fn(),
}))

import { useMember } from '@/lib/MemberContext'
import { addBookInterest, removeBookInterest } from '@/lib/data'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeInterest(memberId: string, name: string, isInterested = true): BookInterest {
  return {
    id: `interest-${memberId}`,
    book_id: 'book-1',
    member_id: memberId,
    is_interested: isInterested,
    already_read: false,
    dismissed: false,
    read_note: null,
    created_at: '',
    member: { id: memberId, name, email: '', is_active: true, is_admin: false, auth_user_id: null, created_at: '' },
  }
}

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
  vi.mocked(addBookInterest).mockResolvedValue(makeInterest('member-1', 'Alice'))
  vi.mocked(removeBookInterest).mockResolvedValue({ error: null })
})

// ── Interest count display ─────────────────────────────────────────────────────

describe('BookInterestButton — interest count display', () => {
  it('shows nothing when there are no interested members', () => {
    render(<BookInterestButton bookId="book-1" initialInterests={[]} />)
    expect(screen.queryByText(/interested/)).not.toBeInTheDocument()
  })

  it('shows "1 interested: Alice" with a profile link when one member is interested', () => {
    render(
      <BookInterestButton
        bookId="book-1"
        initialInterests={[makeInterest('member-1', 'Alice')]}
      />
    )
    expect(screen.getByText(/1 interested/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Alice' })
    expect(link).toHaveAttribute('href', '/members/member-1')
  })

  it('shows "2 interested: Alice and Bob" with profile links for two interested members', () => {
    render(
      <BookInterestButton
        bookId="book-1"
        initialInterests={[
          makeInterest('member-1', 'Alice'),
          makeInterest('member-2', 'Bob'),
        ]}
      />
    )
    expect(screen.getByText(/2 interested/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Alice' })).toHaveAttribute('href', '/members/member-1')
    expect(screen.getByRole('link', { name: 'Bob' })).toHaveAttribute('href', '/members/member-2')
  })

  it('does not count interests where is_interested is false', () => {
    render(
      <BookInterestButton
        bookId="book-1"
        initialInterests={[makeInterest('member-1', 'Alice', false)]}
      />
    )
    expect(screen.queryByText(/interested/)).not.toBeInTheDocument()
  })
})

// ── Sign-in gate ───────────────────────────────────────────────────────────────

describe('BookInterestButton — unauthenticated', () => {
  it('shows a sign-in prompt when no memberId is set', () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: '',
      memberName: '',
      isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<BookInterestButton bookId="book-1" initialInterests={[]} />)
    expect(screen.getByRole('button', { name: /Sign in to mark your interest/i })).toBeInTheDocument()
  })
})

// ── Toggle button ──────────────────────────────────────────────────────────────

describe('BookInterestButton — toggle button', () => {
  it('shows the "+ We should read this!" button when not yet interested', () => {
    render(<BookInterestButton bookId="book-1" initialInterests={[]} />)
    expect(screen.getByRole('button', { name: /Mark my interest in this book/i })).toBeInTheDocument()
  })

  it('shows "Interested ✓" when the signed-in member is already interested', () => {
    render(
      <BookInterestButton
        bookId="book-1"
        initialInterests={[makeInterest('member-1', 'Alice')]}
      />
    )
    expect(screen.getByRole('button', { name: /Remove my interest in this book/i })).toBeInTheDocument()
  })
})

// ── Adding interest ────────────────────────────────────────────────────────────

describe('BookInterestButton — adding interest', () => {
  it('calls addBookInterest and router.refresh() on click', async () => {
    render(<BookInterestButton bookId="book-1" initialInterests={[]} />)
    await userEvent.click(screen.getByRole('button', { name: /Mark my interest in this book/i }))
    await waitFor(() => {
      expect(addBookInterest).toHaveBeenCalledWith('book-1', 'member-1')
      expect(mockRefresh).toHaveBeenCalledOnce()
    })
  })
})

// ── Removing interest ─────────────────────────────────────────────────────────

describe('BookInterestButton — removing interest', () => {
  // Marking interest only records the interest. Archived books never reach this
  // button; bringing one back into the pool goes through "suggest this book"
  // (POST /api/books/[id]/suggest), so the button never edits the book (#227).
  it('does not edit the book when marking interest', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.mocked(addBookInterest).mockResolvedValue(makeInterest('member-1', 'Alice'))
    render(<BookInterestButton bookId="book-1" initialInterests={[]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Mark my interest in this book' }))
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('calls removeBookInterest and router.refresh() on click', async () => {
    render(
      <BookInterestButton
        bookId="book-1"
        initialInterests={[makeInterest('member-1', 'Alice')]}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /Remove my interest in this book/i }))
    await waitFor(() => {
      expect(removeBookInterest).toHaveBeenCalledWith('book-1', 'member-1')
      expect(mockRefresh).toHaveBeenCalledOnce()
    })
  })
})

// ── Loading state ──────────────────────────────────────────────────────────────

describe('BookInterestButton — loading state', () => {
  it('disables the button while loading', async () => {
    vi.mocked(addBookInterest).mockReturnValue(new Promise(() => {}))
    render(<BookInterestButton bookId="book-1" initialInterests={[]} />)
    await userEvent.click(screen.getByRole('button', { name: /Mark my interest in this book/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Mark my interest in this book/i })).toBeDisabled()
    })
  })
})

// Both used to say "Something went wrong — please try again." (#231).
describe('BookInterestButton — failures', () => {
  it('says marking interest failed and nothing changed', async () => {
    vi.mocked(addBookInterest).mockResolvedValue(null as never)
    render(<BookInterestButton bookId="book-1" initialInterests={[]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Mark my interest in this book' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your interest wasn\'t saved, so nothing has changed. Select "We should read this!" again.',
    )
  })

  it("says removing interest failed and you're still marked", async () => {
    vi.mocked(removeBookInterest).mockResolvedValue({ error: 'boom' })
    render(<BookInterestButton bookId="book-1" initialInterests={[makeInterest('member-1', 'Alice')]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Remove my interest in this book' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your interest wasn\'t removed, so you\'re still marked as interested. Select "Interested" again to remove it.',
    )
  })
})
