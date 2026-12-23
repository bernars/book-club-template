// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BookPreview from './BookPreview'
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

describe('BookPreview', () => {
  it('renders title and author', () => {
    render(<BookPreview book={makeBook()} />)
    expect(screen.getByText('Test Book')).toBeInTheDocument()
    expect(screen.getByText('Test Author')).toBeInTheDocument()
  })

  it('title links to /books/[bookId]', () => {
    render(<BookPreview book={makeBook({ id: 'abc' })} />)
    const link = screen.getByRole('link', { name: 'Test Book' })
    expect(link).toHaveAttribute('href', '/books/abc')
  })

  it('uses custom href when provided', () => {
    render(<BookPreview book={makeBook({ id: 'abc' })} href="/custom/link" />)
    const link = screen.getByRole('link', { name: 'Test Book' })
    expect(link).toHaveAttribute('href', '/custom/link')
  })

  it('shows NON-FICTION badge when is_nonfiction=true', () => {
    render(<BookPreview book={makeBook({ is_nonfiction: true })} />)
    expect(screen.getByText('NON-FICTION')).toBeInTheDocument()
  })

  it('does not show NON-FICTION badge when is_nonfiction=false', () => {
    render(<BookPreview book={makeBook()} />)
    expect(screen.queryByText('NON-FICTION')).not.toBeInTheDocument()
  })

  it('shows UP FOR A VOTE badge for up-for-vote status', () => {
    const status: ClubStatus = { type: 'up-for-vote' }
    render(<BookPreview book={makeBook()} clubStatus={status} />)
    expect(screen.getByText('UP FOR A VOTE')).toBeInTheDocument()
  })

  it('shows club-selection badge', () => {
    const status: ClubStatus = { type: 'club-selection', date: '2026-03-01' }
    render(<BookPreview book={makeBook()} clubStatus={status} />)
    expect(screen.getByText('CLUB SELECTION · MAR 2026')).toBeInTheDocument()
  })

  it('does not show Details toggle when no description', () => {
    render(<BookPreview book={makeBook({ description: null })} />)
    expect(screen.queryByRole('button', { name: /Details/i })).not.toBeInTheDocument()
  })

  it('shows Details toggle when description exists', () => {
    render(<BookPreview book={makeBook({ description: 'A fascinating book about things.' })} />)
    expect(screen.getByRole('button', { name: /Details/i })).toBeInTheDocument()
  })

  it('clicking Details toggle reveals description', async () => {
    render(<BookPreview book={makeBook({ description: 'A fascinating book about things.' })} />)
    const toggle = screen.getByRole('button', { name: /Details/i })
    expect(screen.queryByText('A fascinating book about things.')).not.toBeInTheDocument()
    await userEvent.click(toggle)
    expect(screen.getByText('A fascinating book about things.')).toBeInTheDocument()
  })

  it('clicking Details toggle again hides description', async () => {
    render(<BookPreview book={makeBook({ description: 'A fascinating book about things.' })} />)
    const toggle = screen.getByRole('button', { name: /Details/i })
    await userEvent.click(toggle)
    expect(screen.getByText('A fascinating book about things.')).toBeInTheDocument()
    await userEvent.click(toggle)
    expect(screen.queryByText('A fascinating book about things.')).not.toBeInTheDocument()
  })

  it('renders meta slot when provided', () => {
    render(
      <BookPreview
        book={makeBook()}
        meta={<span data-testid="meta-content">Meta text</span>}
      />
    )
    expect(screen.getByTestId('meta-content')).toBeInTheDocument()
  })

  it('renders actions slot when provided', () => {
    render(
      <BookPreview
        book={makeBook()}
        actions={<button>Do action</button>}
      />
    )
    expect(screen.getByRole('button', { name: 'Do action' })).toBeInTheDocument()
  })

  it('noShell: renders content without card wrapper class', () => {
    const { container } = render(<BookPreview book={makeBook()} noShell />)
    // Without noShell, there would be a rounded-xl div; with noShell the outer element
    // is the flex container directly — check the outer div doesn't have rounded-xl
    const outer = container.firstChild as HTMLElement
    expect(outer).not.toHaveClass('rounded-xl')
  })

  it('without noShell: renders card wrapper', () => {
    const { container } = render(<BookPreview book={makeBook()} />)
    const outer = container.firstChild as HTMLElement
    expect(outer).toHaveClass('rounded-xl')
  })
})
