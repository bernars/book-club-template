// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ShelfEntryFields from './ShelfEntryFields'
import type { ShelfEntry, ShelfState } from '@/lib/types'

// ── Fixtures ──────────────────────────────────────────────────────────────────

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
    ...overrides,
  }
}

function renderFields(entry: ShelfEntry, onChange = vi.fn()) {
  render(
    <ShelfEntryFields
      entry={entry}
      bookTitle="North Woods"
      onChange={onChange}
    />
  )
  return onChange
}

/** Mocks a successful PATCH that echoes back the updated entry. */
function mockPatchOk(updated: ShelfEntry) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ entry: updated }),
  })
  global.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

function mockPatchFail() {
  const fetchMock = vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) })
  global.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

beforeEach(() => {
  vi.clearAllMocks()
})

// ── Which fields appear per state ─────────────────────────────────────────────

describe('ShelfEntryFields — field visibility by state', () => {
  const nonFinishable: ShelfState[] = ['want_to_read', 'currently_reading', 'on_pause']

  it.each(nonFinishable)('shows the note and privacy lines in %s', state => {
    renderFields(makeEntry({ state, personal_note: 'Ines recommended this.' }))
    expect(screen.getByText(/Ines recommended this\./)).toBeInTheDocument()
    expect(screen.getByText(/On your shelf for clubmates to see/)).toBeInTheDocument()
  })

  it.each(nonFinishable)('hides the rating and finished date in %s', state => {
    renderFields(makeEntry({ state, rating_tier: 5, finished_date: '2026-06-08' }))
    expect(screen.queryByText(/Stayed with me/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Finished/)).not.toBeInTheDocument()
  })

  it('shows the rating in read', () => {
    renderFields(makeEntry({ state: 'read', rating_tier: 5 }))
    expect(screen.getByText(/Stayed with me/)).toBeInTheDocument()
  })

  it('shows the rating in left_behind but not a finished date', () => {
    renderFields(makeEntry({ state: 'left_behind', rating_tier: 1, finished_date: '2026-06-08' }))
    expect(screen.getByText(/Left it/)).toBeInTheDocument()
    expect(screen.queryByText(/Finished/)).not.toBeInTheDocument()
  })

  it('shows the finished date in read, with the full day', () => {
    renderFields(makeEntry({ state: 'read', finished_date: '2026-06-08' }))
    expect(screen.getByText(/Finished June 8, 2026/)).toBeInTheDocument()
  })

  it('offers "+ Add a note" when the entry has no note', () => {
    renderFields(makeEntry())
    expect(screen.getByRole('button', { name: 'Add a note for North Woods' })).toBeInTheDocument()
  })

  it('offers "+ Add a rating" when a read entry has no rating', () => {
    renderFields(makeEntry({ state: 'read', rating_tier: null }))
    expect(screen.getByRole('button', { name: 'Add a rating for North Woods' })).toBeInTheDocument()
  })
})

// ── Note editor ───────────────────────────────────────────────────────────────

describe('ShelfEntryFields — note editor', () => {
  it('saves an edited note and collapses back to the note line', async () => {
    const entry = makeEntry({ personal_note: 'Old note' })
    const updated = makeEntry({ personal_note: 'New note' })
    const fetchMock = mockPatchOk(updated)
    const onChange = renderFields(entry)

    await userEvent.click(screen.getByRole('button', { name: 'Edit your note for North Woods' }))
    const textarea = screen.getByLabelText(/Your note about North Woods/i)
    await userEvent.clear(textarea)
    await userEvent.type(textarea, 'New note')
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/shelf/entries/entry-1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ personal_note: 'New note' }),
        })
      )
      expect(onChange).toHaveBeenCalledWith(updated)
    })
  })

  it('surfaces an inline error and stays open when the save fails', async () => {
    mockPatchFail()
    const onChange = renderFields(makeEntry({ personal_note: 'Old note' }))

    await userEvent.click(screen.getByRole('button', { name: 'Edit your note for North Woods' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Something went wrong/i)
    })
    // Editor stays open so the typed note is not silently lost
    expect(screen.getByLabelText(/Your note about North Woods/i)).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('discards changes on cancel without saving', async () => {
    const fetchMock = mockPatchOk(makeEntry())
    renderFields(makeEntry({ personal_note: 'Old note' }))

    await userEvent.click(screen.getByRole('button', { name: 'Edit your note for North Woods' }))
    await userEvent.type(screen.getByLabelText(/Your note about North Woods/i), ' scribble')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText(/Old note/)).toBeInTheDocument()
  })
})

