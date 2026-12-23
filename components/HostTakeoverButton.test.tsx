// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import HostTakeoverButton from './HostTakeoverButton'
import { useMember } from '@/lib/MemberContext'

vi.mock('@/lib/MemberContext', () => ({ useMember: vi.fn() }))

const mockRefresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }))

function mockMemberCtx(memberId = '') {
  vi.mocked(useMember).mockReturnValue({
    memberId, memberName: '', isLoadingAuth: false, isAdmin: false, identityUnavailable: false, setMember: vi.fn(), clearMember: vi.fn(),
  })
}

const props = { meetingId: 'meeting-1', hostId: 'host-1', hostName: 'Nora' }

beforeEach(() => {
  vi.clearAllMocks()
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) } as Response)
  mockMemberCtx('member-2')
})

describe('HostTakeoverButton — visibility', () => {
  it('offers takeover to another member', () => {
    render(<HostTakeoverButton {...props} />)
    expect(screen.getByRole('button', { name: /take over hosting from nora/i })).toBeInTheDocument()
  })

  it('renders nothing for the current host, who uses "Remove me"', () => {
    mockMemberCtx('host-1')
    const { container } = render(<HostTakeoverButton {...props} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing for a signed-out visitor', () => {
    mockMemberCtx('')
    const { container } = render(<HostTakeoverButton {...props} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('HostTakeoverButton — taking over', () => {
  async function openConfirm() {
    render(<HostTakeoverButton {...props} />)
    await userEvent.click(screen.getByRole('button', { name: /take over hosting/i }))
  }

  // Naming the person being replaced is the friction that stands in for consent
  it('names the current host in the confirmation', async () => {
    await openConfirm()
    expect(screen.getByText(/nora is hosting this meeting\. take over as host\?/i)).toBeInTheDocument()
  })

  it('does nothing if cancelled', async () => {
    await openConfirm()
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }))
    expect(global.fetch).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /take over hosting/i })).toBeInTheDocument()
  })

  it('claims hosting for the signed-in member only, never a supplied id', async () => {
    await openConfirm()
    await userEvent.click(screen.getByRole('button', { name: /^take over$/i }))
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/meetings/meeting-1/host',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ takeover: true }) })
    )
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('shows an error and stays put when the takeover fails', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) } as Response)
    await openConfirm()
    await userEvent.click(screen.getByRole('button', { name: /^take over$/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't change the host/i)
    expect(mockRefresh).not.toHaveBeenCalled()
  })
})
