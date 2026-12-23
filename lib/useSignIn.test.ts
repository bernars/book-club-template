// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const { mockSignInWithOtp } = vi.hoisted(() => ({ mockSignInWithOtp: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { signInWithOtp: mockSignInWithOtp } } }))

import { useSignIn } from './useSignIn'

const mockFetch = vi.fn()

function response(status: number, body: object = {}) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { value: online, configurable: true })
}

async function submit() {
  const { result } = renderHook(() => useSignIn())
  await act(async () => { await result.current.submit('alex@example.com') })
  return result.current
}

beforeEach(() => {
  vi.clearAllMocks()
  global.fetch = mockFetch as unknown as typeof fetch
  setOnline(true)
  mockFetch.mockResolvedValue(response(200, { ok: true, redirectTo: 'http://localhost/auth/callback' }))
  mockSignInWithOtp.mockResolvedValue({ error: null })
})

afterEach(() => setOnline(true))

describe('useSignIn', () => {
  it('reaches sent with no message on success', async () => {
    const { state, errorMessage } = await submit()
    expect(state).toBe('sent')
    expect(errorMessage).toBeNull()
  })

  it("doesn't ask Supabase for a second email when the app sent one", async () => {
    mockFetch.mockResolvedValue(response(200, { ok: true, sent: true }))
    expect((await submit()).state).toBe('sent')
    expect(mockSignInWithOtp).not.toHaveBeenCalled()
  })

  it.each([['just_sent', 'error-just-sent'], ['too_many', 'error-rate-limited']])(
    "reports the app's own limit (%s) without asking Supabase",
    async (code, expected) => {
      mockFetch.mockResolvedValue(response(429, { code }))
      expect((await submit()).state).toBe(expected)
      expect(mockSignInWithOtp).not.toHaveBeenCalled()
    },
  )

  it('reports a non-member', async () => {
    mockFetch.mockResolvedValue(response(404))
    const { state, errorMessage } = await submit()
    expect(state).toBe('error-unrecognized')
    expect(errorMessage).toBe("That email isn't in our member list.")
  })

  // A database outage used to read as "not a member" (#222).
  it('reports that the member list could not be checked on a 503', async () => {
    mockFetch.mockResolvedValue(response(503))
    const { state, errorMessage } = await submit()
    expect(state).toBe('error-unavailable')
    expect(errorMessage).toBe(
      "The app can't check the member list right now, so no sign-in link was sent. This isn't a problem with your email. If it keeps happening, let your organizer know."
    )
    expect(mockSignInWithOtp).not.toHaveBeenCalled()
  })

  it('tells someone who just requested a link to check their inbox', async () => {
    mockSignInWithOtp.mockResolvedValue({
      error: { status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 42 seconds.' },
    })
    const { state, errorMessage } = await submit()
    expect(state).toBe('error-just-sent')
    expect(errorMessage).toBe(
      "A sign-in link was just sent to this email. Check your inbox. If it hasn't arrived, you can request another in a minute."
    )
  })

  it('reports the club-wide email limit', async () => {
    mockSignInWithOtp.mockResolvedValue({
      error: { status: 429, code: 'over_email_send_rate_limit', message: 'Email rate limit exceeded' },
    })
    const { state, errorMessage } = await submit()
    expect(state).toBe('error-rate-limited')
    expect(errorMessage).toBe(
      "Too many sign-in links have gone out recently, so this one wasn't sent. If you already got a link in the last hour, you can still use it. Otherwise, try again later."
    )
  })

  // Previously an unhandled rejection that left the form stuck on "Sending…".
  it('reports being offline when the request fails with no connection', async () => {
    setOnline(false)
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'))
    const { state, errorMessage } = await submit()
    expect(state).toBe('error-offline')
    expect(errorMessage).toBe(
      "Your sign-in link wasn't sent because you're not connected to the internet. Once you're back online, send it again."
    )
  })

  it('treats a failed request while online as unknown, not offline', async () => {
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'))
    const { state } = await submit()
    expect(state).toBe('error-other')
  })

  it.each([
    ['a server error from the membership check', () => mockFetch.mockResolvedValue(response(500))],
    ['an unexpected Supabase error', () => mockSignInWithOtp.mockResolvedValue({ error: { status: 500, message: 'boom' } })],
  ])('reports an unknown failure for %s', async (_label, arrange) => {
    arrange()
    const { state, errorMessage } = await submit()
    expect(state).toBe('error-other')
    expect(errorMessage).toBe(
      'Something stopped your sign-in link from being sent. Try once more. If it fails again, let your organizer know.'
    )
  })
})
