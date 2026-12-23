import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({ verifyOtp: vi.fn(), getUser: vi.fn(), lookup: vi.fn(), link: vi.fn() }))

vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, { cookies }: { cookies: { setAll: (c: unknown[]) => void } }) => ({
    auth: {
      verifyOtp: async (args: unknown) => {
        const result = await mocks.verifyOtp(args)
        if (!result.error) cookies.setAll([{ name: 'session', value: 'signed-in', options: {} }])
        return result
      },
      getUser: mocks.getUser,
    },
  }),
}))
vi.mock('@/lib/supabase-server', () => ({
  createSupabaseAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mocks.lookup }) }),
      update: (values: unknown) => ({ eq: () => mocks.link(values) }),
    }),
  }),
}))

import { NextRequest } from 'next/server'
import * as route from './route'

const ORIGIN = 'https://club.example'
function request(fields: Record<string, string> = { token_hash: 'abc123' }, origin: string | null = ORIGIN) {
  return new NextRequest(`${ORIGIN}/api/auth/confirm`, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origin ? { origin } : {}) },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.verifyOtp.mockResolvedValue({ error: null })
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'auth-1', email: 'Ada@Example.com' } }, error: null })
  mocks.lookup.mockResolvedValue({ data: { id: 'member-1', auth_user_id: null }, error: null })
  mocks.link.mockResolvedValue({ error: null })
})

describe('POST /api/auth/confirm', () => {
  it('signs a first-time member in, links their account, and sends them home', async () => {
    const res = await route.POST(request())
    expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: 'abc123', type: 'email' })
    expect(mocks.link).toHaveBeenCalledWith({ auth_user_id: 'auth-1' })
    expect(res.status).toBe(303) // a 307 would POST the form to the home page
    expect(res.headers.get('location')).toBe(`${ORIGIN}/`)
    expect(res.headers.get('set-cookie')).toContain('session=signed-in')
  })

  it.each([
    ['1', 'an expired or used link', { name: 'AuthApiError', status: 403 }],
    ['unavailable', 'an outage', { name: 'AuthRetryableFetchError', status: 0 }],
  ])('sends them back with auth_error=%s for %s', async (kind, _label, error) => {
    mocks.verifyOtp.mockResolvedValue({ error: { ...error, __isAuthError: true } })
    const res = await route.POST(request())
    expect(res.headers.get('location')).toBe(`${ORIGIN}/?auth_error=${kind}`)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('refuses a form with no token, or one posted from another site', async () => {
    for (const bad of [request({}), request({ token_hash: 'abc123' }, 'https://evil.example')]) {
      expect((await route.POST(bad)).headers.get('location')).toBe(`${ORIGIN}/?auth_error=1`)
    }
    expect(mocks.verifyOtp).not.toHaveBeenCalled()
  })

  // Email scanners open links. Answering GET would let them use up the token.
  it('only answers POST', () => {
    expect(Object.keys(route)).toEqual(['POST'])
  })
})
