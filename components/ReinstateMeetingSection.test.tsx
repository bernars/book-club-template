// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ReinstateMeetingSection from './ReinstateMeetingSection'
import type { Meeting } from '@/lib/types'

function meeting(over: Partial<Meeting> = {}): Meeting {
  return {
    id: 'm1', date: '2099-09-05', start_time: null, date_changed_at: null,
    book_id: null, host_id: null, status: 'cancelled', discussion_notes: null,
    host_notes: null, created_at: '2026-01-01', ...over,
  }
}

afterEach(() => vi.restoreAllMocks())

describe('ReinstateMeetingSection', () => {
  it('explains it is quiet and points at changing the date to re-rally', () => {
    render(<ReinstateMeetingSection meeting={meeting()} onReinstated={() => {}} />)
    expect(screen.getByText('Meeting back on?')).toBeInTheDocument()
    expect(screen.getByText(/isn't emailed/i)).toBeInTheDocument()
    expect(screen.getByText(/change the date to re-confirm/i)).toBeInTheDocument()
  })

  it('reinstates and reports the updated meeting back', async () => {
    const onReinstated = vi.fn()
    const reinstated = meeting({ status: 'upcoming' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ meeting: reinstated }) }))
    render(<ReinstateMeetingSection meeting={meeting()} onReinstated={onReinstated} />)

    fireEvent.click(screen.getByRole('button', { name: /reinstate meeting/i }))

    await waitFor(() => expect(onReinstated).toHaveBeenCalledWith(reinstated))
    const [url, opts] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(url).toBe('/api/meetings/m1/reinstate')
    expect(opts.method).toBe('POST')
  })

  it('surfaces a failure and does not report reinstated', async () => {
    const onReinstated = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'nope' }) }))
    render(<ReinstateMeetingSection meeting={meeting()} onReinstated={onReinstated} />)

    fireEvent.click(screen.getByRole('button', { name: /reinstate meeting/i }))

    // Server text never reaches the screen (#247); the screen's own message does.
    expect(await screen.findByRole('alert')).toHaveTextContent("The meeting wasn't reinstated, so nothing has changed.")
    expect(screen.queryByText(/nope/i)).not.toBeInTheDocument()
    expect(onReinstated).not.toHaveBeenCalled()
  })
})
