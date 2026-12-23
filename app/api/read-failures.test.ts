import { describe, it, expect, vi, beforeEach } from 'vitest'

// When a read fails, Supabase returns { data: null, error }. These handlers
// used to treat that as "not found" (404), "not yours" (403), or an empty
// answer, so an outage told people a meeting, entry, question or ballot didn't
// exist (#245). With the caller let through the gate and every read failing,
// each must answer 503 with its audience's message, and write nothing.

const { mockGetRequestMember, mockIsAdminGranted, writes } = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
  process.env.RESEND_API_KEY = 're_test'
  return { mockGetRequestMember: vi.fn(), mockIsAdminGranted: vi.fn(), writes: [] as string[] }
})

vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: mockIsAdminGranted, isAdminMember: mockIsAdminGranted }))
vi.mock('resend', () => ({ Resend: class { emails = { send: async () => ({ error: null }) } } }))

// Every read fails; any write is recorded (and would succeed).
vi.mock('@/lib/supabase-admin', () => {
  const FAILED = { data: null, count: null, error: { message: 'database unreachable' } }
  function from(table: string) {
    let op = 'select'
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq', 'in', 'is', 'not', 'gte', 'lte', 'lt', 'ilike', 'order', 'limit']) chain[m] = () => chain
    for (const w of ['insert', 'update', 'delete', 'upsert']) {
      chain[w] = () => { op = w; writes.push(`${table}.${w}`); return chain }
    }
    const result = () => Promise.resolve(op === 'select' ? FAILED : { data: null, error: null })
    chain.single = result
    chain.maybeSingle = result
    chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => result().then(resolve, reject)
    return chain
  }
  return { supabaseAdmin: { from } }
})

import { DATABASE_UNAVAILABLE } from '@/lib/shared-messages'

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>

const routes: Record<string, () => Promise<Record<string, unknown>>> = {
  'books/[id]/suggest': () => import('./books/[id]/suggest/route'),
  'meetings/[id]': () => import('./meetings/[id]/route'),
  'meetings/[id]/cancel': () => import('./meetings/[id]/cancel/route'),
  'meetings/[id]/reinstate': () => import('./meetings/[id]/reinstate/route'),
  'meetings/[id]/host': () => import('./meetings/[id]/host/route'),
  'meetings/[id]/host-notes': () => import('./meetings/[id]/host-notes/route'),
  'meetings/[id]/questions': () => import('./meetings/[id]/questions/route'),
  'questions/[id]': () => import('./questions/[id]/route'),
  'questions/[id]/upvote': () => import('./questions/[id]/upvote/route'),
  'shelf/entries/[id]': () => import('./shelf/entries/[id]/route'),
  'shelf/entries/[id]/tags': () => import('./shelf/entries/[id]/tags/route'),
  'shelf/entries/[id]/tags/[tagId]': () => import('./shelf/entries/[id]/tags/[tagId]/route'),
  'shelf/tags/[id]': () => import('./shelf/tags/[id]/route'),
  'vote-rounds/[id]/vote': () => import('./vote-rounds/[id]/vote/route'),
  'members/[id]': () => import('./members/[id]/route'),
  'admin/join-code': () => import('./admin/join-code/route'),
}

// [route, method, audience, body]
const cases: Array<[string, string, 'member' | 'admin', object | null]> = [
  ['books/[id]/suggest', 'POST', 'member', {}],
  ['meetings/[id]/host', 'POST', 'member', {}],
  ['meetings/[id]/host-notes', 'PATCH', 'member', { notes: 'Snacks' }],
  ['meetings/[id]/questions', 'POST', 'member', { questionText: 'Why?' }],
  ['questions/[id]', 'PATCH', 'member', { questionText: 'Why?' }],
  ['questions/[id]/upvote', 'POST', 'member', null],
  ['shelf/entries/[id]', 'PATCH', 'member', { state: 'reading' }],
  ['shelf/entries/[id]', 'DELETE', 'member', null],
  ['shelf/entries/[id]/tags', 'POST', 'member', { tagId: 'tag-1' }],
  ['shelf/entries/[id]/tags/[tagId]', 'DELETE', 'member', null],
  ['shelf/tags/[id]', 'PATCH', 'member', { name: 'Faves' }],
  ['shelf/tags/[id]', 'DELETE', 'member', null],
  ['vote-rounds/[id]/vote', 'POST', 'member', { rank1: 'book-1' }],
  ['meetings/[id]', 'DELETE', 'admin', null],
  ['meetings/[id]/cancel', 'POST', 'admin', {}],
  ['meetings/[id]/reinstate', 'POST', 'admin', {}],
  ['members/[id]', 'PATCH', 'admin', { name: 'Ada' }],
  ['members/[id]', 'DELETE', 'admin', null],
  ['admin/join-code', 'GET', 'admin', null],
]

async function call(route: string, method: string, body: object | null) {
  const handler = (await routes[route]())[method] as Handler
  if (!handler) throw new Error(`${route} has no ${method} handler`)
  const request = new Request(`http://localhost/api/${route}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return handler(request, { params: Promise.resolve({ id: 'row-1', tagId: 'tag-1' }) })
}

beforeEach(() => {
  writes.length = 0
  mockGetRequestMember.mockResolvedValue({ id: 'member-1', name: 'Ada', is_active: true, is_admin: false })
})

describe('a failed read is reported as an outage, not "not found"', () => {
  it.each(cases)('%s %s answers 503 for the %s and writes nothing', async (route, method, audience, body) => {
    mockIsAdminGranted.mockResolvedValue(audience === 'admin')
    const res = await call(route, method, body)
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: DATABASE_UNAVAILABLE[audience], code: 'database_unavailable' })
    expect(writes).toEqual([])
  })
})
