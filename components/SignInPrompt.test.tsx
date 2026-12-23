// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SignInPrompt from './SignInPrompt'

// ── Mocks ─────────────────────────────────────────────────────────────────────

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

const mockFetch = vi.fn()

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
})

// ── Collapsed state ───────────────────────────────────────────────────────────

describe('SignInPrompt — collapsed', () => {
  it('renders a "Sign in to …" button with the given action', () => {
    render(<SignInPrompt action="vote" />)
    expect(screen.getByRole('button', { name: /Sign in to vote/i })).toBeInTheDocument()
  })

  it('expands into a form when the button is clicked', async () => {
    render(<SignInPrompt action="vote" />)
    await userEvent.click(screen.getByRole('button', { name: /Sign in to vote/i }))
    expect(screen.getByRole('textbox', { name: /email/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Send link/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Cancel/i })).toBeInTheDocument()
  })
})

// ── Expanded form ─────────────────────────────────────────────────────────────

describe('SignInPrompt — expanded form', () => {
  async function renderExpanded() {
    render(<SignInPrompt action="suggest a book" />)
    await userEvent.click(screen.getByRole('button', { name: /Sign in to suggest a book/i }))
  }

  it('collapses back to the trigger button when Cancel is clicked', async () => {
    await renderExpanded()
    await userEvent.click(screen.getByRole('button', { name: /Cancel/i }))
    expect(screen.getByRole('button', { name: /Sign in to suggest a book/i })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('shows "Sending…" while the request is in flight', async () => {
    mockFetch.mockReturnValue(new Promise(() => {})) // never resolves
    await renderExpanded()
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send link/i }))
    expect(screen.getByRole('button', { name: /Sending/i })).toBeDisabled()
  })

  it('shows the success message after a successful send', async () => {
    mockFetch.mockResolvedValue(mockResponse(200, { ok: true, redirectTo: 'http://localhost:3000/auth/callback' }))
    await renderExpanded()
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send link/i }))
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Check your inbox/i)
    })
  })

  it('shows unrecognized-email error on 404', async () => {
    mockFetch.mockResolvedValue(mockResponse(404))
    await renderExpanded()
    await userEvent.type(screen.getByRole('textbox'), 'stranger@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send link/i }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/isn.*t in our member list/i)
    })
  })

  // A database outage used to say the email wasn't in the member list (#222).
  it('says the member list could not be checked on a 503', async () => {
    mockFetch.mockResolvedValue(mockResponse(503))
    await renderExpanded()
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send link/i }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent("The app can't check the member list right now")
    })
  })

  it('shows the unknown-failure message on a server error', async () => {
    mockFetch.mockResolvedValue(mockResponse(500))
    await renderExpanded()
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send link/i }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Something stopped your sign-in link from being sent')
    })
  })

  it('shows the unknown-failure message when signInWithOtp fails unexpectedly', async () => {
    mockFetch.mockResolvedValue(mockResponse(200, { ok: true, redirectTo: 'http://localhost:3000/auth/callback' }))
    mockSignInWithOtp.mockResolvedValue({ error: { message: 'OTP failed' } })
    await renderExpanded()
    await userEvent.type(screen.getByRole('textbox'), 'alice@example.com')
    await userEvent.click(screen.getByRole('button', { name: /Send link/i }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Something stopped your sign-in link from being sent')
    })
  })
})
