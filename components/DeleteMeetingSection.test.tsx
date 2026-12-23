// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import DeleteMeetingSection from './DeleteMeetingSection'
import type { Meeting } from '@/lib/types'

function meeting(over: Partial<Meeting> = {}): Meeting {
  return {
    id: 'm1', date: '2026-09-05', start_time: null, date_changed_at: null,
    book_id: null, host_id: null, status: 'upcoming', discussion_notes: null,
    host_notes: null, created_at: '2026-01-01', ...over,
  }
}

afterEach(() => vi.restoreAllMocks())

describe('DeleteMeetingSection', () => {
  it('treats an empty generated slot as one-step housekeeping', () => {
    render(<DeleteMeetingSection meeting={meeting()} onDeleted={() => {}} />)
    expect(screen.getByText('Remove from the calendar')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /remove this month/i })).toBeInTheDocument()
    // No red delete flow for an empty slot.
    expect(screen.queryByText('Delete this meeting')).not.toBeInTheDocument()
  })

  it('treats a meeting with a book or host as a two-step delete that names the RSVP count', () => {
    const m = meeting({
      book_id: 'b1',
      host_id: 'h1',
      rsvps: [
        { id: 'r1', meeting_id: 'm1', member_id: 'x', status: 'yes', created_at: '', updated_at: '' },
        { id: 'r2', meeting_id: 'm1', member_id: 'y', status: 'yes', created_at: '', updated_at: '' },
      ],
    })
    render(<DeleteMeetingSection meeting={m} onDeleted={() => {}} />)

    expect(screen.getByText(/and its 2 RSVPs/i)).toBeInTheDocument()
    // Two-step: the confirm button only appears after the first click.
    expect(screen.queryByRole('button', { name: /permanently delete the .* meeting/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^delete this meeting$/i }))
    expect(screen.getByRole('button', { name: /permanently delete the .* meeting/i })).toBeInTheDocument()
    // Backing out returns to the single button.
    fireEvent.click(screen.getByRole('button', { name: /keep it/i }))
    expect(screen.queryByRole('button', { name: /permanently delete the .* meeting/i })).not.toBeInTheDocument()
  })

  it('deletes and reports back on confirm', async () => {
    const onDeleted = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) }))
    render(<DeleteMeetingSection meeting={meeting({ book_id: 'b1' })} onDeleted={onDeleted} />)

    fireEvent.click(screen.getByRole('button', { name: /^delete this meeting$/i }))
    fireEvent.click(screen.getByRole('button', { name: /permanently delete the .* meeting/i }))

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith('m1'))
    const [url, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(url).toBe('/api/meetings/m1')
    expect(opts.method).toBe('DELETE')
  })

  // A failed delete must not silently look successful.
  it('surfaces a delete failure and does not report deleted', async () => {
    const onDeleted = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'nope' }) }))
    render(<DeleteMeetingSection meeting={meeting({ book_id: 'b1' })} onDeleted={onDeleted} />)

    fireEvent.click(screen.getByRole('button', { name: /^delete this meeting$/i }))
    fireEvent.click(screen.getByRole('button', { name: /permanently delete the .* meeting/i }))

    // Server text never reaches the screen (#247); the screen's own message does.
    expect(await screen.findByRole('alert')).toHaveTextContent("The meeting wasn't deleted, so nothing has changed.")
    expect(screen.queryByText(/nope/i)).not.toBeInTheDocument()
    expect(onDeleted).not.toHaveBeenCalled()
  })
})
