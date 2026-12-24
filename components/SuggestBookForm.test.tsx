// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SuggestBookForm from './SuggestBookForm'
import type { Book } from '@/lib/types'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const mockRefresh = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ refresh: mockRefresh })),
}))

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(() => ({
    memberId: 'member-1',
    memberName: 'Alice',
    isLoadingAuth: false, isAdmin: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })),
}))

vi.mock('@/lib/data', () => ({
  suggestBook: vi.fn(),
  addBookInterest: vi.fn(),
  isAutoHidden: vi.fn(() => false),
}))

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}))

import { suggestBook } from '@/lib/data'

// ── Fixtures ──────────────────────────────────────────────────────────────────

const SEARCH_RESULT = {
  title: 'Found Book',
  author: 'Found Author',
  cover_url: null,
  is_nonfiction: false,
  description: 'A great book.',
}

const mockFetch = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  mockRefresh.mockReset()
  vi.mocked(suggestBook).mockResolvedValue({ error: null })
  global.fetch = mockFetch
  mockFetch.mockResolvedValue({
    ok: true,
    json: vi.fn().mockResolvedValue({ results: [SEARCH_RESULT] }),
  })
})


// ── Collapsed state ───────────────────────────────────────────────────────────

describe('SuggestBookForm — collapsed state', () => {
  it('shows the "+ Suggest a book" trigger button initially', () => {
    render(<SuggestBookForm />)
    expect(screen.getByRole('button', { name: /Suggest a book/i })).toBeInTheDocument()
  })
})

// ── Opening the form ──────────────────────────────────────────────────────────

describe('SuggestBookForm — opening the form', () => {
  it('shows the search input after clicking the trigger', async () => {
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    expect(
      screen.getByRole('textbox', { name: /Search for a book/i })
    ).toBeInTheDocument()
  })

})

// ── Debounced search ──────────────────────────────────────────────────────────
// These tests use real timers. The debounce is 400ms; waitFor retries for up to
// 2000ms. The "does not call" test waits 600ms to confirm nothing fired.

describe('SuggestBookForm — debounced search', () => {
  it('does not call fetch for a single-character query', async () => {
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.type(screen.getByRole('textbox', { name: /Search for a book/i }), 'D')
    // Wait longer than the debounce to confirm fetch was never called
    await new Promise(r => setTimeout(r, 600))
    expect(mockFetch).not.toHaveBeenCalled()
  }, 10000)

  it('calls fetch after typing 2+ characters and waiting 400ms', async () => {
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.type(screen.getByRole('textbox', { name: /Search for a book/i }), 'Du')
    await waitFor(
      () => expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining('/api/books/lookup')),
      { timeout: 2000 }
    )
  }, 10000)

  it('clicking a search result populates the title and transitions to confirmed phase', async () => {
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.type(screen.getByRole('textbox', { name: /Search for a book/i }), 'Du')
    // Wait for results list to appear after debounce fires and fetch resolves
    await waitFor(() => screen.getByRole('listbox'), { timeout: 2000 })
    await userEvent.click(screen.getByRole('option', { name: /Found Book by Found Author/i }))
    // Should be in 'confirmed' phase — title field shows the selected book
    expect(screen.getByDisplayValue('Found Book')).toBeInTheDocument()
  }, 10000)
})

// ── Manual entry ──────────────────────────────────────────────────────────────

