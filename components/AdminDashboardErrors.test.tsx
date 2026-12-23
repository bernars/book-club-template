// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Meeting, Member, Book, VoteRound } from '@/lib/types'

// The schedule-poll manager pulls from @/lib/data; keep it inert for imports.
vi.mock('@/lib/data', () => ({ getOpenSchedulePoll: vi.fn() }))

import {
  NewMeetingForm,
  HostManager,
  MeetingBookControl,
  VoteRoundManager,
} from './AdminDashboard'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-1',
    date: '2026-08-01',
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

function makeMember(id: string, name: string): Member {
  return { id, name, email: '', is_active: true, is_admin: false, auth_user_id: null, created_at: '' }
}

function makeBook(id: string, title: string): Book {
  return {
    id, title, author: 'Author', cover_url: null, description: null, source: null,
    suggested_by: null, suggestion_note: null, is_nonfiction: false, archived: false, created_at: '',
  }
}

function makeRound(overrides: Partial<VoteRound> = {}): VoteRound {
  return {
    id: 'round-1',
    target_meeting_id: null,
    suggestion_opens_at: null,
    suggestion_closes_at: '2026-08-10T00:00:00Z',
    vote_opens_at: '2026-08-10T00:00:00Z',
    vote_closes_at: '2026-08-17T00:00:00Z',
    extended_closes_at: null,
    status: 'suggesting',
    winner_book_id: null,
    rcv_trace: null,
    created_at: '',
    ...overrides,
  }
}

const ok = (body: unknown = {}) => ({ ok: true, json: async () => body }) as Response
const fail = () => ({ ok: false, json: async () => ({ error: 'nope' }) }) as Response

beforeEach(() => {
  vi.clearAllMocks()
  global.fetch = vi.fn()
})

// ── New Meeting ─────────────────────────────────────────────────────────────────

