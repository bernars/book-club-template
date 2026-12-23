// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import MeetingsPast from './MeetingsPast'
import type { Meeting } from '@/lib/types'

// Isolate from the heavy admin detail view.
vi.mock('./MeetingDetail', () => ({
  default: ({ meeting, onBack }: { meeting: Meeting; onBack: () => void }) => (
    <div>
      <span>detail for {meeting.id}</span>
      <button onClick={onBack}>back-stub</button>
    </div>
  ),
}))

afterEach(() => vi.restoreAllMocks())

const past = [
  { id: 'a', date: '2026-06-11', book: { title: 'Trust' }, host: { name: 'Marisol' } },
  { id: 'b', date: '2026-07-09', book: { title: 'Piranesi' }, host: { name: 'Dev' } },
]

const props = { members: [], books: [] }

describe('MeetingsPast', () => {
  it('lists past meetings most-recent-first as manage buttons, and opens the admin detail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => past }))
    render(<MeetingsPast {...props} />)

    const rows = await screen.findAllByRole('button', { name: /manage the .* meeting/i })
    // Sorted desc by date: Piranesi (Jul) before Trust (Jun).
    expect(rows[0]).toHaveTextContent('Piranesi')
    expect(rows[1]).toHaveTextContent('Trust')

    // Clicking a row opens the admin detail, not the member page.
    fireEvent.click(rows[0])
    expect(screen.getByText('detail for b')).toBeInTheDocument()
    fireEvent.click(screen.getByText('back-stub'))
    expect(screen.getByText('Piranesi')).toBeInTheDocument()
  })

  it('shows an empty state when there are no past meetings', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }))
    render(<MeetingsPast {...props} />)
    expect(await screen.findByText(/no past meetings yet/i)).toBeInTheDocument()
  })

  it('shows an error when the load fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }))
    render(<MeetingsPast {...props} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load past meetings/i)
  })
})
