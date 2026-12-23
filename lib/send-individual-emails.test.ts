import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Resend } from 'resend'

// data-server imports supabase-admin at module load; keep it inert here
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: vi.fn() },
}))

import { sendIndividualEmails } from './data-server'

const mockBatchSend = vi.fn()
const fakeResend = { batch: { send: mockBatchSend } } as unknown as Resend

const payload = {
  from: 'hello@club.test',
  subject: 'Test subject',
  html: '<p>Hi</p>',
}

beforeEach(() => {
  vi.clearAllMocks()
  mockBatchSend.mockResolvedValue({ data: { data: [] }, error: null })
})

describe('sendIndividualEmails', () => {
  it('sends one message per recipient, each addressed to a single member', async () => {
    const to = ['a@test.com', 'b@test.com', 'c@test.com']
    const result = await sendIndividualEmails(fakeResend, { ...payload, to })

    expect(result.error).toBeNull()
    expect(mockBatchSend).toHaveBeenCalledTimes(1)
    const batch = mockBatchSend.mock.calls[0][0]
    expect(batch).toHaveLength(3)
    // Regression: #142 — a single message with the whole club in to:/bcc gets
    // deferred and bounced by Gmail. Every message must go to exactly one member.
    expect(batch.map((m: { to: string }) => m.to)).toEqual(to)
    for (const message of batch) {
      expect(message).toMatchObject({
        from: payload.from,
        subject: payload.subject,
        html: payload.html,
      })
      expect(message.to).not.toBeInstanceOf(Array)
      expect(message.bcc).toBeUndefined()
    }
  })

  it('gives every message the reply address when there is one, and none otherwise', async () => {
    const to = ['a@test.com', 'b@test.com']
    await sendIndividualEmails(fakeResend, { ...payload, replyTo: 'organizer@test.com', to })
    await sendIndividualEmails(fakeResend, { ...payload, to })

    const [withReply, without] = mockBatchSend.mock.calls.map(call => call[0])
    expect(withReply.map((m: { replyTo?: string }) => m.replyTo)).toEqual(['organizer@test.com', 'organizer@test.com'])
    expect(without.some((m: object) => 'replyTo' in m)).toBe(false)
  })

  it('splits more than 100 recipients across batch calls', async () => {
    const to = Array.from({ length: 150 }, (_, i) => `member${i}@test.com`)
    const result = await sendIndividualEmails(fakeResend, { ...payload, to })

    expect(result.error).toBeNull()
    expect(mockBatchSend).toHaveBeenCalledTimes(2)
    expect(mockBatchSend.mock.calls[0][0]).toHaveLength(100)
    expect(mockBatchSend.mock.calls[1][0]).toHaveLength(50)
  })

  it('returns an error when the batch send fails', async () => {
    mockBatchSend.mockResolvedValueOnce({ data: null, error: { message: 'nope' } })
    const result = await sendIndividualEmails(fakeResend, { ...payload, to: ['a@test.com'] })
    expect(result.error).toBe('Email send failed')
  })

  it('makes no calls and reports no error for an empty recipient list', async () => {
    const result = await sendIndividualEmails(fakeResend, { ...payload, to: [] })
    expect(result.error).toBeNull()
    expect(mockBatchSend).not.toHaveBeenCalled()
  })
})
