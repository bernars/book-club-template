import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockJson, mockUpdateCloseDate, mockIsAdminRequest } = vi.hoisted(() => ({
  mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
  mockUpdateCloseDate: vi.fn(),
  mockIsAdminRequest: vi.fn(() => true),
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

vi.mock('@/lib/data-server', () => ({
  updateVoteRoundCloseDate: mockUpdateCloseDate,
}))

vi.mock('@/lib/admin-auth', () => ({
  isAdminGranted: mockIsAdminRequest,
}))

import { PATCH } from './route'

function makeRequest(body: unknown = {}, headers: Record<string, string> = {}): Request {
  return {
    json: vi.fn().mockResolvedValue(body),
    headers: { get: (key: string) => headers[key] ?? null },
  } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'round-1' }) }

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdminRequest.mockReturnValue(true)
  mockUpdateCloseDate.mockResolvedValue({ ok: true })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

describe('PATCH /api/vote-rounds/[id]', () => {
  const future = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()

  it('returns 401 when not admin, without calling the data layer', async () => {
    mockIsAdminRequest.mockReturnValueOnce(false)
    await PATCH(makeRequest({ voteClosesAt: future }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 401 })
    expect(mockUpdateCloseDate).not.toHaveBeenCalled()
  })

  it('returns 400 when voteClosesAt is missing', async () => {
    await PATCH(makeRequest({}), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
    expect(mockUpdateCloseDate).not.toHaveBeenCalled()
  })

  it('returns 400 when voteClosesAt is not a string', async () => {
    await PATCH(makeRequest({ voteClosesAt: 12345 }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('maps a past-date validation failure to 400', async () => {
    mockUpdateCloseDate.mockResolvedValueOnce({ ok: false, error: 'Close date must be in the future' })
    await PATCH(makeRequest({ voteClosesAt: future }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 400 })
  })

  it('maps a missing round to 404', async () => {
    mockUpdateCloseDate.mockResolvedValueOnce({ ok: false, error: 'Round not found' })
    await PATCH(makeRequest({ voteClosesAt: future }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: 'Round not found' }), { status: 404 })
  })

  it('maps an unexpected failure to 500', async () => {
    mockUpdateCloseDate.mockResolvedValueOnce({ ok: false, error: 'db exploded' })
    await PATCH(makeRequest({ voteClosesAt: future }), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: 'db exploded' }), { status: 500 })
  })

  it('passes the round id and date through and returns updated on success', async () => {
    await PATCH(makeRequest({ voteClosesAt: future }), params)
    expect(mockUpdateCloseDate).toHaveBeenCalledWith('round-1', future)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ updated: true }))
  })
})
