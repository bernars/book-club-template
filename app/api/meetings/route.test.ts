import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockJson, mockFrom, mockIsAdmin, chain } = vi.hoisted(() => {
  // A chainable, awaitable query builder. Every filter returns the chain; the
  // chain resolves to an empty result when awaited (the GET awaits the query).
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'lt', 'gte', 'neq', 'not', 'in', 'eq']) {
    chain[m] = vi.fn(() => chain)
  }
  chain.then = (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ data: [], error: null }).then(resolve)

  return {
    mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
    mockFrom: vi.fn(() => chain),
    mockIsAdmin: vi.fn(async () => true),
    chain,
  }
})

vi.mock('next/server', () => ({ NextResponse: { json: mockJson } }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))
vi.mock('@/lib/data-server', () => ({ getClubToday: async () => '2026-12-23' }))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: mockIsAdmin }))

import { GET } from './route'

const req = (url: string) => ({ url }) as Request

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdmin.mockResolvedValue(true)
})

describe('GET /api/meetings', () => {
  it('rejects a non-admin', async () => {
    mockIsAdmin.mockResolvedValue(false)
    const res = await GET(req('http://x/api/meetings')) as unknown as { init?: ResponseInit }
    expect(mockFrom).not.toHaveBeenCalled()
    expect(res.init).toEqual({ status: 401 })
  })

  // The Past tab derives past-ness from the date, not a completion flag (#181):
  // date passed, not cancelled, has a book.
  it('when=past filters by date, excludes cancelled, and requires a book', async () => {
    await GET(req('http://x/api/meetings?when=past'))
    expect(chain.lt).toHaveBeenCalledWith('date', '2026-12-23')
    expect(chain.neq).toHaveBeenCalledWith('status', 'cancelled')
    expect(chain.not).toHaveBeenCalledWith('book_id', 'is', null)
    expect(chain.eq).not.toHaveBeenCalled()
  })

  it('when=upcoming filters by date and excludes cancelled, regardless of the completion flag', async () => {
    await GET(req('http://x/api/meetings?when=upcoming'))
    expect(chain.gte).toHaveBeenCalledWith('date', '2026-12-23')
    expect(chain.neq).toHaveBeenCalledWith('status', 'cancelled')
    expect(chain.eq).not.toHaveBeenCalled()
  })

  it('still supports a comma-separated status list for the upcoming/cancelled admin load', async () => {
    await GET(req('http://x/api/meetings?status=upcoming,cancelled'))
    expect(chain.in).toHaveBeenCalledWith('status', ['upcoming', 'cancelled'])
  })
})
