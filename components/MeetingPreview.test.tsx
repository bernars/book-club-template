// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import MeetingPreview from './MeetingPreview'
import type { Meeting } from '@/lib/types'

vi.mock('next/link', () => ({
  default: ({ href, children, className, style }: { href: string; children: React.ReactNode; className?: string; style?: React.CSSProperties }) => (
    <a href={href} className={className} style={style}>{children}</a>
  ),
}))

const HOST = { id: 'member-1', name: 'Maya L', email: '', is_active: true, is_admin: false, auth_user_id: null, created_at: '' }

// Default to a clearly-future date so an unqualified fixture reads as upcoming.
// Past-ness is now date-derived (#181), so tests that want a past meeting pass an
// explicit past date. Proximity-mode tests pin time and pass their own dates.
const FUTURE_DATE = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-1',
    date: FUTURE_DATE,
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

// ── Host line ──────────────────────────────────────────────────────────────────

describe('MeetingPreview — host line', () => {
  it('shows "Hosted by X" when a host is recorded', () => {
    render(<MeetingPreview meeting={makeMeeting({ host: HOST })} />)
    expect(screen.getByText('Hosted by Maya L')).toBeInTheDocument()
  })

  it('shows amber "No host yet" pill for the next meeting with no host', () => {
    render(<MeetingPreview meeting={makeMeeting()} isNext />)
    expect(screen.getByText('No host yet')).toBeInTheDocument()
  })

  it('shows muted "No host yet" for an upcoming non-next meeting with no host', () => {
    render(<MeetingPreview meeting={makeMeeting()} />)
    expect(screen.getByText('No host yet')).toBeInTheDocument()
  })

  it('shows nothing for a past meeting with no host recorded', () => {
    render(<MeetingPreview meeting={makeMeeting({ status: 'completed', date: '2026-01-01' })} />)
    expect(screen.queryByText(/host/i)).not.toBeInTheDocument()
  })
})

// ── RSVPs ──────────────────────────────────────────────────────────────────────

describe('MeetingPreview — RSVPs', () => {
  it('shows RSVP names for an upcoming meeting', () => {
    const rsvps = [
      { id: 'r1', meeting_id: 'meeting-1', member_id: 'member-1', status: 'yes' as const, created_at: '', updated_at: '', member: HOST },
    ]
    render(<MeetingPreview meeting={makeMeeting({ rsvps })} isNext />)
    expect(screen.getByText(/Maya L/)).toBeInTheDocument()
  })

  it('does not show RSVPs for a past meeting', () => {
    const rsvps = [
      { id: 'r1', meeting_id: 'meeting-1', member_id: 'member-1', status: 'yes' as const, created_at: '', updated_at: '', member: HOST },
    ]
    render(<MeetingPreview meeting={makeMeeting({ status: 'completed', date: '2026-01-01', rsvps })} />)
    expect(screen.queryByText(/coming/)).not.toBeInTheDocument()
  })
})

// ── Past-only content ──────────────────────────────────────────────────────────

describe('MeetingPreview — past meeting content', () => {
  it('shows discussion question count for a past meeting', () => {
    const meeting = makeMeeting({
      status: 'completed',
      date: '2026-01-01',
      discussion_questions: [{ id: 'q1' }, { id: 'q2' }],
    })
    render(<MeetingPreview meeting={meeting} />)
    expect(screen.getByText('2 discussion questions')).toBeInTheDocument()
  })

  it('does not show discussion question count for an upcoming meeting', () => {
    const meeting = makeMeeting({ discussion_questions: [{ id: 'q1' }] })
    render(<MeetingPreview meeting={meeting} />)
    expect(screen.queryByText(/discussion question/)).not.toBeInTheDocument()
  })

  it('shows average rating for a past meeting with ratings', () => {
    const ratings = [
      { id: 'r1', meeting_id: 'meeting-1', member_id: 'member-1', stars: 4, reaction: null, reaction_is_private: false, created_at: '' },
    ]
    render(<MeetingPreview meeting={makeMeeting({ status: 'completed', date: '2026-01-01', ratings })} />)
    expect(screen.getByRole('img', { name: /4\.0.*stars/i })).toBeInTheDocument()
  })

  it('shows the past layout for a past-dated meeting still marked upcoming (#181)', () => {
    const ratings = [
      { id: 'r1', meeting_id: 'meeting-1', member_id: 'member-1', stars: 4, reaction: null, reaction_is_private: false, created_at: '' },
    ]
    // date passed but never "completed" by an admin — the bug this issue fixes.
    render(<MeetingPreview meeting={makeMeeting({ status: 'upcoming', date: '2026-01-01', ratings })} />)
    expect(screen.getByRole('img', { name: /4\.0.*stars/i })).toBeInTheDocument()
  })
})

