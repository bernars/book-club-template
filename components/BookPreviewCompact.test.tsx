// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import BookPreviewCompact from './BookPreviewCompact'
import type { Book, ClubStatus } from '@/lib/types'

vi.mock('next/link', () => ({
  default: ({ href, children, className, style }: { href: string; children: React.ReactNode; className?: string; style?: React.CSSProperties }) => (
    <a href={href} className={className} style={style}>{children}</a>
  ),
}))

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Test Book',
    author: 'Test Author',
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

describe('BookPreviewCompact', () => {
  it('renders title and author', () => {
    render(<BookPreviewCompact book={makeBook()} />)
    expect(screen.getByText('Test Book')).toBeInTheDocument()
    expect(screen.getByText('Test Author')).toBeInTheDocument()
  })

  it('title links to /books/[bookId] by default', () => {
    render(<BookPreviewCompact book={makeBook({ id: 'abc' })} />)
    const link = screen.getByRole('link', { name: 'Test Book' })
    expect(link).toHaveAttribute('href', '/books/abc')
  })

  it('noLink: title renders as text, no link', () => {
    render(<BookPreviewCompact book={makeBook()} noLink />)
    expect(screen.queryByRole('link', { name: 'Test Book' })).not.toBeInTheDocument()
    expect(screen.getByText('Test Book')).toBeInTheDocument()
  })

  it('compact prop renders without throwing', () => {
    expect(() => render(<BookPreviewCompact book={makeBook()} compact />)).not.toThrow()
  })

  it('shows NON-FICTION badge when is_nonfiction=true', () => {
    render(<BookPreviewCompact book={makeBook({ is_nonfiction: true })} />)
    expect(screen.getByText('NON-FICTION')).toBeInTheDocument()
  })

  it('does not show NON-FICTION badge when is_nonfiction=false', () => {
    render(<BookPreviewCompact book={makeBook({ is_nonfiction: false })} />)
    expect(screen.queryByText('NON-FICTION')).not.toBeInTheDocument()
  })

  it('shows CURRENT CLUB PICK badge for current-pick status', () => {
    const status: ClubStatus = { type: 'current-pick' }
    render(<BookPreviewCompact book={makeBook()} clubStatus={status} />)
    expect(screen.getByText('CURRENT CLUB PICK')).toBeInTheDocument()
  })

  it('shows UP FOR A VOTE badge for up-for-vote status', () => {
    const status: ClubStatus = { type: 'up-for-vote' }
    render(<BookPreviewCompact book={makeBook()} clubStatus={status} />)
    expect(screen.getByText('UP FOR A VOTE')).toBeInTheDocument()
  })

  it('shows CLUB SELECTION badge with month and year for club-selection status', () => {
    const status: ClubStatus = { type: 'club-selection', date: '2024-01-01' }
    render(<BookPreviewCompact book={makeBook()} clubStatus={status} />)
    expect(screen.getByText('CLUB SELECTION · JAN 2024')).toBeInTheDocument()
  })

  it('renders footer slot when provided', () => {
    render(
      <BookPreviewCompact
        book={makeBook()}
        footer={<span data-testid="footer-content">Footer text</span>}
      />
    )
    expect(screen.getByTestId('footer-content')).toBeInTheDocument()
  })

  it('uses custom href when provided', () => {
    render(<BookPreviewCompact book={makeBook({ id: 'abc' })} href="/custom/path" />)
    const link = screen.getByRole('link', { name: 'Test Book' })
    expect(link).toHaveAttribute('href', '/custom/path')
  })
})
