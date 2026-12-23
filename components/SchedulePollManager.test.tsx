// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Meeting, SchedulePoll, SchedulePollResponse, Member } from '@/lib/types'

// ── Mocks ─────────────────────────────────────────────────────────────────────
// vi.hoisted ensures mockGetOpenSchedulePoll exists when the vi.mock factory
// runs (factories are hoisted to the top of the file, before const declarations).
// The mock intercepts both static and dynamic imports of @/lib/data, including
// the import('@/lib/data') call inside SchedulePollManager's useEffect.

const { mockGetOpenSchedulePoll } = vi.hoisted(() => ({
  mockGetOpenSchedulePoll: vi.fn(),
}))

// Kept only so any stray import of @/lib/data stays inert; the manager reads
// poll state over the API now (#139).
vi.mock('@/lib/data', () => ({
  getOpenSchedulePoll: mockGetOpenSchedulePoll,
}))

/**
 * The poll GET is routed by URL; every other request resolves ok. Mirrors the
 * API shape { poll } so the component's parsing is exercised, not bypassed.
 */
function routePollFetch() {
  global.fetch = vi.fn(async (url: string | URL | Request, opts?: RequestInit) => {
    const href = String(url)
    if (href.includes('/schedule-poll') && (opts?.method ?? 'GET') === 'GET') {
      const poll = await mockGetOpenSchedulePoll(meetingIdFrom(href))
      return { ok: true, json: async () => ({ poll: poll ?? null }) } as Response
    }
    return { ok: true, json: async () => ({}) } as Response
  }) as typeof fetch
}

global.fetch = vi.fn()

import { SchedulePollManager } from './AdminDashboard'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'meeting-july',
    date: '2026-07-04',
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

function makeResponse(memberId: string, memberName: string, availableDates: string[]): SchedulePollResponse {
  return {
    id: `resp-${memberId}`,
    poll_id: 'poll-1',
    member_id: memberId,
    available_dates: availableDates,
    created_at: '',
    member: makeMember(memberId, memberName),
  }
}

function makePoll(overrides: Partial<SchedulePoll> = {}): SchedulePoll {
  return {
    id: 'poll-1',
    meeting_id: 'meeting-july',
    proposed_dates: ['2026-07-11', '2026-07-18'],
    is_open: true,
    created_at: '',
    responses: [],
    ...overrides,
  }
}

// Controls successive fetch() responses in order, repeating the last one.
function mockFetch(...responses: { ok: boolean; body?: object }[]) {
  let call = 0
  vi.mocked(global.fetch).mockImplementation((_url, init?: RequestInit) => {
    // The poll GET is background loading, not part of the scripted sequence, so
    // it's served from mockGetOpenSchedulePoll and doesn't consume a response (#139).
    if ((init?.method ?? 'GET') === 'GET') {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(mockGetOpenSchedulePoll(meetingIdFrom(String(_url)))).then(
            poll => ({ poll: poll ?? null })
          ),
      } as Response)
    }
    const r = responses[Math.min(call++, responses.length - 1)]
    return Promise.resolve({
      ok: r.ok,
      json: () => Promise.resolve(r.body ?? {}),
    } as Response)
  })
}

function renderManager(meeting: Meeting = makeMeeting()) {
  return render(<SchedulePollManager meetings={[meeting]} />)
}

beforeEach(() => {
  vi.clearAllMocks()
  // mockClear keeps implementations, and one test installs a never-resolving
  // promise to hold the loading state — reset so it can't leak into the rest.
  mockGetOpenSchedulePoll.mockReset()
  mockGetOpenSchedulePoll.mockResolvedValue(null)
  routePollFetch()
})


/** `/api/meetings/{id}/schedule-poll` → `{id}` */
function meetingIdFrom(href: string): string {
  return href.split('/api/meetings/')[1]?.split('/')[0] ?? ''
}

/** Fetch calls that change something, i.e. everything but the poll GET (#139). */
function writeCalls(): [string, RequestInit][] {
  return vi.mocked(global.fetch).mock.calls.filter(
    ([, init]) => !!(init as RequestInit | undefined)?.method &&
      (init as RequestInit).method !== 'GET'
  ) as [string, RequestInit][]
}

// ── Meeting selector ──────────────────────────────────────────────────────────

