// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import SchedulePollResponse from './SchedulePollResponse'
import { useMember } from '@/lib/MemberContext'
import * as data from '@/lib/data'
import type { SchedulePoll } from '@/lib/types'

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(),
}))

vi.mock('@/lib/data', () => ({
  upsertPollResponse: vi.fn().mockResolvedValue({ error: null }),
}))

vi.mock('./SignInPrompt', () => ({
  default: ({ action }: { action: string }) => <span>Sign in to {action}</span>,
}))

function mockMember(overrides: { memberId?: string; isLoadingAuth?: boolean } = {}) {
  vi.mocked(useMember).mockReturnValue({
    memberId: overrides.memberId ?? 'member-1',
    memberName: 'Maya L',
    isAdmin: false, identityUnavailable: false,
    isLoadingAuth: overrides.isLoadingAuth ?? false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
}

function makePoll(overrides: Partial<SchedulePoll> = {}): SchedulePoll {
  return {
    id: 'poll-1',
    meeting_id: 'meeting-1',
    proposed_dates: ['2026-07-10', '2026-07-11'],
    is_open: true,
    created_at: '2026-06-01T00:00:00Z',
    responses: [],
    ...overrides,
  }
}

beforeEach(() => {
  mockMember()
  vi.mocked(data.upsertPollResponse).mockResolvedValue({ error: null })
})

// ── Auth loading ──────────────────────────────────────────────────────────────

describe('SchedulePollResponse — auth loading', () => {
  it('renders nothing while auth is loading', () => {
    mockMember({ memberId: '', isLoadingAuth: true })
    const { container } = render(<SchedulePollResponse poll={makePoll()} />)
    expect(container.firstChild).toBeNull()
  })
})

// ── Signed out ────────────────────────────────────────────────────────────────

describe('SchedulePollResponse — signed out', () => {
  it('shows SignInPrompt when auth has resolved but no member', () => {
    mockMember({ memberId: '', isLoadingAuth: false })
    render(<SchedulePollResponse poll={makePoll()} />)
    expect(screen.getByText(/Sign in to mark your availability/)).toBeInTheDocument()
  })
})

// ── Already responded ─────────────────────────────────────────────────────────

describe('SchedulePollResponse — already responded', () => {
  it('shows confirmation when member already has a response', () => {
    render(
      <SchedulePollResponse
        poll={makePoll({
          responses: [
            {
              id: 'resp-1',
              poll_id: 'poll-1',
              member_id: 'member-1',
              available_dates: ['2026-07-10'],
              created_at: '2026-06-02T00:00:00Z',
            },
          ],
        })}
      />
    )
    expect(screen.getByText(/already responded/)).toBeInTheDocument()
  })
})

// ── Form open / close ─────────────────────────────────────────────────────────

describe('SchedulePollResponse — form open/close', () => {
  it('shows "Mark your availability" button when signed in and not yet responded', () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    expect(screen.getByText(/Mark your availability/)).toBeInTheDocument()
  })

  it('opens the form when button is clicked', () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    expect(screen.getByText(/Check all dates/)).toBeInTheDocument()
  })

  it('closes the form and clears selection when Cancel is clicked', () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    fireEvent.click(screen.getByText('Cancel'))
    expect(screen.queryByText(/Check all dates/)).not.toBeInTheDocument()
  })
})

// ── Submit guard ──────────────────────────────────────────────────────────────

describe('SchedulePollResponse — submit guard', () => {
  it('disables Submit and shows helper text when nothing is selected', () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    expect(screen.getByText('Submit availability').closest('button')).toBeDisabled()
    expect(screen.getByText(/Make a selection/)).toBeInTheDocument()
  })

  it('enables Submit once a date is checked', () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    fireEvent.click(screen.getByLabelText(/Jul 10/))
    expect(screen.getByText('Submit availability').closest('button')).not.toBeDisabled()
    expect(screen.queryByText(/Make a selection/)).not.toBeInTheDocument()
  })

  it('enables Submit when "None of these dates work" is checked', () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    fireEvent.click(screen.getByLabelText(/None of these dates/))
    expect(screen.getByText('Submit availability').closest('button')).not.toBeDisabled()
  })
})

// ── None option ───────────────────────────────────────────────────────────────

describe('SchedulePollResponse — none option', () => {
  it('disables date checkboxes when "None" is checked', () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    fireEvent.click(screen.getByLabelText(/None of these dates/))
    // The two date checkboxes should be disabled. Checking the count first means
    // an empty list can't pass by having nothing to check.
    const allCheckboxes = screen.getAllByRole('checkbox')
    const dateCheckboxInputs = allCheckboxes.filter(cb => cb !== screen.getByLabelText(/None of these dates/))
    expect(dateCheckboxInputs).toHaveLength(2)
    dateCheckboxInputs.forEach(cb => expect(cb).toBeDisabled())
  })

  it('unchecks "None" when a date is selected', () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    fireEvent.click(screen.getByLabelText(/None of these dates/))
    expect(screen.getByLabelText(/None of these dates/)).toBeChecked()
    fireEvent.click(screen.getByLabelText(/Jul 10/))
    expect(screen.getByLabelText(/None of these dates/)).not.toBeChecked()
  })

  it('submits empty dates and shows "we\'ll miss you" message', async () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    fireEvent.click(screen.getByLabelText(/None of these dates/))
    fireEvent.click(screen.getByText('Submit availability'))
    await waitFor(() => {
      expect(data.upsertPollResponse).toHaveBeenCalledWith('poll-1', 'member-1', [])
      expect(screen.getByText(/we'll miss you/)).toBeInTheDocument()
    })
  })
})

// ── Submission ────────────────────────────────────────────────────────────────

describe('SchedulePollResponse — submission', () => {
  it('calls upsertPollResponse with selected dates and shows success', async () => {
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    fireEvent.click(screen.getByLabelText(/Jul 10/))
    fireEvent.click(screen.getByText('Submit availability'))
    await waitFor(() => {
      expect(data.upsertPollResponse).toHaveBeenCalledWith('poll-1', 'member-1', ['2026-07-10'])
      expect(screen.getByText(/Response saved/)).toBeInTheDocument()
    })
  })

  it('shows error message when upsertPollResponse fails', async () => {
    vi.mocked(data.upsertPollResponse).mockResolvedValue({ error: 'DB error' })
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    fireEvent.click(screen.getByLabelText(/Jul 10/))
    fireEvent.click(screen.getByText('Submit availability'))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Something went wrong/)
    })
    expect(screen.queryByText(/Response saved/)).not.toBeInTheDocument()
  })

  it('shows error and re-enables button when upsertPollResponse throws', async () => {
    vi.mocked(data.upsertPollResponse).mockRejectedValue(new Error('Network error'))
    render(<SchedulePollResponse poll={makePoll()} />)
    fireEvent.click(screen.getByText(/Mark your availability/))
    fireEvent.click(screen.getByLabelText(/Jul 10/))
    fireEvent.click(screen.getByText('Submit availability'))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Something went wrong/)
    })
    expect(screen.getByText('Submit availability').closest('button')).not.toBeDisabled()
  })
})