describe('SuggestBookForm — manual entry', () => {
  it("shows manual fields after clicking \"Can't find it?\"", async () => {
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.click(screen.getByRole('button', { name: /Can't find it/i }))
    expect(screen.getByLabelText(/^Title/i)).toBeInTheDocument()
  })

  it('shows a duplicate alert when the title matches an existing book', async () => {
    const existingBook: Book = {
      id: 'book-1',
      title: 'Dune',
      author: 'Frank Herbert',
      cover_url: null,
      description: null,
      source: null,
      suggested_by: null,
      suggestion_note: null,
      is_nonfiction: false,
      archived: false,
      created_at: '',
      interests: [],
    }
    render(<SuggestBookForm allBooks={[existingBook]} />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.click(screen.getByRole('button', { name: /Can't find it/i }))
    await userEvent.type(screen.getByLabelText(/^Title/i), 'Dune')
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })
})

// ── Archived books (#233) ─────────────────────────────────────────────────────
// An archived book (a withdrawn suggestion, or one created from a shelf) isn't
// in the pool, so suggesting it works like suggesting a new book: the server
// brings it back.

describe('SuggestBookForm — archived books are not in the pool', () => {
  const archived = (overrides: Partial<Book> = {}): Book => ({
    id: 'book-archived',
    title: 'Found Book',
    author: 'Found Author',
    cover_url: null,
    description: null,
    source: null,
    suggested_by: null,
    suggestion_note: null,
    is_nonfiction: false,
    archived: true,
    created_at: '2020-01-01T00:00:00Z',
    interests: [],
    ...overrides,
  })

  it('typed title: shows the normal form for a shelf-only book, not a duplicate warning', async () => {
    render(<SuggestBookForm allBooks={[archived()]} />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.click(screen.getByRole('button', { name: /Can't find it/i }))
    await userEvent.type(screen.getByLabelText(/^Title/i), 'Found Book')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/^Author/i)).toBeInTheDocument()
  })

  it('typed title: a withdrawn suggestion with a leftover interest row is not "already interested"', async () => {
    const leftover = archived({
      suggested_by: 'member-1',
      interests: [{ id: 'i-1', book_id: 'book-archived', member_id: 'member-1', is_interested: true } as NonNullable<Book['interests']>[number]],
    })
    render(<SuggestBookForm allBooks={[leftover]} />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.click(screen.getByRole('button', { name: /Can't find it/i }))
    await userEvent.type(screen.getByLabelText(/^Title/i), 'Found Book')
    expect(screen.queryByText(/already interested/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add to pool/i })).toBeInTheDocument()
  })

  it('search result: picking an archived book offers the form, not "already in the pool", and submits it', async () => {
    render(<SuggestBookForm allBooks={[archived()]} />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.type(screen.getByRole('textbox', { name: /Search for a book/i }), 'Fo')
    await waitFor(() => screen.getByRole('listbox'), { timeout: 2000 })
    await userEvent.click(screen.getByRole('option', { name: /Found Book by Found Author/i }))
    expect(screen.queryByText(/already in the pool/i)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Add to pool/i }))
    await waitFor(() => expect(suggestBook).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Found Book', author: 'Found Author' })
    ))
  }, 10000)
})

// ── Submit ────────────────────────────────────────────────────────────────────

describe('SuggestBookForm — submit', () => {
  async function openManualAndFill() {
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.click(screen.getByRole('button', { name: /Can't find it/i }))
    await userEvent.type(screen.getByLabelText(/^Title/i), 'My Book')
    await userEvent.type(screen.getByLabelText(/^Author/i), 'My Author')
  }

  it('submits correctly: calls suggestBook, refreshes, and returns to collapsed state', async () => {
    render(<SuggestBookForm />)
    await openManualAndFill()
    await userEvent.click(screen.getByRole('button', { name: /Add to pool/i }))
    await waitFor(() => {
      expect(suggestBook).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'My Book',
          author: 'My Author',
        })
      )
      // The server takes the suggester from the session (#227).
      expect(suggestBook).toHaveBeenCalledWith(expect.not.objectContaining({ suggestedBy: expect.anything() }))
      expect(mockRefresh).toHaveBeenCalledOnce()
      expect(screen.getByRole('button', { name: /Suggest a book/i })).toBeInTheDocument()
    })
  })
})

// ── Cancel ────────────────────────────────────────────────────────────────────

describe('SuggestBookForm — cancel', () => {
  it('returns to the collapsed state when Cancel is clicked', async () => {
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    expect(
      screen.queryByRole('button', { name: /Suggest a book/i })
    ).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Cancel/i }))
    expect(screen.getByRole('button', { name: /Suggest a book/i })).toBeInTheDocument()
  })
})

// ── Lookup failure state ──────────────────────────────────────────────────────
// The lookup route returns { results: [], error: true } when Google Books
// failed (rate limit, timeout) — distinct from a genuine no-match. The form
// shows a quiet muted message, not "No results found.", and keeps the manual
// entry escape hatch available.

describe('SuggestBookForm — lookup failure state', () => {
  it('shows "No results found." for a genuine empty response', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ results: [] }),
    })
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.type(screen.getByRole('textbox', { name: /Search for a book/i }), 'zz')
    await waitFor(() => {
      expect(screen.getByText('No results found.')).toBeInTheDocument()
    }, { timeout: 2000 })
    expect(screen.queryByText(/having trouble/i)).not.toBeInTheDocument()
  }, 10000)

  it('shows the trouble message when the route reports an upstream failure', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ results: [], error: true }),
    })
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.type(screen.getByRole('textbox', { name: /Search for a book/i }), 'zz')
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Book search is having trouble/i)
    }, { timeout: 2000 })
    expect(screen.queryByText('No results found.')).not.toBeInTheDocument()
    // Manual entry stays available so a member is never blocked by an outage
    expect(screen.getByRole('button', { name: /Can't find it/i })).toBeInTheDocument()
  }, 10000)

  it('shows the trouble message when the fetch itself throws', async () => {
    mockFetch.mockRejectedValue(new Error('network down'))
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.type(screen.getByRole('textbox', { name: /Search for a book/i }), 'zz')
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Book search is having trouble/i)
    }, { timeout: 2000 })
  }, 10000)
})

// ── Synopsis for Open Library results ─────────────────────────────────────────

describe('SuggestBookForm — Open Library synopsis (#304)', () => {
  const result = { title: 'Found Book', author: 'Found Author', cover_url: null, description: null, is_nonfiction: false, open_library_id: 'OL1W' }

  async function pickBook(description: Promise<{ json: () => Promise<unknown> }>) {
    mockFetch.mockImplementation((url: string) =>
      url.startsWith('/api/books/description')
        ? description
        : Promise.resolve({ ok: true, json: async () => ({ results: [result] }) })
    )
    render(<SuggestBookForm />)
    await userEvent.click(screen.getByRole('button', { name: /Suggest a book/i }))
    await userEvent.type(screen.getByRole('textbox', { name: /Search for a book/i }), 'Fo')
    await userEvent.click(await screen.findByRole('option', { name: /Found Book/i }, { timeout: 2000 }))
  }

  it('fills in the synopsis after a book is picked', async () => {
    await pickBook(Promise.resolve({ json: async () => ({ description: 'A good one.' }) }))
    await waitFor(() => expect(screen.getByLabelText(/Synopsis/i)).toHaveValue('A good one.'))
    expect(mockFetch).toHaveBeenCalledWith('/api/books/description?id=OL1W')
  }, 10000)

  it("keeps what the member typed when the synopsis arrives later", async () => {
    let arrive = (_: { json: () => Promise<unknown> }) => {}
    await pickBook(new Promise(resolve => { arrive = resolve }))
    await userEvent.type(screen.getByLabelText(/Synopsis/i), 'Mine')
    await act(async () => arrive({ json: async () => ({ description: 'Theirs' }) }))
    expect(screen.getByLabelText(/Synopsis/i)).toHaveValue('Mine')
  }, 10000)
})
