import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockJson, mockCloseVoteRound, mockSendVoteEmailDirect, mockIsAdminRequest } = vi.hoisted(() => ({
  mockJson: vi.fn((body: unknown, init?: ResponseInit) => ({ body, init })),
  mockCloseVoteRound: vi.fn(),
  mockSendVoteEmailDirect: vi.fn(),
  mockIsAdminRequest: vi.fn(() => true),
}))

vi.mock('next/server', () => ({
  NextResponse: { json: mockJson },
}))

vi.mock('@/lib/data-server', () => ({
  closeVoteRound: mockCloseVoteRound,
  sendVoteEmailDirect: mockSendVoteEmailDirect,
}))

vi.mock('@/lib/admin-auth', () => ({
  isAdminGranted: mockIsAdminRequest,
}))

import { POST } from './route'

function makeRequest(headers: Record<string, string> = {}): Request {
  return {
    headers: { get: (key: string) => headers[key] ?? null },
  } as unknown as Request
}

const params = { params: Promise.resolve({ id: 'round-1' }) }

beforeEach(() => {
  vi.clearAllMocks()
  mockIsAdminRequest.mockReturnValue(true)
  mockCloseVoteRound.mockResolvedValue('book-1')
  mockSendVoteEmailDirect.mockResolvedValue({ ok: true, sent: true, recipients: 8 })
  mockJson.mockImplementation((body, init) => ({ body, init }))
})

describe('POST /api/vote-rounds/[id]/close', () => {
  it('returns 401 when not admin, without closing or emailing', async () => {
    mockIsAdminRequest.mockReturnValueOnce(false)
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 401 })
    expect(mockCloseVoteRound).not.toHaveBeenCalled()
    expect(mockSendVoteEmailDirect).not.toHaveBeenCalled()
  })

  it('returns 500 and does not email when the close fails', async () => {
    mockCloseVoteRound.mockResolvedValueOnce(null)
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }), { status: 500 })
    expect(mockSendVoteEmailDirect).not.toHaveBeenCalled()
  })

  it('sends the winner announcement after a successful close', async () => {
    await POST(makeRequest(), params)
    expect(mockCloseVoteRound).toHaveBeenCalledWith('round-1')
    expect(mockSendVoteEmailDirect).toHaveBeenCalledWith('round-1', 'winner')
    expect(mockJson).toHaveBeenCalledWith({ winnerBookId: 'book-1', emailSent: true })
  })

  it('treats an already-sent (skipped) email as sent', async () => {
    mockSendVoteEmailDirect.mockResolvedValueOnce({ ok: true, skipped: true, reason: 'Already sent' })
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith({ winnerBookId: 'book-1', emailSent: true })
  })

  it('reports emailSent: false when the announcement fails, but still returns the winner', async () => {
    mockSendVoteEmailDirect.mockResolvedValueOnce({ ok: false, error: 'Resend down' })
    await POST(makeRequest(), params)
    expect(mockJson).toHaveBeenCalledWith({ winnerBookId: 'book-1', emailSent: false })
  })
})
