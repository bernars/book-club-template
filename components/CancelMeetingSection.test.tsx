// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import CancelMeetingSection from './CancelMeetingSection'
import type { Meeting } from '@/lib/types'

function meeting(over: Partial<Meeting> = {}): Meeting {
  return {
    id: 'm1', date: '2026-09-05', start_time: null, date_changed_at: null,
    book_id: null, host_id: null, status: 'upcoming', discussion_notes: null,
    host_notes: null, created_at: '2026-01-01', ...over,
  }
}

afterEach(() => vi.restoreAllMocks())

describe('CancelMeetingSection', () => {
  it('confirms before cancelling, and says it emails the club', () => {
    render(<CancelMeetingSection meeting={meeting()} onCancelled={() => {}} />)
    expect(screen.getByText(/emails all active members/i)).toBeInTheDocument()
    // Two-step: the emailing confirm only appears after the first click.
    expect(screen.queryByRole('button', { name: /cancel and email the club/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^cancel this meeting$/i }))
    expect(screen.getByRole('button', { name: /cancel and email the club/i })).toBeInTheDocument()
  })

  it('cancels and reports the updated meeting back', async () => {
    const onCancelled = vi.fn()
    const cancelled = meeting({ status: 'cancelled' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ meeting: cancelled, emailSent: true }) }))
    render(<CancelMeetingSection meeting={meeting()} onCancelled={onCancelled} />)

    fireEvent.click(screen.getByRole('button', { name: /^cancel this meeting$/i }))
    fireEvent.click(screen.getByRole('button', { name: /cancel and email the club/i }))

    await waitFor(() => expect(onCancelled).toHaveBeenCalledWith(cancelled))
    const [url, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(url).toBe('/api/meetings/m1/cancel')
    expect(opts.method).toBe('POST')
  })

  // Past mode is a record correction: no email, so the copy must not promise one.
  it('in past mode, frames it as a quiet correction with no email', () => {
    render(<CancelMeetingSection meeting={meeting({ date: '2020-01-01' })} past onCancelled={() => {}} />)
    expect(screen.getByText(/no one is notified/i)).toBeInTheDocument()
    expect(screen.queryByText(/emails all active members/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^mark as cancelled$/i }))
    expect(screen.getByRole('button', { name: /^yes, mark it cancelled$/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /email the club/i })).not.toBeInTheDocument()
  })

  // A failed cancel must not silently look successful.
  it('surfaces a failure and does not report cancelled', async () => {
    const onCancelled = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'nope' }) }))
    render(<CancelMeetingSection meeting={meeting()} onCancelled={onCancelled} />)

    fireEvent.click(screen.getByRole('button', { name: /^cancel this meeting$/i }))
    fireEvent.click(screen.getByRole('button', { name: /cancel and email the club/i }))

    // Server text never reaches the screen (#247); the screen's own message does.
    expect(await screen.findByRole('alert')).toHaveTextContent("The meeting wasn't cancelled, so nothing has changed.")
    expect(screen.queryByText(/nope/i)).not.toBeInTheDocument()
    expect(onCancelled).not.toHaveBeenCalled()
  })
})