// ── Rating editor ─────────────────────────────────────────────────────────────

describe('ShelfEntryFields — rating editor', () => {
  it('saves the tier as soon as it is tapped', async () => {
    const updated = makeEntry({ state: 'read', rating_tier: 4 })
    const fetchMock = mockPatchOk(updated)
    const onChange = renderFields(makeEntry({ state: 'read', rating_tier: 5 }))

    await userEvent.click(screen.getByRole('button', { name: 'Change your rating for North Woods' }))
    await userEvent.click(screen.getByRole('button', { name: 'Pressed it on someone' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/shelf/entries/entry-1',
        expect.objectContaining({
          body: JSON.stringify({ rating_tier: 4 }),
        })
      )
      expect(onChange).toHaveBeenCalledWith(updated)
    })
  })

  it('surfaces an inline error when the rating save fails', async () => {
    mockPatchFail()
    renderFields(makeEntry({ state: 'read', rating_tier: 5 }))

    await userEvent.click(screen.getByRole('button', { name: 'Change your rating for North Woods' }))
    await userEvent.click(screen.getByRole('button', { name: 'Good read' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Something went wrong/i)
    })
  })
})

// ── Finished date editor ──────────────────────────────────────────────────────

describe('ShelfEntryFields — finished date editor', () => {
  it('saves a newly picked date', async () => {
    const updated = makeEntry({ state: 'read', finished_date: '2026-07-01' })
    const fetchMock = mockPatchOk(updated)
    const onChange = renderFields(makeEntry({ state: 'read', finished_date: '2026-06-08' }))

    await userEvent.click(
      screen.getByRole('button', { name: 'Change the date you finished North Woods' })
    )
    const input = screen.getByLabelText('Finished date')
    await userEvent.clear(input)
    await userEvent.type(input, '2026-07-01')
    await userEvent.click(screen.getByRole('button', { name: 'Save date' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/shelf/entries/entry-1',
        expect.objectContaining({
          body: JSON.stringify({ finished_date: '2026-07-01' }),
        })
      )
      expect(onChange).toHaveBeenCalledWith(updated)
    })
  })
})

// ── Privacy toggle ────────────────────────────────────────────────────────────

describe('ShelfEntryFields — privacy line', () => {
  it('reads as shared and offers to make it private', () => {
    renderFields(makeEntry({ is_visible_to_club: true }))
    expect(screen.getByText(/On your shelf for clubmates to see/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Make your North Woods shelf entry private' })
    ).toHaveTextContent('make it private')
  })

  it('reads as private and offers to share it', () => {
    renderFields(makeEntry({ is_visible_to_club: false }))
    expect(screen.getByText(/Hidden from your clubmates/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Share your North Woods shelf entry with your clubmates',
      })
    ).toHaveTextContent('share it')
  })

  it('flips visibility in one tap', async () => {
    const updated = makeEntry({ is_visible_to_club: false })
    const fetchMock = mockPatchOk(updated)
    const onChange = renderFields(makeEntry({ is_visible_to_club: true }))

    await userEvent.click(
      screen.getByRole('button', { name: 'Make your North Woods shelf entry private' })
    )

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/shelf/entries/entry-1',
        expect.objectContaining({
          body: JSON.stringify({ is_visible_to_club: false }),
        })
      )
      expect(onChange).toHaveBeenCalledWith(updated)
    })
  })

  it('surfaces an inline error when the toggle fails', async () => {
    mockPatchFail()
    const onChange = renderFields(makeEntry({ is_visible_to_club: true }))

    await userEvent.click(
      screen.getByRole('button', { name: 'Make your North Woods shelf entry private' })
    )

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Something went wrong/i)
    })
    expect(onChange).not.toHaveBeenCalled()
  })
})
