// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import MeetingScheduleControl from './MeetingScheduleControl'
import { useMember } from '@/lib/MemberContext'

vi.mock('@/lib/MemberContext', () => ({ useMember: vi.fn() }))

const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }))

function mockMemberCtx(memberId = '') {
  vi.mocked(useMember).mockReturnValue({
    memberId,
    memberName: '',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
}

/** Routes fetch by URL so the admin check and the two PATCHes are order-independent. */
function routeFetch({ isAdmin = false, meetingOk = true, pollOk = true } = {}) {
  global.fetch = vi.fn(async (url: string | URL | Request, opts?: RequestInit) => {
    const href = String(url)
    if (href.includes('/api/admin/check')) {
      return { ok: true, json: async () => ({ isAdmin }) } as Response
    }
    if (href.includes('/schedule-poll')) {
      return { ok: pollOk, json: async () => ({}) } as Response
    }
    if (opts?.method === 'PATCH') {
      return { ok: meetingOk, json: async () => ({}) } as Response
    }
    return { ok: true, json: async () => ({}) } as Response
  }) as typeof fetch
}

const baseProps = {
  meetingId: 'meeting-1',
  date: '2026-08-01',
  startTime: null,
  hostId: 'host-1',
  hasOpenPoll: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  routeFetch()
  mockMemberCtx('host-1')
})

describe('MeetingScheduleControl — visibility', () => {
  it('renders nothing for a member who is neither the host nor an admin', async () => {
    mockMemberCtx('someone-else')
    const { container } = render(<MeetingScheduleControl {...baseProps} />)
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing for a signed-out visitor', async () => {
    mockMemberCtx('')
    const { container } = render(<MeetingScheduleControl {...baseProps} />)
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the control to the meeting host', () => {
    render(<MeetingScheduleControl {...baseProps} />)
    expect(screen.getByRole('button', { name: /change date or time/i })).toBeInTheDocument()
  })

  it('shows the control to an admin who is not the host', async () => {
    mockMemberCtx('someone-else')
    routeFetch({ isAdmin: true })
    render(<MeetingScheduleControl {...baseProps} />)
    expect(await screen.findByRole('button', { name: /change date or time/i })).toBeInTheDocument()
  })
})

describe('MeetingScheduleControl — saving', () => {
  async function openForm() {
    render(<MeetingScheduleControl {...baseProps} />)
    await userEvent.click(screen.getByRole('button', { name: /change date or time/i }))
  }

  it('sends the new date and time', async () => {
    await openForm()
    fireEvent.change(screen.getByLabelText(/new date/i), { target: { value: '2026-08-08' } })
    fireEvent.change(screen.getByLabelText(/start time/i), { target: { value: '19:00' } })
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/meetings/meeting-1',
        expect.objectContaining({ body: JSON.stringify({ date: '2026-08-08', startTime: '19:00' }) })
      )
    })
  })

  it('sends null for the time when left blank', async () => {
    await openForm()
    fireEvent.change(screen.getByLabelText(/new date/i), { target: { value: '2026-08-08' } })
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/meetings/meeting-1',
        expect.objectContaining({ body: JSON.stringify({ date: '2026-08-08', startTime: null }) })
      )
    })
  })

  it('shows an inline error and stays open when the save fails', async () => {
    routeFetch({ meetingOk: false })
    await openForm()
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't change the date/i)
    expect(screen.getByRole('button', { name: /^save$/i })).toBeInTheDocument()
    expect(mockRefresh).not.toHaveBeenCalled()
  })
})

describe('MeetingScheduleControl — open date poll', () => {
  it('warns that saving will also close the poll', async () => {
    render(<MeetingScheduleControl {...baseProps} hasOpenPoll />)
    await userEvent.click(screen.getByRole('button', { name: /change date or time/i }))
    expect(screen.getByText(/this will also close the open date poll/i)).toBeInTheDocument()
  })

  it('closes the poll after the date lands', async () => {
    render(<MeetingScheduleControl {...baseProps} hasOpenPoll />)
    await userEvent.click(screen.getByRole('button', { name: /change date or time/i }))
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/meetings/meeting-1/schedule-poll',
        expect.objectContaining({ method: 'PATCH' })
      )
    })
  })

  // The date change is the intent, so a failed poll close must not discard it —
  // the host keeps the new date and gets a retry.
  it('keeps the date change and offers a retry when only the poll close fails', async () => {
    routeFetch({ pollOk: false })
    render(<MeetingScheduleControl {...baseProps} hasOpenPoll />)
    await userEvent.click(screen.getByRole('button', { name: /change date or time/i }))
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/date changed, but the poll didn't close/i)
    expect(screen.getByRole('button', { name: /close the poll/i })).toBeInTheDocument()
    expect(mockRefresh).toHaveBeenCalled()
  })
})

// ── Date-change email (#148) ───────────────────────────────────────────────────

describe('MeetingScheduleControl — date-change email', () => {
  function routeWithEmail(emailSent: boolean) {
    global.fetch = vi.fn(async (url: string | URL | Request, opts?: RequestInit) => {
      const href = String(url)
      if (href.includes('/api/admin/check')) {
        return { ok: true, json: async () => ({ isAdmin: false }) } as Response
      }
      if (href.includes('/schedule-poll')) {
        return { ok: true, json: async () => ({}) } as Response
      }
      if (opts?.method === 'PATCH') {
        return { ok: true, json: async () => ({ ok: true, emailSent }) } as Response
      }
      return { ok: true, json: async () => ({}) } as Response
    }) as typeof fetch
  }

  async function saveWith(emailSent: boolean) {
    routeWithEmail(emailSent)
    render(<MeetingScheduleControl {...baseProps} />)
    await userEvent.click(screen.getByRole('button', { name: /change date or time/i }))
    fireEvent.change(screen.getByLabelText(/new date/i), { target: { value: '2026-08-08' } })
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))
  }

  it('closes quietly when the club was emailed', async () => {
    await saveWith(true)
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  // The date change stands either way — the host just needs to know nobody was told
  it('warns when the change saved but the email did not send', async () => {
    await saveWith(false)
    expect(await screen.findByRole('alert')).toHaveTextContent(/wasn't emailed/i)
    expect(mockRefresh).toHaveBeenCalled()
  })
})
