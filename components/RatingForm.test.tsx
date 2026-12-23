// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RatingForm from './RatingForm'
import { useMember } from '@/lib/MemberContext'
import type { MeetingRating } from '@/lib/types'

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn() })),
}))

vi.mock('@/lib/data', () => ({
  upsertRating: vi.fn().mockResolvedValue(undefined),
  markAsRead: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('./SignInPrompt', () => ({
  default: ({ action }: { action: string }) => <span>Sign in to {action}</span>,
}))

function mockMemberCtx(memberId = '') {
  vi.mocked(useMember).mockReturnValue({
    memberId,
    memberName: '',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
}

function makeRating(overrides: Partial<MeetingRating> = {}): MeetingRating {
  return {
    id: 'r1',
    meeting_id: 'meeting-1',
    member_id: 'member-1',
    stars: 4,
    reaction: null,
    reaction_is_private: false,
    created_at: '',
    ...overrides,
  }
}

beforeEach(() => {
  mockMemberCtx()
})

// ── Closed states ─────────────────────────────────────────────────────────────

describe('RatingForm — closed states', () => {
  it('shows SignInPrompt when there is no signed-in member', () => {
    render(<RatingForm meetingId="meeting-1" existingRatings={[]} />)
    expect(screen.getByText(/Sign in to add your rating/)).toBeInTheDocument()
  })

  it('shows "already rated" message when the member has a rating', () => {
    mockMemberCtx('member-1')
    render(<RatingForm meetingId="meeting-1" existingRatings={[makeRating()]} />)
    expect(screen.getByText(/already rated/)).toBeInTheDocument()
  })

  it('shows "+ Add your rating" button when the member is signed in and has not rated', () => {
    mockMemberCtx('member-1')
    render(<RatingForm meetingId="meeting-1" existingRatings={[]} />)
    expect(screen.getByText('+ Add your rating')).toBeInTheDocument()
  })
})

// ── Open form ─────────────────────────────────────────────────────────────────

describe('RatingForm — open form', () => {
  it('opens the star picker and reaction input when the add button is clicked', async () => {
    mockMemberCtx('member-1')
    render(<RatingForm meetingId="meeting-1" existingRatings={[]} />)
    await userEvent.click(screen.getByText('+ Add your rating'))
    expect(screen.getByRole('group', { name: /star rating/i })).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/One-line reaction/)).toBeInTheDocument()
  })

  it('shows the private checkbox only after a reaction is typed', async () => {
    mockMemberCtx('member-1')
    render(<RatingForm meetingId="meeting-1" existingRatings={[]} />)
    await userEvent.click(screen.getByText('+ Add your rating'))
    expect(screen.queryByText(/Keep my reaction private/)).not.toBeInTheDocument()
    await userEvent.type(screen.getByPlaceholderText(/One-line reaction/), 'Loved it')
    expect(screen.getByText(/Keep my reaction private/)).toBeInTheDocument()
  })
})
