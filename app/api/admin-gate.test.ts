import { describe, it, expect, vi, beforeEach } from 'vitest'

// Every admin-gated route must tell "not an admin" (401) apart from "couldn't
// reach the database to find out" (503). Before #222 an outage answered 401,
// which the UI reports as an expired sign-in. Route-specific behaviour lives in
// each route's own tests; this file checks only the gate, for every handler.

const { mockIsAdminGranted, mockGetRequestMember } = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
  process.env.RESEND_API_KEY = 're_test'
  return { mockIsAdminGranted: vi.fn(), mockGetRequestMember: vi.fn() }
})

vi.mock('@/lib/admin-auth', () => ({
  isAdminGranted: mockIsAdminGranted,
  isAdminMember: mockIsAdminGranted,
}))
vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))

// Any query the host-or-admin routes run before their auth check finds a
// meeting, so the response reflects the auth outcome alone.
vi.mock('@/lib/supabase-admin', () => {
  const result = { data: { id: 'm1', host_id: 'host-1', date: '2030-01-01' }, error: null }
  const chain: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'neq', 'in', 'is', 'not', 'gte', 'lte', 'order', 'limit', 'update', 'insert', 'upsert', 'delete']) {
    chain[method] = () => chain
  }
  chain.maybeSingle = async () => result
  chain.single = async () => result
  chain.then = (resolve: (v: unknown) => unknown) => resolve(result)
  return { supabaseAdmin: { from: () => chain } }
})

import { MemberLookupError } from '@/lib/member-lookup-error'
import { DATABASE_UNAVAILABLE } from '@/lib/shared-messages'

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>

const modules: Record<string, () => Promise<Record<string, unknown>>> = {
  'admin/join-code': () => import('./admin/join-code/route'),
  'admin/settings': () => import('./admin/settings/route'),
  'admin/setup-checks': () => import('./admin/setup-checks/route'),
  'admin/setup/complete': () => import('./admin/setup/complete/route'),
  'admin/setup/email': () => import('./admin/setup/email/route'),
  'admin/setup/email/test': () => import('./admin/setup/email/test/route'),
  'books': () => import('./books/route'),
  'import-past-books': () => import('./import-past-books/route'),
  'meetings': () => import('./meetings/route'),
  'meetings/[id]': () => import('./meetings/[id]/route'),
  'meetings/[id]/cancel': () => import('./meetings/[id]/cancel/route'),
  'meetings/[id]/host': () => import('./meetings/[id]/host/route'),
  'meetings/[id]/reinstate': () => import('./meetings/[id]/reinstate/route'),
  'meetings/[id]/schedule-poll': () => import('./meetings/[id]/schedule-poll/route'),
  'members': () => import('./members/route'),
  'members/[id]': () => import('./members/[id]/route'),
  'questions/[id]': () => import('./questions/[id]/route'),
  'test-email': () => import('./test-email/route'),
  'vote-rounds': () => import('./vote-rounds/route'),
  'vote-rounds/[id]': () => import('./vote-rounds/[id]/route'),
  'vote-rounds/[id]/advance': () => import('./vote-rounds/[id]/advance/route'),
  'vote-rounds/[id]/cancel': () => import('./vote-rounds/[id]/cancel/route'),
  'vote-rounds/[id]/close': () => import('./vote-rounds/[id]/close/route'),
  'vote-rounds/[id]/emails': () => import('./vote-rounds/[id]/emails/route'),
  'admin/check': () => import('./admin/check/route'),
}

/** Admin-only handlers: a non-admin gets 401. */
const adminOnly: Array<[string, string]> = [
  ['admin/join-code', 'GET'],
  ['admin/settings', 'GET'],
  ['admin/settings', 'PUT'],
  ['admin/setup-checks', 'POST'],
  ['admin/setup/complete', 'POST'],
  ['admin/setup/email', 'GET'],
  ['admin/setup/email', 'PUT'],
  ['admin/setup/email/test', 'POST'],
  ['books', 'GET'],
  ['import-past-books', 'POST'],
  ['meetings', 'GET'],
  ['meetings', 'POST'],
  ['meetings/[id]', 'DELETE'],
  ['meetings/[id]/cancel', 'POST'],
  ['meetings/[id]/reinstate', 'POST'],
  ['meetings/[id]/schedule-poll', 'GET'],
  ['meetings/[id]/schedule-poll', 'POST'],
  ['members', 'GET'],
  ['members', 'POST'],
  ['members/[id]', 'PATCH'],
  ['members/[id]', 'DELETE'],
  ['questions/[id]', 'DELETE'],
  ['test-email', 'POST'],
  ['vote-rounds', 'GET'],
  ['vote-rounds', 'POST'],
  ['vote-rounds/[id]', 'PATCH'],
  ['vote-rounds/[id]/advance', 'POST'],
  ['vote-rounds/[id]/cancel', 'POST'],
  ['vote-rounds/[id]/close', 'POST'],
  ['vote-rounds/[id]/emails', 'POST'],
]

/** Handlers that also let the meeting's host in, and the admin-status check. */
const hostOrAdmin: Array<[string, string]> = [
  ['meetings/[id]', 'PATCH'],
  ['meetings/[id]/host', 'POST'],
  ['meetings/[id]/host', 'DELETE'],
  ['meetings/[id]/schedule-poll', 'PATCH'],
  ['admin/check', 'GET'],
]

async function call(route: string, method: string) {
  const mod = await modules[route]()
  const handler = mod[method] as Handler | undefined
  if (!handler) throw new Error(`${route} has no ${method} handler`)
  const request = new Request(`http://localhost/api/${route}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify({ memberId: 'host-1', date: '2030-02-01' }),
  })
  return handler(request, { params: Promise.resolve({ id: 'm1' }) })
}

beforeEach(() => {
  mockIsAdminGranted.mockReset()
  mockGetRequestMember.mockReset()
})

describe('admin-only routes', () => {
  it.each(adminOnly)('%s %s answers 401 to a non-admin', async (route, method) => {
    mockIsAdminGranted.mockResolvedValue(false)
    mockGetRequestMember.mockResolvedValue(null)
    expect((await call(route, method)).status).toBe(401)
  })

  it.each(adminOnly)('%s %s answers 503 when the member lookup fails', async (route, method) => {
    mockIsAdminGranted.mockRejectedValue(new MemberLookupError('down'))
    mockGetRequestMember.mockRejectedValue(new MemberLookupError('down'))
    const res = await call(route, method)
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: DATABASE_UNAVAILABLE.admin, code: 'database_unavailable' })
  })
})

describe('host-or-admin routes', () => {
  it.each(hostOrAdmin)('%s %s answers 503 when the member lookup fails', async (route, method) => {
    mockIsAdminGranted.mockRejectedValue(new MemberLookupError('down'))
    mockGetRequestMember.mockRejectedValue(new MemberLookupError('down'))
    const res = await call(route, method)
    expect(res.status).toBe(503)
  })
})
