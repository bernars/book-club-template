// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import ShelfBookCard from './ShelfBookCard'
import type { ShelfEntry, Book } from '@/lib/types'

// ── Mocks ──────────────────────────────────────────────────────────────────────

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn() })),
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}))

vi.mock('./BookPreview', () => ({
  default: ({ book, meta, actions }: { book: Book; meta?: React.ReactNode; actions?: React.ReactNode }) => (
    <div data-testid="book-preview">
      {book.title}
      {meta}
      {actions}
    </div>
  ),
}))

vi.mock('./ShelfAddSheet', () => ({
  default: () => <div data-testid="shelf-add-sheet" />,
}))

vi.mock('./ReadStatus', () => ({
  default: ({ members }: { members: { id: string; name: string }[] }) => (
    <div data-testid="read-status">{members.map(m => m.name).join(', ')}</div>
  ),
}))

// ── Fixtures ───────────────────────────────────────────────────────────────────

function makeEntry(overrides: Partial<ShelfEntry> = {}): ShelfEntry {
  return {
    id: 'entry-1',
    member_id: 'member-1',
    book_id: 'book-1',
    state: 'want_to_read',
    rating_tier: null,
    is_visible_to_club: true,
    personal_note: null,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    finished_date: null,
    tags: [],
    book: {
      id: 'book-1',
      title: 'The Dispossessed',
      author: 'Ursula K. Le Guin',
      cover_url: null,
      description: null,
      is_nonfiction: false,
      source: null,
      suggested_by: null,
      suggestion_note: null,
      archived: false,
      created_at: '2024-01-01T00:00:00Z',
    },
    ...overrides,
  }
}

const mockHandlers = {
  onUpdated: vi.fn(),
  onRemoved: vi.fn(),
}

beforeEach(() => {
  vi.clearAllMocks()
})

// ── Mobile compact card ────────────────────────────────────────────────────────

describe('ShelfBookCard — mobile compact card', () => {
  it('renders title, author, and genre in the compact card', () => {
    render(<ShelfBookCard entry={makeEntry()} {...mockHandlers} />)
    const link = screen.getByRole('link', { name: /The Dispossessed by Ursula K. Le Guin/i })
    expect(link).toBeDefined()
    expect(link.textContent).toContain('The Dispossessed')
    expect(link.textContent).toContain('Ursula K. Le Guin · Fiction')
  })

  it('shows Non-fiction genre label for non-fiction books', () => {
    const entry = makeEntry({ book: { ...makeEntry().book!, is_nonfiction: true } })
    render(<ShelfBookCard entry={entry} {...mockHandlers} />)
    const link = screen.getByRole('link', { name: /The Dispossessed by Ursula K. Le Guin/i })
    expect(link.textContent).toContain('Non-fiction')
  })

  it('links the compact card to the book detail page', () => {
    render(<ShelfBookCard entry={makeEntry()} {...mockHandlers} />)
    const link = screen.getByRole('link', { name: /The Dispossessed by Ursula K. Le Guin/i })
    expect(link).toHaveAttribute('href', '/books/book-1?from=books')
  })

  it('renders the desktop BookPreview alongside the compact card', () => {
    render(<ShelfBookCard entry={makeEntry()} {...mockHandlers} />)
    expect(screen.getByTestId('book-preview')).toBeDefined()
  })
})

// ── Social line ────────────────────────────────────────────────────────────────

