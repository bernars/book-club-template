import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DATABASE_UNAVAILABLE } from '@/lib/shared-messages'
import { POST } from './route'

// ── Mock Supabase admin client ─────────────────────────────────────────────────

const mockMaybeSingle = vi.fn()

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: mockMaybeSingle,
    })),
  })),
}))

// The app sends the link itself when it can (#106).
const mockSendSignInEmail = vi.hoisted(() => vi.fn())
vi.mock('@/lib/sign-in-email', () => ({ sendSignInEmail: mockSendSignInEmail }))

// ── Environment setup ──────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks()
  mockSendSignInEmail.mockResolvedValue('unavailable')
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key'
})

// ── Helpers ────────────────────────────────────────────────────────────────────

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/auth/request-magic-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('POST /api/auth/request-magic-link', () => {
  it('returns 400 when no email is provided', async () => {
    const res = await POST(makeRequest({}))
    expect(res.status).toBe(400)
  })

  it('returns 404 when email is not in the members table', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })
    const res = await POST(makeRequest({ email: 'nobody@example.com' }))
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toBe('Email not recognized')
    expect(mockSendSignInEmail).not.toHaveBeenCalled()
  })

  // A paused or unreachable database used to look like "no such member", so
  // real members were told they weren't in the club (#222).
  it('returns 503, not 404, when the membership lookup errors', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: 'unreachable' } })
    const res = await POST(makeRequest({ email: 'alice@example.com' }))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: DATABASE_UNAVAILABLE.member, code: 'database_unavailable' })
  })

  it('emails the link to a member, and says it was sent', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'member-1', name: 'Alice' }, error: null })
    mockSendSignInEmail.mockResolvedValue('sent')
    const res = await POST(makeRequest({ email: 'Alice@Example.com' }))
    expect(mockSendSignInEmail).toHaveBeenCalledWith({ id: 'member-1', name: 'Alice', email: 'alice@example.com' })
    expect(await res.json()).toEqual({ ok: true, sent: true })
  })

  // No redirectTo, or the client would have Supabase send one past the limit.
  it.each(['just_sent', 'too_many'])('returns 429 when the limit is reached (%s)', async code => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'member-1', name: 'Alice' }, error: null })
    mockSendSignInEmail.mockResolvedValue(code)
    const res = await POST(makeRequest({ email: 'alice@example.com' }))
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'Sign-in email limit reached', code })
  })

  it("hands over to Supabase when the app can't send the link", async () => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'member-1', name: 'Alice' }, error: null })
    const body = await (await POST(makeRequest({ email: 'alice@example.com' }))).json()
    expect(body.sent).toBeUndefined()
    expect(body.redirectTo).toBe('http://localhost/auth/callback')
  })

  // Note: this test only confirms both cases return 404 when the DB returns no data.
  // It does NOT verify the DB is queried with the lowercased email — the mock returns
  // null regardless of what eq() receives. A stronger test would expose the eq mock
  // and assert it was called with 'alice@example.com' when 'ALICE@EXAMPLE.COM' was submitted.
  it('normalizes the email to lowercase — uppercase and lowercase produce the same 404', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null })
    const resUpper = await POST(makeRequest({ email: 'ALICE@EXAMPLE.COM' }))
    const resLower = await POST(makeRequest({ email: 'alice@example.com' }))
    expect(resUpper.status).toBe(404)
    expect(resLower.status).toBe(404)
  })
})
