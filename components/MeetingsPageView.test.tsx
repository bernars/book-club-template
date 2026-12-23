// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MeetingsPageView from './MeetingsPageView'
import { useSearchParams } from 'next/navigation'
import type { Meeting } from '@/lib/types'

const mockReplace = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ replace: mockReplace })),
  useSearchParams: vi.fn(() => ({ get: (_key: string) => null, toString: () => '' })),
}))

vi.mock('./MeetingPreview', () => ({
  default: ({ meeting }: { meeting: Meeting }) => (
    <div data-testid={`meeting-${meeting.id}`}>{meeting.date}</div>
  ),
}))

function makeMeeting(id: string, overrides: Partial<Meeting> = {}): Meeting {
  return {
    id,
    date: '2026-04-04',
    book_id: null,
    host_id: null,
    start_time: null,
    date_changed_at: null,
    status: 'upcoming',
    discussion_notes: null,
    host_notes: null,
    created_at: '',
    ...overrides,
  }
}

beforeEach(() => {
  mockReplace.mockReset()
  vi.mocked(useSearchParams).mockReturnValue(
    { get: (_key: string) => null, toString: () => '' } as never
  )
})

// ── Tab rendering ─────────────────────────────────────────────────────────────

describe('MeetingsPageView — tab rendering', () => {
  it('defaults to the upcoming tab and renders upcoming meetings', () => {
    render(<MeetingsPageView upcoming={[makeMeeting('m1')]} past={[]} />)
    expect(screen.getByTestId('meeting-m1')).toBeInTheDocument()
  })

  it('shows counts in the tab buttons', () => {
    render(
      <MeetingsPageView
        upcoming={[makeMeeting('m1'), makeMeeting('m2')]}
        past={[makeMeeting('m3', { status: 'completed', date: '2025-01-01' })]}
      />
    )
    expect(screen.getByRole('tab', { name: /Upcoming \(2\)/ })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Past \(1\)/ })).toBeInTheDocument()
  })

  it('shows "No upcoming meetings" when the upcoming list is empty', () => {
    render(<MeetingsPageView upcoming={[]} past={[]} />)
    expect(screen.getByText('No upcoming meetings.')).toBeInTheDocument()
  })
})

// ── Tab switching ─────────────────────────────────────────────────────────────

describe('MeetingsPageView — tab switching', () => {
  it('calls router.replace with ?tab=past when the Past tab is clicked', async () => {
    render(<MeetingsPageView upcoming={[]} past={[]} />)
    await userEvent.click(screen.getByRole('tab', { name: /Past/ }))
    expect(mockReplace).toHaveBeenCalledWith('/meetings?tab=past')
  })

  it('calls router.replace without a query string when Upcoming is clicked while on past', async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      { get: (key: string) => (key === 'tab' ? 'past' : null), toString: () => 'tab=past' } as never
    )
    render(<MeetingsPageView upcoming={[]} past={[]} />)
    await userEvent.click(screen.getByRole('tab', { name: /Upcoming/ }))
    expect(mockReplace).toHaveBeenCalledWith('/meetings')
  })
})