describe('SchedulePollManager — meeting selector', () => {
  it('hides the selector when only one meeting is provided', async () => {
    mockGetOpenSchedulePoll.mockResolvedValue(null)
    renderManager()
    await waitFor(() => screen.getByText(/Propose 2–3 alternative dates/))
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('shows the selector when multiple meetings are provided', async () => {
    mockGetOpenSchedulePoll.mockResolvedValue(null)
    render(
      <SchedulePollManager
        meetings={[
          makeMeeting({ id: 'meeting-july', date: '2026-07-04' }),
          makeMeeting({ id: 'meeting-aug', date: '2026-08-01' }),
        ]}
      />
    )
    await waitFor(() => screen.getByRole('combobox'))
    expect(screen.getByRole('combobox')).toBeInTheDocument()
  })

  it('defaults to the first meeting in the list', async () => {
    mockGetOpenSchedulePoll.mockResolvedValue(null)
    render(
      <SchedulePollManager
        meetings={[
          makeMeeting({ id: 'meeting-july', date: '2026-07-04' }),
          makeMeeting({ id: 'meeting-aug', date: '2026-08-01' }),
        ]}
      />
    )
    await waitFor(() => screen.getByRole('combobox'))
    expect(screen.getByRole('combobox')).toHaveValue('meeting-july')
    expect(mockGetOpenSchedulePoll).toHaveBeenCalledWith('meeting-july')
  })
})

// ── Loading ───────────────────────────────────────────────────────────────────

describe('SchedulePollManager — loading', () => {
  it('shows "Loading…" while the poll fetch is in flight', () => {
    mockGetOpenSchedulePoll.mockReturnValue(new Promise(() => {}))
    renderManager()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })
})

// ── No existing poll → CreatePollForm ─────────────────────────────────────────

describe('SchedulePollManager — no existing poll', () => {
  beforeEach(() => {
    mockGetOpenSchedulePoll.mockResolvedValue(null)
  })

  it('shows the creation form once the fetch resolves', async () => {
    renderManager()
    await waitFor(() =>
      expect(screen.getByText(/Propose 2–3 alternative dates/)).toBeInTheDocument()
    )
  })

  it('disables "Open poll" until 2 dates are filled', async () => {
    renderManager()
    await waitFor(() => screen.getByRole('button', { name: 'Open poll' }))
    expect(screen.getByRole('button', { name: 'Open poll' })).toBeDisabled()
  })

  it('enables "Open poll" when 2 dates are filled', async () => {
    renderManager()
    await waitFor(() => screen.getAllByDisplayValue(''))
    const [first, second] = screen.getAllByDisplayValue('')
    await userEvent.type(first, '2026-07-11')
    await userEvent.type(second, '2026-07-18')
    expect(screen.getByRole('button', { name: 'Open poll' })).not.toBeDisabled()
  })

  it('POSTs to the correct endpoint with the filled dates', async () => {
    mockFetch({ ok: true })
    mockGetOpenSchedulePoll
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makePoll())

    renderManager()
    await waitFor(() => screen.getAllByDisplayValue(''))
    const [first, second] = screen.getAllByDisplayValue('')
    await userEvent.type(first, '2026-07-11')
    await userEvent.type(second, '2026-07-18')
    await userEvent.click(screen.getByRole('button', { name: 'Open poll' }))

    await waitFor(() => expect(vi.mocked(global.fetch)).toHaveBeenCalled())
    const [url, init] = writeCalls()[0]
    expect(url).toBe('/api/meetings/meeting-july/schedule-poll')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toMatchObject({
      proposedDates: expect.arrayContaining(['2026-07-11', '2026-07-18']),
    })
  })

  it('shows an inline error when the POST fails', async () => {
    mockFetch({ ok: false, body: { error: 'Database unavailable' } })

    renderManager()
    await waitFor(() => screen.getAllByDisplayValue(''))
    const [first, second] = screen.getAllByDisplayValue('')
    await userEvent.type(first, '2026-07-11')
    await userEvent.type(second, '2026-07-18')
    await userEvent.click(screen.getByRole('button', { name: 'Open poll' }))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent("The poll wasn't opened, so members can't vote on dates yet. Select Open poll again.")
    )
  })

  it('falls back to a generic error when the API body has no error field', async () => {
    mockFetch({ ok: false, body: {} })

    renderManager()
    await waitFor(() => screen.getAllByDisplayValue(''))
    const [first, second] = screen.getAllByDisplayValue('')
    await userEvent.type(first, '2026-07-11')
    await userEvent.type(second, '2026-07-18')
    await userEvent.click(screen.getByRole('button', { name: 'Open poll' }))

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(screen.getByRole('alert').textContent).not.toBe('')
  })

  it('transitions to the resolve view after a successful creation', async () => {
    mockFetch({ ok: true })
    mockGetOpenSchedulePoll
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makePoll())

    renderManager()
    await waitFor(() => screen.getAllByDisplayValue(''))
    const [first, second] = screen.getAllByDisplayValue('')
    await userEvent.type(first, '2026-07-11')
    await userEvent.type(second, '2026-07-18')
    await userEvent.click(screen.getByRole('button', { name: 'Open poll' }))

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Set date and close poll' })).toBeInTheDocument()
    )
    expect(screen.queryByRole('button', { name: 'Open poll' })).not.toBeInTheDocument()
  })
})

