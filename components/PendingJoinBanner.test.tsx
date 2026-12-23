// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import PendingJoinBanner from './PendingJoinBanner'

const mockUseMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/MemberContext', () => ({ useMember: mockUseMember }))

afterEach(() => vi.restoreAllMocks())

function stubPending(count: number) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ ok: true, json: async () => Array.from({ length: count }, (_, i) => ({ id: `p-${i}` })) } as Response)),
  )
}

describe('PendingJoinBanner', () => {
  it('shows a count and a review link for an admin when requests are waiting', async () => {
    mockUseMember.mockReturnValue({ isAdmin: true })
    stubPending(3)
    render(<PendingJoinBanner />)

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('3 people are waiting to join'))
    // Opens Club → Members, where the requests are, not the default Meetings tab.
    expect(screen.getByRole('link', { name: /review requests/i })).toHaveAttribute('href', '/admin?tab=members')
  })

  it('renders nothing for a non-admin', () => {
    mockUseMember.mockReturnValue({ isAdmin: false })
    stubPending(3)
    const { container } = render(<PendingJoinBanner />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing for an admin with an empty queue', async () => {
    mockUseMember.mockReturnValue({ isAdmin: true })
    stubPending(0)
    const { container } = render(<PendingJoinBanner />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
})
