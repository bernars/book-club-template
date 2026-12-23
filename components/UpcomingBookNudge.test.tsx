// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import UpcomingBookNudge from './UpcomingBookNudge'
import type { Book, ShelfEntry } from '@/lib/types'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(() => ({
    memberId: '', memberName: '', isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(), clearMember: vi.fn(),
  })),
}))

vi.mock('@/lib/data', () => ({
  getShelfForMember: vi.fn(),
}))

import { useMember } from '@/lib/MemberContext'
import { getShelfForMember } from '@/lib/data'

const BOOK: Book = {
  id: 'book-1',
  title: 'When Breath Becomes Air',
  author: 'Paul Kalanithi',
  is_nonfiction: true,
  cover_url: null,
  description: null,
  source: null,
  suggested_by: null,
  suggestion_note: null,
  archived: false,
  created_at: '2026-01-01T00:00:00Z',
}

const FUTURE_DATE = '2099-04-04'
const PAST_DATE = '2020-01-01'

function shelfEntry(state: ShelfEntry['state']): ShelfEntry {
  return {
    id: 'entry-1', member_id: 'member-1', book_id: 'book-1',
    state, rating_tier: null, personal_note: null,
    is_visible_to_club: true,
    finished_date: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    book: BOOK,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getShelfForMember).mockResolvedValue([])
})

// ── UpcomingBookNudge ─────────────────────────────────────────────────────────

describe('UpcomingBookNudge', () => {
  it('renders nothing when not signed in', () => {
    vi.mocked(useMember).mockReturnValue({ memberId: '', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: '', setMember: vi.fn(), clearMember: vi.fn() })
    const { container } = render(<UpcomingBookNudge book={BOOK} meetingDate={FUTURE_DATE} />)
    expect(container.firstChild).toBeNull()
  })

  it('renders nothing when the meeting date has passed', async () => {
    vi.mocked(useMember).mockReturnValue({ memberId: 'member-1', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: 'Wren', setMember: vi.fn(), clearMember: vi.fn() })
    vi.mocked(getShelfForMember).mockResolvedValue([])
    const { container } = render(<UpcomingBookNudge book={BOOK} meetingDate={PAST_DATE} />)
    await waitFor(() => {
      expect(container.firstChild).toBeNull()
    })
  })

  it('renders nothing when the book is already being actively engaged with', async () => {
    vi.mocked(useMember).mockReturnValue({ memberId: 'member-1', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: 'Wren', setMember: vi.fn(), clearMember: vi.fn() })
    for (const state of ['currently_reading', 'on_pause', 'read', 'left_behind'] as const) {
      vi.mocked(getShelfForMember).mockResolvedValue([shelfEntry(state)])
      const { container } = render(<UpcomingBookNudge book={BOOK} meetingDate={FUTURE_DATE} />)
      await waitFor(() => {
        expect(container.firstChild).toBeNull()
      })
    }
  })

  it('shows "Add to your shelf" copy and link when book is not on shelf', async () => {
    vi.mocked(useMember).mockReturnValue({ memberId: 'member-1', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: 'Wren', setMember: vi.fn(), clearMember: vi.fn() })
    vi.mocked(getShelfForMember).mockResolvedValue([])
    render(<UpcomingBookNudge book={BOOK} meetingDate={FUTURE_DATE} />)
    await waitFor(() => {
      expect(screen.getByText('Add it to your shelf')).toBeTruthy()
      expect(screen.getByRole('link', { name: /Add to shelf/i })).toBeTruthy()
    })
  })

  it('shows "Have you started this?" copy and link when book is Want to Read', async () => {
    vi.mocked(useMember).mockReturnValue({ memberId: 'member-1', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, memberName: 'Wren', setMember: vi.fn(), clearMember: vi.fn() })
    vi.mocked(getShelfForMember).mockResolvedValue([shelfEntry('want_to_read')])
    render(<UpcomingBookNudge book={BOOK} meetingDate={FUTURE_DATE} />)
    await waitFor(() => {
      expect(screen.getByText('Have you started this?')).toBeTruthy()
      expect(screen.getByRole('link', { name: /Track your reading/i })).toBeTruthy()
    })
  })
})
