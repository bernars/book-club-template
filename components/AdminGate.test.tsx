// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

const mockUseMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/MemberContext', () => ({ useMember: mockUseMember }))
vi.mock('./AdminDashboard', () => ({ default: () => <div>ADMIN DASHBOARD</div> }))

import AdminGate from './AdminGate'

function member({ memberId = 'm-1', isLoadingAuth = false } = {}) {
  mockUseMember.mockReturnValue({
    memberId, memberName: 'Nora', isAdmin: false, isLoadingAuth,
    setMember: vi.fn(), clearMember: vi.fn(),
  })
}

function checkReturns(isAdmin: boolean) {
  global.fetch = vi.fn(async () => ({ json: async () => ({ isAdmin }) }) as Response) as typeof fetch
}

beforeEach(() => vi.clearAllMocks())

describe('AdminGate', () => {
  it('shows the dashboard to an admin member', async () => {
    member()
    checkReturns(true)
    render(<AdminGate />)
    expect(await screen.findByText('ADMIN DASHBOARD')).toBeInTheDocument()
  })

  it('tells a signed-in non-admin they lack access', async () => {
    member({ memberId: 'm-2' })
    checkReturns(false)
    render(<AdminGate />)
    expect(await screen.findByText(/don't have admin access/i)).toBeInTheDocument()
    expect(screen.queryByText('ADMIN DASHBOARD')).not.toBeInTheDocument()
  })

  it('prompts a signed-out visitor to sign in', async () => {
    member({ memberId: '' })
    checkReturns(false)
    render(<AdminGate />)
    expect(await screen.findByText(/sign in with your member email/i)).toBeInTheDocument()
  })

  it('renders nothing while auth is still loading', async () => {
    member({ isLoadingAuth: true })
    checkReturns(true)
    const { container } = render(<AdminGate />)
    // Even after the check resolves, a loading session keeps the gate blank.
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('offers no admin password path', async () => {
    member({ memberId: 'm-2' })
    checkReturns(false)
    render(<AdminGate />)
    await screen.findByText(/don't have admin access/i)
    expect(screen.queryByText(/password/i)).not.toBeInTheDocument()
  })
})

// /api/admin/check answers 503 during an outage. That used to read as "not an
// admin", so the organizer was told they lacked access (#229).
describe('AdminGate — database outage', () => {
  it('says the admin panel can\'t open, not that access is missing', async () => {
    member({ memberId: '' })
    global.fetch = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ isAdmin: false }) }) as Response) as typeof fetch
    render(<AdminGate />)
    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent(
      "The admin panel can't open because the app can't reach its database. If your Supabase project is paused, resume it from your Supabase dashboard (opens in a new tab), then reload this page.",
    )
    expect(screen.queryByText(/don't have admin access/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Sign in with your member email/i)).not.toBeInTheDocument()
  })
})