// ── Existing poll → tally ─────────────────────────────────────────────────────

describe('SchedulePollManager — existing poll: tally', () => {
  it('shows the response count', async () => {
    mockGetOpenSchedulePoll.mockResolvedValue(
      makePoll({ responses: [makeResponse('m1', 'Ana', ['2026-07-11'])] })
    )
    renderManager()
    await waitFor(() => expect(screen.getByText(/Responses — 1 of 8/)).toBeInTheDocument())
  })

  it('lists who is available for each date', async () => {
    mockGetOpenSchedulePoll.mockResolvedValue(
      makePoll({
        responses: [
          makeResponse('m1', 'Ana', ['2026-07-11', '2026-07-18']),
          makeResponse('m2', 'Beth', ['2026-07-11']),
        ],
      })
    )
    renderManager()
    await waitFor(() => screen.getByText(/Responses/))
    expect(screen.getByText(/2 — Ana, Beth/)).toBeInTheDocument()
    expect(screen.getByText(/1 — Ana/)).toBeInTheDocument()
  })

  it('shows "no responses yet" for a date nobody selected', async () => {
    mockGetOpenSchedulePoll.mockResolvedValue(
      makePoll({ responses: [makeResponse('m1', 'Ana', ['2026-07-11'])] })
    )
    renderManager()
    await waitFor(() => screen.getByText(/Responses/))
    expect(screen.getByText(/no responses yet/)).toBeInTheDocument()
  })

  it('shows "no responses yet" on every proposed date when nobody has responded', async () => {
    mockGetOpenSchedulePoll.mockResolvedValue(makePoll({ responses: [] }))
    renderManager()
    await waitFor(() => screen.getByText(/Responses — 0 of 8/))
    const noResponseTexts = screen.getAllByText(/no responses yet/)
    expect(noResponseTexts).toHaveLength(2) // one per proposed date
  })
})

// ── Existing poll → date selection ────────────────────────────────────────────

describe('SchedulePollManager — existing poll: date selection', () => {
  beforeEach(() => {
    mockGetOpenSchedulePoll.mockResolvedValue(makePoll())
  })

  it('renders one radio per proposed date plus "A different date"', async () => {
    renderManager()
    await waitFor(() => screen.getAllByRole('radio'))
    expect(screen.getAllByRole('radio')).toHaveLength(3) // Jul 11, Jul 18, other
  })

  it('disables the submit button until a radio is selected', async () => {
    renderManager()
    await waitFor(() => screen.getByRole('button', { name: 'Set date and close poll' }))
    expect(screen.getByRole('button', { name: 'Set date and close poll' })).toBeDisabled()
  })

  it('enables the submit button when a proposed date is selected', async () => {
    renderManager()
    await waitFor(() => screen.getAllByRole('radio'))
    await userEvent.click(screen.getAllByRole('radio')[0])
    expect(screen.getByRole('button', { name: 'Set date and close poll' })).not.toBeDisabled()
  })

  it('keeps the submit button disabled when "A different date" is selected but the input is empty', async () => {
    renderManager()
    await waitFor(() => screen.getByLabelText('A different date'))
    await userEvent.click(screen.getByLabelText('A different date'))
    expect(screen.getByRole('button', { name: 'Set date and close poll' })).toBeDisabled()
  })

  it('hides the custom date input until "A different date" is selected', async () => {
    renderManager()
    await waitFor(() => screen.getByLabelText('A different date'))
    expect(document.querySelectorAll('input[type="date"]')).toHaveLength(0)
  })

  it('reveals the custom date input when "A different date" is selected', async () => {
    renderManager()
    await waitFor(() => screen.getByLabelText('A different date'))
    await userEvent.click(screen.getByLabelText('A different date'))
    expect(document.querySelectorAll('input[type="date"]')).toHaveLength(1)
  })
})

// ── Existing poll → submit ────────────────────────────────────────────────────