// ── Proximity mode ─────────────────────────────────────────────────────────────

const BOOK = {
  id: 'b1',
  title: 'When Breath Becomes Air',
  author: 'Paul Kalanithi',
  cover_url: null,
  description: null,
  source: null,
  suggested_by: null,
  suggestion_note: null,
  is_nonfiction: false,
  archived: false,
  created_at: '',
}

describe('MeetingPreview — proximity mode', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('shows "In X days" in close mode', () => {
    vi.setSystemTime(new Date('2026-04-01'))
    render(<MeetingPreview meeting={makeMeeting({ date: '2026-04-04' })} isNext />)
    expect(screen.getByText('In 3 days')).toBeInTheDocument()
  })

  it('shows "In X days" in far mode', () => {
    vi.setSystemTime(new Date('2026-02-01'))
    render(<MeetingPreview meeting={makeMeeting({ date: '2026-04-04' })} isNext />)
    expect(screen.getByText('In 62 days')).toBeInTheDocument()
  })

  it('close mode: host appears before book title', () => {
    vi.setSystemTime(new Date('2026-04-01'))
    const meeting = makeMeeting({ date: '2026-04-04', host: HOST, book: BOOK })
    const { container } = render(<MeetingPreview meeting={meeting} isNext />)
    const text = container.textContent ?? ''
    expect(text.indexOf('Hosted by Maya L')).toBeLessThan(text.indexOf('When Breath Becomes Air'))
  })

  it('far mode: book title appears before host', () => {
    vi.setSystemTime(new Date('2026-02-01'))
    const meeting = makeMeeting({ date: '2026-04-04', host: HOST, book: BOOK })
    const { container } = render(<MeetingPreview meeting={meeting} isNext />)
    const text = container.textContent ?? ''
    expect(text.indexOf('When Breath Becomes Air')).toBeLessThan(text.indexOf('Hosted by Maya L'))
  })

  it('close mode: RSVP names appear before book title', () => {
    vi.setSystemTime(new Date('2026-04-01'))
    const rsvps = [
      { id: 'r1', meeting_id: 'meeting-1', member_id: 'member-1', status: 'yes' as const, created_at: '', updated_at: '', member: HOST },
    ]
    const meeting = makeMeeting({ date: '2026-04-04', rsvps, book: BOOK })
    const { container } = render(<MeetingPreview meeting={meeting} isNext />)
    const text = container.textContent ?? ''
    expect(text.indexOf('Maya L coming')).toBeLessThan(text.indexOf('When Breath Becomes Air'))
  })

  it('close mode: no-host amber pill still shown', () => {
    vi.setSystemTime(new Date('2026-04-01'))
    render(<MeetingPreview meeting={makeMeeting({ date: '2026-04-04' })} isNext />)
    expect(screen.getByText('No host yet')).toBeInTheDocument()
  })

  it('close mode: no-RSVP amber pill still shown', () => {
    vi.setSystemTime(new Date('2026-04-01'))
    render(<MeetingPreview meeting={makeMeeting({ date: '2026-04-04', rsvps: [] })} isNext />)
    expect(screen.getByText("No one's RSVPd yet")).toBeInTheDocument()
  })
})
