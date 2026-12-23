import { describe, it, expect, vi, beforeEach } from 'vitest'

// The sign-in link lands here. A bad link (expired, already used) and an
// outage (Supabase's sign-in service or the database unreachable) used to look
// the same: an outage either sent the person back with the expired-link message,
// or, when linking their account failed, signed them in as nobody with no
// message at all (#245).

const mocks = vi.hoisted(() => ({
  exchange: vi.fn(),
  getUser: vi.fn(),
  lookup: vi.fn(),
  link: vi.fn(),
}))

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { exchangeCodeForSession: mocks.exchange, getUser: mocks.getUser } }),
}))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mocks.lookup, single: mocks.lookup }) }),
      update: (values: unknown) => ({ eq: () => mocks.link(values) }),
    }),
  }),
}))

import { NextRequest } from 'next/server'
import { GET } from './route'

const ORIGIN = 'https://club.example'
const request = (query = '?code=abc') => new NextRequest(`${ORIGIN}/auth/callback${query}`)
const authError = (name: string, status?: number) => ({ name, status, message: name, __isAuthError: true })
const destination = (res: Response) => res.headers.get('location')

beforeEach(() => {
  vi.clearAllMocks()
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
  mocks.exchange.mockResolvedValue({ error: null })
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'auth-1', email: 'Ada@Example.com' } }, error: null })
  mocks.lookup.mockResolvedValue({ data: { id: 'member-1', auth_user_id: null }, error: null })
  mocks.link.mockResolvedValue({ error: null })
})

describe('GET /auth/callback', () => {
  it('links a first-time member and sends them home signed in', async () => {
    const res = await GET(request())
    expect(destination(res)).toBe(`${ORIGIN}/`)
    expect(mocks.link).toHaveBeenCalledWith({ auth_user_id: 'auth-1' })
  })

  it('sends a bad link back with the expired-link error', async () => {
    mocks.exchange.mockResolvedValue({ error: authError('AuthApiError', 403) })
    expect(destination(await GET(request()))).toBe(`${ORIGIN}/?auth_error=1`)
  })

  it('sends a missing code back with the expired-link error', async () => {
    expect(destination(await GET(request('')))).toBe(`${ORIGIN}/?auth_error=1`)
  })

  it.each([
    ['the sign-in service is unreachable', () => mocks.exchange.mockResolvedValue({ error: authError('AuthRetryableFetchError', 0) })],
    ['the project is paused (540)', () => mocks.exchange.mockResolvedValue({ error: authError('AuthApiError', 540) })],
    ['reading the user fails', () => mocks.getUser.mockResolvedValue({ data: { user: null }, error: authError('AuthUnknownError') })],
    ['looking up the member fails', () => mocks.lookup.mockResolvedValue({ data: null, error: { message: 'database unreachable' } })],
    ['linking the account fails', () => mocks.link.mockResolvedValue({ error: { message: 'database unreachable' } })],
  ])('sends them back with the outage error when %s', async (_label, arrange) => {
    arrange()
    expect(destination(await GET(request()))).toBe(`${ORIGIN}/?auth_error=unavailable`)
  })
})