describe('SchedulePollManager — existing poll: submit', () => {
  beforeEach(() => {
    mockGetOpenSchedulePoll.mockResolvedValue(makePoll())
  })

  async function selectFirstProposedDate() {
    await waitFor(() => screen.getAllByRole('radio'))
    await userEvent.click(screen.getAllByRole('radio')[0]) // Jul 11
  }

  it('calls PATCH on the schedule-poll endpoint first', async () => {
    mockFetch({ ok: true }, { ok: true })
    renderManager()
    await selectFirstProposedDate()
    await userEvent.click(screen.getByRole('button', { name: 'Set date and close poll' }))

    await waitFor(() => expect(writeCalls()).toHaveLength(2))
    const [firstUrl, firstInit] = writeCalls()[0]
    expect(firstUrl).toBe('/api/meetings/meeting-july/schedule-poll')
    expect(firstInit.method).toBe('PATCH')
  })

  it('calls PATCH on the meeting endpoint second, with the selected date', async () => {
    mockFetch({ ok: true }, { ok: true })
    renderManager()
    await selectFirstProposedDate()
    await userEvent.click(screen.getByRole('button', { name: 'Set date and close poll' }))

    await waitFor(() => expect(writeCalls()).toHaveLength(2))
    const [secondUrl, secondInit] = writeCalls()[1]
    expect(secondUrl).toBe('/api/meetings/meeting-july')
    expect(secondInit.method).toBe('PATCH')
    expect(JSON.parse(secondInit.body as string)).toEqual({ date: '2026-07-11' })
  })

  it('does not call the meeting endpoint when poll-close fails', async () => {
    mockFetch({ ok: false, body: { error: 'Poll close failed' } })
    renderManager()
    await selectFirstProposedDate()
    await userEvent.click(screen.getByRole('button', { name: 'Set date and close poll' }))

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(writeCalls()).toHaveLength(1)
  })

  it("shows the screen's own message, not the API's, when the poll-close request fails (#247)", async () => {
    mockFetch({ ok: false, body: { error: 'Connection timeout' } })
    renderManager()
    await selectFirstProposedDate()
    await userEvent.click(screen.getByRole('button', { name: 'Set date and close poll' }))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent("The poll is still open and the date hasn't changed. Select Set date and close poll again.")
    )
    expect(screen.queryByText(/Connection timeout/)).not.toBeInTheDocument()
  })

  it('falls back to a "no changes were made" message when poll-close returns no error field', async () => {
    mockFetch({ ok: false, body: {} })
    renderManager()
    await selectFirstProposedDate()
    await userEvent.click(screen.getByRole('button', { name: 'Set date and close poll' }))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent("The poll is still open and the date hasn't changed.")
    )
  })

  it('shows a date-update error that confirms the poll was already closed', async () => {
    mockFetch({ ok: true }, { ok: false, body: { error: 'Invalid date format' } })
    renderManager()
    await selectFirstProposedDate()
    await userEvent.click(screen.getByRole('button', { name: 'Set date and close poll' }))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent("The poll is closed, but the meeting's date wasn't changed. Use Change date or time in the Date section to set it.")
    )
    expect(screen.queryByText(/Invalid date format/)).not.toBeInTheDocument()
  })

  it('shows the success message with the chosen date after both calls succeed', async () => {
    mockFetch({ ok: true }, { ok: true })
    renderManager()
    await selectFirstProposedDate()
    await userEvent.click(screen.getByRole('button', { name: 'Set date and close poll' }))

    await waitFor(() =>
      expect(screen.getByText(/Poll closed and meeting date updated/)).toBeInTheDocument()
    )
    expect(screen.getByText(/Jul 11/)).toBeInTheDocument()
  })

  it('resets to the loading state when a different meeting is selected', async () => {
    const meetingA = makeMeeting({ id: 'meeting-july', date: '2026-07-04' })
    const meetingB = makeMeeting({ id: 'meeting-aug', date: '2026-08-01' })
    mockGetOpenSchedulePoll
      .mockResolvedValueOnce(makePoll())   // initial load for July
      .mockResolvedValueOnce(null)         // load for August
    render(<SchedulePollManager meetings={[meetingA, meetingB]} />)
    await waitFor(() => screen.getAllByRole('radio'))

    await userEvent.selectOptions(screen.getByRole('combobox'), 'meeting-aug')

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Open poll' })).toBeInTheDocument()
    )
    expect(mockGetOpenSchedulePoll).toHaveBeenCalledWith('meeting-aug')
  })

  it('sends the custom date when "A different date" is used', async () => {
    mockFetch({ ok: true }, { ok: true })
    renderManager()
    await waitFor(() => screen.getByLabelText('A different date'))
    await userEvent.click(screen.getByLabelText('A different date'))
    await userEvent.type(document.querySelector('input[type="date"]')!, '2026-07-25')
    await userEvent.click(screen.getByRole('button', { name: 'Set date and close poll' }))

    await waitFor(() => expect(writeCalls()).toHaveLength(2))
    const secondInit = writeCalls()[1][1]
    expect(JSON.parse(secondInit.body as string)).toEqual({ date: '2026-07-25' })
  })
})