describe('NewMeetingForm', () => {
  it('shows an inline error and no success when creation fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(fail())
    const onCreated = vi.fn()
    const { container } = render(<NewMeetingForm members={[]} books={[]} onCreated={onCreated} />)

    // The date input has no associated label, so set it directly to enable the button.
    const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement
    fireEvent.change(dateInput, { target: { value: '2026-09-01' } })
    await userEvent.click(screen.getByRole('button', { name: /create meeting/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't create the meeting/i)
    expect(onCreated).not.toHaveBeenCalled()
    expect(screen.queryByText(/meeting created/i)).not.toBeInTheDocument()
  })
})

// ── Host ────────────────────────────────────────────────────────────────────────

describe('HostManager', () => {
  it('shows an error and does not report saved when the save fails', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(ok([])) // hosting-history load in useEffect
      .mockResolvedValueOnce(fail()) // the host POST
    const onUpdated = vi.fn()
    const members = [makeMember('m-1', 'Alex')]
    render(<HostManager meeting={makeMeeting()} members={members} onUpdated={onUpdated} />)

    await userEvent.selectOptions(screen.getByRole('combobox'), 'm-1')
    await userEvent.click(screen.getByRole('button', { name: /save host/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent("The host wasn't saved, so this meeting's host hasn't changed. Select Save host again.")
    expect(onUpdated).not.toHaveBeenCalled()
    expect(screen.queryByText(/✓ Saved/)).not.toBeInTheDocument()
  })
})

// ── Meeting book control ──────────────────────────────────────────────────────

describe('MeetingBookControl', () => {
  it('shows an error and does not report saved when saving the book fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(fail())
    const onUpdated = vi.fn()
    render(<MeetingBookControl meeting={makeMeeting()} books={[makeBook('b-1', 'Trust')]} onUpdated={onUpdated} />)

    // Selecting a book enables Save (the button is disabled until the book changes).
    await userEvent.selectOptions(screen.getByRole('combobox'), 'b-1')
    await userEvent.click(screen.getByRole('button', { name: /save/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/wasn't saved/i)
    expect(onUpdated).not.toHaveBeenCalled()
    expect(screen.queryByText(/✓ Saved/)).not.toBeInTheDocument()
  })
})

// ── Vote round advance ──────────────────────────────────────────────────────────

describe('VoteRoundManager — advance', () => {
  // Regression: #137 — the advance handler used to flip the round to "voting"
  // in the UI even on a failed request, showing success that never happened.
  it('does not advance the round and shows an error when the request fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(fail())
    const onRoundCreated = vi.fn()
    render(
      <VoteRoundManager
        meetings={[]}
        activeRound={makeRound({ status: 'suggesting' })}
        voteCount={0}
        quorum={3}
        onRoundCreated={onRoundCreated}
        onRoundClosed={vi.fn()}
      />
    )

    await userEvent.click(screen.getByRole('button', { name: /open voting now/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't open voting/i)
    expect(onRoundCreated).not.toHaveBeenCalled()
  })

  it('advances the round when the request succeeds', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(ok({}))
    const onRoundCreated = vi.fn()
    render(
      <VoteRoundManager
        meetings={[]}
        activeRound={makeRound({ status: 'suggesting' })}
        voteCount={0}
        quorum={3}
        onRoundCreated={onRoundCreated}
        onRoundClosed={vi.fn()}
      />
    )

    await userEvent.click(screen.getByRole('button', { name: /open voting now/i }))

    await waitFor(() =>
      expect(onRoundCreated).toHaveBeenCalledWith(expect.objectContaining({ status: 'voting' }))
    )
  })
})

// ── Cancel round (#135) ─────────────────────────────────────────────────────────

describe('VoteRoundManager — cancelling a round', () => {
  function renderVoting(onRoundClosed = vi.fn()) {
    render(
      <VoteRoundManager
        meetings={[]}
        activeRound={makeRound({ status: 'voting' })}
        voteCount={2}
        quorum={3}
        onRoundCreated={vi.fn()}
        onRoundClosed={onRoundClosed}
      />
    )
    return onRoundClosed
  }

  // The point of #135: without this, the only exit from a mistaken round is
  // closing it, which picks a winner and emails the whole club.
  it('confirms before cancelling, and does nothing if kept', async () => {
    renderVoting()
    await userEvent.click(screen.getByRole('button', { name: /^cancel round$/i }))
    // Names the actual cost rather than a vague warning
    expect(screen.getByText(/the 2 votes cast so far will be discarded/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /keep it/i }))
    expect(global.fetch).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /^cancel round$/i })).toBeInTheDocument()
  })

  it.each([
    [2, '2 of 3 required votes submitted — quorum not yet met', true],
    [3, '3 of 3 required votes submitted', false],
  ])('with %i of 3 votes, says "%s"', (votes, line, warns) => {
    render(
      <VoteRoundManager
        meetings={[]}
        activeRound={makeRound({ status: 'voting' })}
        voteCount={votes}
        quorum={3}
        onRoundCreated={vi.fn()}
        onRoundClosed={vi.fn()}
      />
    )
    expect(screen.getByText(line)).toBeInTheDocument()
    expect(screen.queryAllByText(/the book with the most interest will win instead/)).toHaveLength(warns ? 1 : 0)
  })

  it('says so plainly when there are no votes to lose', async () => {
    render(
      <VoteRoundManager
        meetings={[]}
        activeRound={makeRound({ status: 'voting' })}
        voteCount={0}
        quorum={3}
        onRoundCreated={vi.fn()}
        onRoundClosed={vi.fn()}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /^cancel round$/i }))
    expect(screen.getByText(/no votes have been cast yet/i)).toBeInTheDocument()
  })

  it('cancels the round and clears it from the panel', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(ok({ cancelled: true }))
    const onRoundClosed = renderVoting()

    await userEvent.click(screen.getByRole('button', { name: /^cancel round$/i }))
    await userEvent.click(screen.getByRole('button', { name: /yes, cancel it/i }))

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/vote-rounds/round-1/cancel',
        expect.objectContaining({ method: 'POST' })
      )
    )
    expect(onRoundClosed).toHaveBeenCalled()
  })

  it('shows an error and keeps the round when cancelling fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(fail())
    const onRoundClosed = renderVoting()

    await userEvent.click(screen.getByRole('button', { name: /^cancel round$/i }))
    await userEvent.click(screen.getByRole('button', { name: /yes, cancel it/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't cancel the round/i)
    expect(onRoundClosed).not.toHaveBeenCalled()
  })

  // Cancelling must never run the count or announce anything
  it('does not touch the close endpoint', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(ok({ cancelled: true }))
    renderVoting()
    await userEvent.click(screen.getByRole('button', { name: /^cancel round$/i }))
    await userEvent.click(screen.getByRole('button', { name: /yes, cancel it/i }))

    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    const urls = vi.mocked(global.fetch).mock.calls.map(c => String(c[0]))
    expect(urls.some(u => u.includes('/close'))).toBe(false)
    expect(urls.some(u => u.includes('/emails'))).toBe(false)
  })
})
