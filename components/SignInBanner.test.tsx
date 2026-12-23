// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SIGN_IN_UNFINISHED } from '@/lib/shared-messages'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SignInBanner from './SignInBanner'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/MemberContext', () => ({
  useMember: vi.fn(() => ({
    memberId: '',
    memberName: '',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })),
}))

// useSearchParams returns null by default (no ?auth_error param)
vi.mock('next/navigation', () => ({
  useSearchParams: vi.fn(() => ({
    get: vi.fn(() => null),
  })),
}))

const { mockSignInWithOtp } = vi.hoisted(() => ({
  mockSignInWithOtp: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithOtp: mockSignInWithOtp,
    },
  },
}))

import { useMember } from '@/lib/MemberContext'
import { useSearchParams } from 'next/navigation'

const mockFetch = vi.fn()

// Helper: build a fetch response mock that supports .json()
function mockResponse(status: number, body?: object) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body ?? {},
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  global.fetch = mockFetch
  mockSignInWithOtp.mockResolvedValue({ error: null })
  vi.mocked(useMember).mockReturnValue({
    memberId: '',
    memberName: '',
    isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
    setMember: vi.fn(),
    clearMember: vi.fn(),
  })
  vi.mocked(useSearchParams).mockReturnValue({ get: vi.fn(() => null) } as unknown as ReturnType<typeof useSearchParams>)
})

// ── Visibility ─────────────────────────────────────────────────────────────────
// These tests cover what the component renders given auth state — not session
// resolution logic, which is covered in MemberContext.test.tsx.

describe('SignInBanner — visibility', () => {
  it('shows the email input when no member is signed in', () => {
    render(<SignInBanner />)
    expect(screen.getByRole('textbox', { name: /Sign in to participate/i })).toBeInTheDocument()
  })

  it('is hidden when isLoadingAuth is true', () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: '',
      memberName: '',
      isLoadingAuth: true, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<SignInBanner />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('is hidden when a member is signed in', () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: 'member-1',
      memberName: 'Alice',
      isLoadingAuth: false, isAdmin: false, identityUnavailable: false,
      setMember: vi.fn(),
      clearMember: vi.fn(),
    })
    render(<SignInBanner />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})

// ── Submit states ─────────────────────────────────────────────────────────────

describe('SignInBanner — submit states', () => {
  it('shows "Sending…" while the request is in flight', async () => {
    mockFetch.mockReturnValue(new Promise(() => {})) // never resolves
    render(<SignInBanner />)
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send sign-in link/i }))
    expect(screen.getByRole('button', { name: /Sending/i })).toBeDisabled()
  })

  it('shows the success message after a successful send', async () => {
    mockFetch.mockResolvedValue(mockResponse(200, { ok: true, redirectTo: 'http://localhost:3000/auth/callback' }))
    render(<SignInBanner />)
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send sign-in link/i }))
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/We sent a sign-in link/i)
    })
  })

  it('shows unrecognized-email error on 404', async () => {
    mockFetch.mockResolvedValue(mockResponse(404))
    render(<SignInBanner />)
    await userEvent.type(screen.getByRole('textbox'), 'stranger@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send sign-in link/i }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/isn.*t in our member list/i)
    })
  })

  // A database outage used to say the email wasn't in the member list (#222).
  it('says the member list could not be checked on a 503', async () => {
    mockFetch.mockResolvedValue(mockResponse(503))
    render(<SignInBanner />)
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send sign-in link/i }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent("The app can't check the member list right now")
    })
  })

  it('shows the unknown-failure message on a server error', async () => {
    mockFetch.mockResolvedValue(mockResponse(500))
    render(<SignInBanner />)
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send sign-in link/i }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Something stopped your sign-in link from being sent')
    })
  })

  it('shows the unknown-failure message when signInWithOtp fails unexpectedly', async () => {
    mockFetch.mockResolvedValue(mockResponse(200, { ok: true, redirectTo: 'http://localhost:3000/auth/callback' }))
    mockSignInWithOtp.mockResolvedValue({ error: { message: 'OTP failed' } })
    render(<SignInBanner />)
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send sign-in link/i }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Something stopped your sign-in link from being sent')
    })
  })
})

// ── Auth error param ──────────────────────────────────────────────────────────

describe('SignInBanner — ?auth_error=1', () => {
  it('shows the expired link message when ?auth_error=1 is in the URL', async () => {
    vi.mocked(useSearchParams).mockReturnValue({
      get: vi.fn((key: string) => (key === 'auth_error' ? '1' : null)),
    } as unknown as ReturnType<typeof useSearchParams>)
    render(<SignInBanner />)
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/sign-in link expired/i)
    })
  })
})

// An outage gets its own message, not the expired-link one (#245).
describe('SignInBanner — ?auth_error=unavailable', () => {
  it('says sign-in couldn\'t finish because of an outage', async () => {
    vi.mocked(useSearchParams).mockReturnValue({
      get: vi.fn((key: string) => (key === 'auth_error' ? 'unavailable' : null)),
    } as unknown as ReturnType<typeof useSearchParams>)
    render(<SignInBanner />)
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(SIGN_IN_UNFINISHED)
    })
    expect(screen.getByRole('alert')).not.toHaveTextContent(/expired/i)
  })
})


// Signing in again can't help when the member list is unreachable, so the
// banner explains instead of asking for an email (#229).
describe('SignInBanner — signed in, identity unavailable', () => {
  it('shows the outage notice and no sign-in form', () => {
    vi.mocked(useMember).mockReturnValue({
      memberId: '', memberName: '', isLoadingAuth: false, isAdmin: false, identityUnavailable: true,
      setMember: vi.fn(), clearMember: vi.fn(),
    })
    render(<SignInBanner />)
    expect(
      screen.getByText(
        "You're signed in, but the app can't reach the club's records right now, so it can't show your RSVPs, votes, or shelf for the moment. If it keeps happening, let your organizer know.",
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /sign in|send/i })).not.toBeInTheDocument()
  })
})