describe('ShelfBookCard — social line', () => {
  it('shows no social line when there are no club readers or reading members', () => {
    render(<ShelfBookCard entry={makeEntry()} {...mockHandlers} />)
    // No social text in the compact link
    const link = screen.getByRole('link', { name: /The Dispossessed/i })
    expect(link.textContent).not.toContain('reading')
    expect(link.textContent).not.toContain('has read')
  })

  it('shows "Name is reading" when one member is reading', () => {
    render(
      <ShelfBookCard
        entry={makeEntry()}
        clubReading={[{ id: 'm2', name: 'Maya' }]}
        {...mockHandlers}
      />
    )
    const link = screen.getByRole('link', { name: /The Dispossessed/i })
    expect(link.textContent).toContain('Maya is reading')
  })

  it('shows "Name has read" when one member has finished', () => {
    render(
      <ShelfBookCard
        entry={makeEntry()}
        clubFinished={[{ id: 'm2', name: 'Nora' }]}
        {...mockHandlers}
      />
    )
    const link = screen.getByRole('link', { name: /The Dispossessed/i })
    expect(link.textContent).toContain('Nora has read')
  })

  it('combines reading and finished: "Name is reading · Name has read"', () => {
    render(
      <ShelfBookCard
        entry={makeEntry()}
        clubReading={[{ id: 'm2', name: 'Maya' }]}
        clubFinished={[{ id: 'm3', name: 'Ruth' }]}
        {...mockHandlers}
      />
    )
    const link = screen.getByRole('link', { name: /The Dispossessed/i })
    expect(link.textContent).toContain('Maya is reading · Ruth has read')
  })

  it('collapses multiple finished members to a count: "Name is reading · N have read"', () => {
    render(
      <ShelfBookCard
        entry={makeEntry()}
        clubReading={[{ id: 'm2', name: 'Maya' }]}
        clubFinished={[
          { id: 'm3', name: 'Ruth' },
          { id: 'm4', name: 'Nora' },
          { id: 'm5', name: 'Ines' },
        ]}
        {...mockHandlers}
      />
    )
    const link = screen.getByRole('link', { name: /The Dispossessed/i })
    expect(link.textContent).toContain('Maya is reading · 3 have read')
  })

  it('shows "N reading · M have read" when multiple members are in both groups', () => {
    render(
      <ShelfBookCard
        entry={makeEntry()}
        clubReading={[
          { id: 'm2', name: 'Maya' },
          { id: 'm3', name: 'Ines' },
        ]}
        clubFinished={[
          { id: 'm4', name: 'Ruth' },
          { id: 'm5', name: 'Nora' },
          { id: 'm6', name: 'Elena' },
        ]}
        {...mockHandlers}
      />
    )
    const link = screen.getByRole('link', { name: /The Dispossessed/i })
    expect(link.textContent).toContain('2 reading · 3 have read')
  })

  it('shows "N have read" when multiple members finished and none reading', () => {
    render(
      <ShelfBookCard
        entry={makeEntry()}
        clubFinished={[
          { id: 'm2', name: 'Maya' },
          { id: 'm3', name: 'Nora' },
        ]}
        {...mockHandlers}
      />
    )
    const link = screen.getByRole('link', { name: /The Dispossessed/i })
    expect(link.textContent).toContain('2 have read')
  })
})

// ── handleRemove ───────────────────────────────────────────────────────────────

describe('ShelfBookCard — handleRemove', () => {
  it('calls onRemoved when DELETE succeeds', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true })
    const { getByRole } = render(<ShelfBookCard entry={makeEntry()} {...mockHandlers} />)
    await getByRole('button', { name: /Remove The Dispossessed from shelf/i }).click()
    await vi.waitFor(() => expect(mockHandlers.onRemoved).toHaveBeenCalledWith('entry-1'))
  })

  it('shows an inline error and does not call onRemoved when DELETE fails', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false })
    const { getByRole, getByText } = render(<ShelfBookCard entry={makeEntry()} {...mockHandlers} />)
    await getByRole('button', { name: /Remove The Dispossessed from shelf/i }).click()
    await vi.waitFor(() => expect(getByText("The book wasn't removed, so it's still on your shelf. Select Remove from shelf again.")).toBeDefined())
    expect(mockHandlers.onRemoved).not.toHaveBeenCalled()
  })
})

// ── Desktop card — ReadStatus ──────────────────────────────────────────────────

describe('ShelfBookCard — desktop ReadStatus', () => {
  it('renders ReadStatus when clubFinished members are provided', () => {
    render(
      <ShelfBookCard
        entry={makeEntry()}
        clubFinished={[{ id: 'm2', name: 'Nora' }]}
        {...mockHandlers}
      />
    )
    expect(screen.getByTestId('read-status')).toBeDefined()
    expect(screen.getByTestId('read-status').textContent).toContain('Nora')
  })

  it('does not render ReadStatus when clubFinished is empty', () => {
    render(<ShelfBookCard entry={makeEntry()} clubFinished={[]} {...mockHandlers} />)
    expect(screen.queryByTestId('read-status')).toBeNull()
  })
})

describe('ShelfBookCard — suggest failures (#247)', () => {
  it('says the book is suggested but the interest was not recorded, and retrying finishes it', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Book added to suggestions but…', code: 'suggested_without_interest' }),
    })
    render(<ShelfBookCard entry={makeEntry()} {...mockHandlers} />)
    screen.getAllByRole('button', { name: 'Suggest The Dispossessed for book club' })[0].click()
    expect(
      await screen.findAllByText(
        "The book is now suggested to the club, but your interest in it wasn't recorded. Select Suggest for book club again to record it.",
      ),
    ).not.toHaveLength(0)
  })
})
