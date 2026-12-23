// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import MeetingsUpcoming from './MeetingsUpcoming'
import type { Meeting } from '@/lib/types'

// Isolate from the heavy detail view and the new-meeting form.
vi.mock('./MeetingDetail', () => ({
  default: ({ meeting, onBack }: { meeting: Meeting; onBack: () => void }) => (
    <div>
      <span>detail for {meeting.id}</span>
      <button onClick={onBack}>back-stub</button>
    </div>
  ),
}))
vi.mock('./AdminDashboard', () => ({
  NewMeetingForm: () => <div>new-meeting-form-stub</div>,
}))

function meeting(id: string, date: string, over: Partial<Meeting> = {}): Meeting {
  return {
    id, date, start_time: null, date_changed_at: null, book_id: null, host_id: null,
    status: 'upcoming', discussion_notes: null, host_notes: null, created_at: '2026-01-01',
    ...over,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 7, 20)) // 20 Aug 2026
})
afterEach(() => vi.useRealTimers())

const noop = () => {}

describe('MeetingsUpcoming', () => {
  it('renders the tiers present in the data and omits the empty ones', () => {
    render(
      <MeetingsUpcoming
        meetings={[meeting('past', '2026-08-01'), meeting('next', '2026-09-05')]}
        members={[]}
        books={[]}
        onMeetingChanged={noop}
        onMeetingCreated={noop}
        onMeetingDeleted={noop}
      />
    )
    // The past-dated meeting is not shown here — it lives on the Past tab (#181).
    expect(screen.getByText('Next meeting')).toBeInTheDocument()
    expect(screen.queryByText('Needs wrapping up')).not.toBeInTheDocument()
    // No coming-up or later data → those headings absent.
    expect(screen.queryByText('Coming up')).not.toBeInTheDocument()
  })

  it('opens the detail view when a meeting row is clicked, and returns via back', async () => {
    render(
      <MeetingsUpcoming
        meetings={[meeting('next', '2026-09-05')]}
        members={[]}
        books={[]}
        onMeetingChanged={noop}
        onMeetingCreated={noop}
        onMeetingDeleted={noop}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /manage the .* meeting/i }))
    expect(screen.getByText('detail for next')).toBeInTheDocument()

    fireEvent.click(screen.getByText('back-stub'))
    expect(screen.getByText('Next meeting')).toBeInTheDocument()
  })

  it('collapses the further-out runway behind a toggle', async () => {
    render(
      <MeetingsUpcoming
        meetings={[meeting('next', '2026-09-05'), meeting('far', '2027-03-06')]}
        members={[]}
        books={[]}
        onMeetingChanged={noop}
        onMeetingCreated={noop}
        onMeetingDeleted={noop}
      />
    )
    const toggle = screen.getByRole('button', { name: /1 more scheduled through/i })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
  })

  it('reveals the new-meeting form from the New meeting button', async () => {
    render(
      <MeetingsUpcoming
        meetings={[meeting('next', '2026-09-05')]}
        members={[]}
        books={[]}
        onMeetingChanged={noop}
        onMeetingCreated={noop}
        onMeetingDeleted={noop}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /new meeting/i }))
    expect(screen.getByText('new-meeting-form-stub')).toBeInTheDocument()
  })
})
