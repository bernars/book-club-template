// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RSVPWidget from './RSVPWidget'
import { useMember } from '@/lib/MemberContext'
import type { MeetingRsvp, Member } from '@/lib/types'

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(),
}))

vi.mock('@/lib/data', () => ({
  upsertRsvp: vi.fn().mockResolvedValue({ error: null }),
}))

vi.mock('./SignInPrompt', () => ({
  default: ({ action }: { action: string }) => <span>Sign in to {action}</span>,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

global.fetch = vi.fn().mockResolvedValue({ ok: true } as Response)

function mockMemberCtx(memberId = '') {
  vi.mocked(useMember).mockReturnValue({
    memberId,
    memberName: '',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
}

const MEMBER: Member = {
  id: 'member-1',
  name: 'Maya L',
  email: '',
  is_active: true,
  is_admin: false,
  auth_user_id: null,
  created_at: '',
}

const ALL_MEMBERS = [{ id: 'member-1', name: 'Maya L' }]

function makeRsvp(overrides: Partial<MeetingRsvp> = {}): MeetingRsvp {
  return {
    id: 'rsvp-1',
    meeting_id: 'meeting-1',
    member_id: 'member-1',
    status: 'yes',
    created_at: '2026-03-01T10:00:00Z',
    updated_at: '2026-03-01T10:00:00Z',
    member: MEMBER,
    ...overrides,
  }
}

beforeEach(() => {
  mockMemberCtx()
})

// ── No member ─────────────────────────────────────────────────────────────────

describe('RSVPWidget — no signed-in member', () => {
  it('shows SignInPrompt', () => {
    render(
      <RSVPWidget meetingId="meeting-1" initialRsvps={[]} allMembers={ALL_MEMBERS} hasHost={false} meetingDate="2026-08-01" />
    )
    expect(screen.getByText(/Sign in to RSVP/)).toBeInTheDocument()
  })
})

// ── RSVP summary ──────────────────────────────────────────────────────────────

describe('RSVPWidget — RSVP summary', () => {
  it('shows "No responses yet" when no one has RSVPd', () => {
    render(
      <RSVPWidget meetingId="meeting-1" initialRsvps={[]} allMembers={ALL_MEMBERS} hasHost={false} meetingDate="2026-08-01" />
    )
    expect(screen.getByText('No responses yet')).toBeInTheDocument()
  })

  it('shows the member name in the summary when an RSVP exists', () => {
    render(
      <RSVPWidget
        meetingId="meeting-1"
        initialRsvps={[makeRsvp()]}
        allMembers={ALL_MEMBERS}
        hasHost={false}
        meetingDate="2026-08-01"
      />
    )
    expect(screen.getByText(/Maya L/)).toBeInTheDocument()
  })

  it('shows the ↻ indicator for a changed RSVP (updated > 5 min after created)', () => {
    const changed = makeRsvp({
      created_at: '2026-03-01T10:00:00Z',
      updated_at: '2026-03-01T10:10:00Z',
    })
    render(
      <RSVPWidget meetingId="meeting-1" initialRsvps={[changed]} allMembers={ALL_MEMBERS} hasHost={false} meetingDate="2026-08-01" />
    )
    expect(screen.getByTitle('Changed response')).toBeInTheDocument()
  })

  it('does not show ↻ for an RSVP that was not changed', () => {
    render(
      <RSVPWidget meetingId="meeting-1" initialRsvps={[makeRsvp()]} allMembers={ALL_MEMBERS} hasHost={false} meetingDate="2026-08-01" />
    )
    expect(screen.queryByTitle('Changed response')).not.toBeInTheDocument()
  })
})

// ── Member action ─────────────────────────────────────────────────────────────

describe('RSVPWidget — member action', () => {
  it('shows "+ RSVP" button when a member is signed in', () => {
    mockMemberCtx('member-1')
    render(
      <RSVPWidget meetingId="meeting-1" initialRsvps={[]} allMembers={ALL_MEMBERS} hasHost={false} meetingDate="2026-08-01" />
    )
    expect(screen.getByText('+ RSVP')).toBeInTheDocument()
  })
})

// ── Date-change re-confirm (#148) ──────────────────────────────────────────────

describe('RSVPWidget — re-confirming after a date change', () => {
  const CHANGED_AT = '2026-07-20T12:00:00.000Z'

  function rsvpFor(memberId: string, updatedAt: string): MeetingRsvp {
    return {
      id: `rsvp-${memberId}`,
      meeting_id: 'meeting-1',
      member_id: memberId,
      status: 'yes',
      created_at: updatedAt,
      updated_at: updatedAt,
      member: { ...MEMBER, id: memberId },
    }
  }

  it('asks the member to re-confirm when their reply predates the date change', () => {
    mockMemberCtx('member-1')
    render(
      <RSVPWidget
        meetingId="meeting-1"
        initialRsvps={[rsvpFor('member-1', '2026-07-19T12:00:00.000Z')]}
        allMembers={ALL_MEMBERS}
        hasHost={false}
        dateChangedAt={CHANGED_AT}
        meetingDate="2026-08-02"
      />
    )
    expect(screen.getByText(/does the new date work/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /the new date works!/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /have fun/i })).toBeInTheDocument()
    // The generic control is replaced, not duplicated
    expect(screen.queryByRole('button', { name: /\+ RSVP/i })).not.toBeInTheDocument()
  })

  it('does not ask when the reply came after the date change', () => {
    mockMemberCtx('member-1')
    render(
      <RSVPWidget
        meetingId="meeting-1"
        initialRsvps={[rsvpFor('member-1', '2026-07-21T12:00:00.000Z')]}
        allMembers={ALL_MEMBERS}
        hasHost={false}
        dateChangedAt={CHANGED_AT}
        meetingDate="2026-08-02"
      />
    )
    expect(screen.queryByText(/does the new date work/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /\+ RSVP/i })).toBeInTheDocument()
  })

  it('does not ask when the date has never changed', () => {
    mockMemberCtx('member-1')
    render(
      <RSVPWidget
        meetingId="meeting-1"
        initialRsvps={[rsvpFor('member-1', '2026-07-19T12:00:00.000Z')]}
        allMembers={ALL_MEMBERS}
        hasHost={false}
        dateChangedAt={null}
        meetingDate="2026-08-02"
      />
    )
    expect(screen.queryByText(/does the new date work/i)).not.toBeInTheDocument()
  })

  it('does not ask a member who never replied', () => {
    mockMemberCtx('member-2')
    render(
      <RSVPWidget
        meetingId="meeting-1"
        initialRsvps={[rsvpFor('member-1', '2026-07-19T12:00:00.000Z')]}
        allMembers={ALL_MEMBERS}
        hasHost={false}
        dateChangedAt={CHANGED_AT}
        meetingDate="2026-08-02"
      />
    )
    expect(screen.queryByText(/does the new date work/i)).not.toBeInTheDocument()
  })
})

// ── Re-confirm feedback (#153) ─────────────────────────────────────────────────

describe('RSVPWidget — re-confirm gives visible feedback', () => {
  const CHANGED_AT = '2026-07-20T12:00:00.000Z'
  const staleRsvp: MeetingRsvp = {
    id: 'rsvp-1',
    meeting_id: 'meeting-1',
    member_id: 'member-1',
    status: 'yes',
    created_at: '2026-07-19T12:00:00.000Z',
    updated_at: '2026-07-19T12:00:00.000Z',
    member: MEMBER,
  }

  function renderStale() {
    mockMemberCtx('member-1')
    return render(
      <RSVPWidget
        meetingId="meeting-1"
        initialRsvps={[staleRsvp]}
        allMembers={ALL_MEMBERS}
        hasHost={false}
        dateChangedAt={CHANGED_AT}
        meetingDate="2026-08-07"
      />
    )
  }

  // Previously the prompt just vanished, which read as "nothing happened" and
  // led members to RSVP a second time.
  it('confirms in place after accepting the new date', async () => {
    renderStale()
    await userEvent.click(screen.getByRole('button', { name: /the new date works/i }))

    expect(await screen.findByText(/you're down for/i)).toBeInTheDocument()
    expect(screen.queryByText(/does the new date work/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /\+ RSVP/i })).not.toBeInTheDocument()
  })

  it('confirms after declining too', async () => {
    renderStale()
    await userEvent.click(screen.getByRole('button', { name: /have fun/i }))
    expect(await screen.findByText(/thanks for letting us know/i)).toBeInTheDocument()
  })
})
