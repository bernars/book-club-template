import { describe, it, expect, vi, beforeEach } from 'vitest'

// Every member route must take the caller's identity from their session, never
// from a memberId in the request body (#227): no session is a 401, and an
// outage is a 503 (#222). Route-specific behaviour lives in each route's own
// tests; this file checks only the gate, for every handler.

const { mockGetRequestMember } = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'club@example.com'
  return { mockGetRequestMember: vi.fn() }
})

vi.mock('@/lib/member-auth', () => ({ getRequestMember: mockGetRequestMember }))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: vi.fn(async () => false), isAdminMember: vi.fn(async () => false) }))
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: async () => ({ error: null }) }
  },
}))

const SESSION_ID = 'session-member'

// Every query finds a row the session member owns, so a response other than
// the gate's reflects the handler, not missing data.
vi.mock('@/lib/supabase-admin', () => {
  const row = {
    id: 'row-1',
    member_id: 'session-member',
    host_id: 'session-member',
    asked_by: 'someone-else',
    book_id: 'book-1',
    date: '2099-01-01',
    status: 'yes',
    archived: false,
    suggested_by: null,
    finished_date: null,
    meeting: { date: '2099-01-01' },
  }
  const result = { data: row, error: null, count: 0 }
  const chain: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'neq', 'in', 'is', 'not', 'gte', 'lte', 'ilike', 'order', 'limit', 'update', 'insert', 'upsert', 'delete']) {
    chain[method] = () => chain
  }
  chain.maybeSingle = async () => result
  chain.single = async () => result
  chain.then = (resolve: (v: unknown) => unknown) => resolve(result)
  return { supabaseAdmin: { from: () => chain } }
})

import { MemberLookupError } from '@/lib/member-lookup-error'
import { DATABASE_UNAVAILABLE } from '@/lib/shared-messages'

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>

const modules: Record<string, () => Promise<Record<string, unknown>>> = {
  'books': () => import('./books/route'),
  'books/[id]': () => import('./books/[id]/route'),
  'books/[id]/suggest': () => import('./books/[id]/suggest/route'),
  'meetings/[id]/host-notes': () => import('./meetings/[id]/host-notes/route'),
  'meetings/[id]/questions': () => import('./meetings/[id]/questions/route'),
  'notify-host-rsvp': () => import('./notify-host-rsvp/route'),
  'questions/[id]': () => import('./questions/[id]/route'),
  'questions/[id]/upvote': () => import('./questions/[id]/upvote/route'),
  'shelf/entries': () => import('./shelf/entries/route'),
  'shelf/entries/[id]': () => import('./shelf/entries/[id]/route'),
  'shelf/entries/[id]/tags': () => import('./shelf/entries/[id]/tags/route'),
  'shelf/entries/[id]/tags/[tagId]': () => import('./shelf/entries/[id]/tags/[tagId]/route'),
  'shelf/import': () => import('./shelf/import/route'),
  'shelf/tags': () => import('./shelf/tags/route'),
  'shelf/tags/[id]': () => import('./shelf/tags/[id]/route'),
  'vote-rounds/[id]/vote': () => import('./vote-rounds/[id]/vote/route'),
}

// A complete, valid body for each handler, carrying another member's id, so the
// handler would succeed on the body alone.
const bodies: Record<string, object> = {
  'books POST': { title: 'Pachinko', author: 'Min Jin Lee', suggestedBy: 'someone-else' },
  'books/[id] PATCH': { description: 'New' },
  'books/[id]/suggest POST': { memberId: 'someone-else' },
  'meetings/[id]/host-notes PATCH': { memberId: 'someone-else', notes: 'Snacks' },
  'meetings/[id]/questions POST': { memberId: 'someone-else', questionText: 'Why?' },
  'notify-host-rsvp POST': { meetingId: 'meeting-1', memberId: 'someone-else', status: 'yes', isChange: false },
  'questions/[id] PATCH': { memberId: 'someone-else', questionText: 'Why?' },
  'questions/[id]/upvote POST': { memberId: 'someone-else' },
  'shelf/entries POST': { memberId: 'someone-else', bookId: 'book-1', state: 'to_read', is_visible_to_club: true },
  'shelf/entries/[id] PATCH': { memberId: 'someone-else', state: 'reading' },
  'shelf/entries/[id] DELETE': { memberId: 'someone-else' },
  'shelf/entries/[id]/tags POST': { memberId: 'someone-else', tagId: 'tag-1' },
  'shelf/entries/[id]/tags/[tagId] DELETE': { memberId: 'someone-else' },
  'shelf/import POST': { memberId: 'someone-else', entries: [] },
  'shelf/tags POST': { memberId: 'someone-else', name: 'Faves', isPublic: true },
  'shelf/tags/[id] PATCH': { memberId: 'someone-else', name: 'Faves' },
  'shelf/tags/[id] DELETE': { memberId: 'someone-else' },
  'vote-rounds/[id]/vote POST': { memberId: 'someone-else', rank1: 'book-1' },
}

const handlers = Object.keys(bodies).map(key => key.split(' ') as [string, string])
const deletes = handlers.filter(([, method]) => method === 'DELETE')

async function call(route: string, method: string, body: object | null) {
  const mod = await modules[route]()
  const handler = mod[method] as Handler | undefined
  if (!handler) throw new Error(`${route} has no ${method} handler`)
  const request = new Request(`http://localhost/api/${route}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return handler(request, { params: Promise.resolve({ id: 'row-1', tagId: 'tag-1' }) })
}

beforeEach(() => {
  mockGetRequestMember.mockReset()
})

describe('member routes', () => {
  it.each(handlers)('%s %s answers 401 with no session, whatever the body says', async (route, method) => {
    mockGetRequestMember.mockResolvedValue(null)
    expect((await call(route, method, bodies[`${route} ${method}`])).status).toBe(401)
  })

  it.each(handlers)('%s %s answers 503 when the member lookup fails', async (route, method) => {
    mockGetRequestMember.mockRejectedValue(new MemberLookupError('down'))
    const res = await call(route, method, bodies[`${route} ${method}`])
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: DATABASE_UNAVAILABLE.member, code: 'database_unavailable' })
  })

  // Clients no longer send a body to these: reading one would throw (#227).
  it.each(deletes)('%s %s works with no request body', async (route, method) => {
    mockGetRequestMember.mockResolvedValue({ id: SESSION_ID, name: 'Me', is_active: true, is_admin: false })
    expect((await call(route, method, null)).status).toBe(200)
  })
})
