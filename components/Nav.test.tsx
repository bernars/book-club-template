// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SIGN_IN_UNFINISHED } from '@/lib/shared-messages'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const mockUseMember = vi.hoisted(() => vi.fn())
vi.mock('@/lib/MemberContext', () => ({ useMember: mockUseMember }))
vi.mock('next/navigation', () => ({ usePathname: () => '/' }))
const mockUseSignIn = vi.hoisted(() =>
  vi.fn(() => ({ state: 'idle', submit: vi.fn(), reset: vi.fn(), errorMessage: null as string | null }))
)
vi.mock('@/lib/useSignIn', () => ({ useSignIn: mockUseSignIn }))
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}))

import Nav from './Nav'

function signedIn({ isAdmin }: { isAdmin: boolean }) {
  mockUseMember.mockReturnValue({
    memberId: 'm-1', memberName: 'Nora', isAdmin, isLoadingAuth: false,
    setMember: vi.fn(), clearMember: vi.fn(),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  // clearAllMocks keeps a value an earlier test set, so reset to idle here.
  mockUseSignIn.mockReturnValue({ state: 'idle', submit: vi.fn(), reset: vi.fn(), errorMessage: null })
})

describe('Nav — admin link', () => {
  it('shows the Admin link to an admin member', () => {
    signedIn({ isAdmin: true })
    render(<Nav />)
    const link = screen.getByRole('link', { name: 'Admin' })
    expect(link).toHaveAttribute('href', '/admin')
  })

  it('hides the Admin link from a non-admin member', () => {
    signedIn({ isAdmin: false })
    render(<Nav />)
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
    // the ordinary links are still there
    expect(screen.getByRole('link', { name: 'Meetings' })).toBeInTheDocument()
  })

  it('hides the Admin link when signed out', () => {
    mockUseMember.mockReturnValue({
      memberId: '', memberName: '', isAdmin: false, isLoadingAuth: false,
      setMember: vi.fn(), clearMember: vi.fn(),
    })
    render(<Nav />)
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
  })

  // The copy lives in useSignIn; Nav must show whichever message it returns (#222).
  it('shows the sign-in error message from useSignIn', async () => {
    mockUseMember.mockReturnValue({
      memberId: '', memberName: '', isAdmin: false, isLoadingAuth: false,
      setMember: vi.fn(), clearMember: vi.fn(),
    })
    mockUseSignIn.mockReturnValue({
      state: 'error-unavailable', submit: vi.fn(), reset: vi.fn(), errorMessage: 'The member list could not be checked.',
    })
    render(<Nav />)
    await userEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[0])
    expect(screen.getByRole('alert')).toHaveTextContent('The member list could not be checked.')
  })

  // The sign-in link's callback reports an outage with ?auth_error=unavailable (#245).
  it('opens sign-in with the outage message after ?auth_error=unavailable', async () => {
    window.history.pushState({}, '', '/?auth_error=unavailable')
    mockUseMember.mockReturnValue({
      memberId: '', memberName: '', isAdmin: false, isLoadingAuth: false,
      setMember: vi.fn(), clearMember: vi.fn(),
    })
    render(<Nav />)
    expect(await screen.findByText(SIGN_IN_UNFINISHED)).toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })
})


describe('Nav — signed in, identity unavailable', () => {
  it('hides the Sign in button, since signing in again cannot help (#229)', () => {
    mockUseMember.mockReturnValue({
      memberId: '', memberName: '', isAdmin: false, isLoadingAuth: false, identityUnavailable: true,
      setMember: vi.fn(), clearMember: vi.fn(),
    })
    render(<Nav />)
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
  })
})
