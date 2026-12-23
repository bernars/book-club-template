import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ denied: vi.fn(), sender: vi.fn(), send: vi.fn(), record: vi.fn(), inVercel: vi.fn() }))
vi.mock('@/lib/route-auth', () => ({ requireAdmin: m.denied }))
vi.mock('@/lib/email-config', () => ({ EMAIL_NOT_SET_UP: "Email isn't set up", getEmailSender: m.sender }))
vi.mock('@/lib/email-setup', () => ({ sendTestEmail: m.send, recordTestEmail: m.record, isKeyKeptInVercel: m.inVercel }))

import { POST } from './route'

beforeEach(() => {
  vi.clearAllMocks()
  m.denied.mockResolvedValue(null)
  m.sender.mockResolvedValue({ alertTo: 'priya@example.com', envelope: { from: 'Books <bookclub@example.com>' } })
  m.inVercel.mockResolvedValue(true)
  m.send.mockResolvedValue('sent')
  m.record.mockResolvedValue({ error: null })
})

describe('POST /api/test-email', () => {
  it('sends the test and saves when it went out', async () => {
    const body = await (await POST()).json()
    expect(m.send).toHaveBeenCalledWith(expect.anything(), 'priya@example.com')
    expect(m.record).toHaveBeenCalledWith(body.testedAt)
    expect(body).toMatchObject({ sent: true, to: 'priya@example.com' })
  })

  it.each([
    ['domain_not_ready', () => m.send.mockResolvedValue('domain_not_ready')],
    ['key_rejected', () => m.send.mockResolvedValue('key_rejected')],
    ['not_set_up', () => m.sender.mockResolvedValue(null)],
    ['no_address', () => m.sender.mockResolvedValue({ alertTo: null })],
  ])('gives the reason %s and saves nothing', async (reason, arrange) => {
    arrange()
    const res = await POST()
    expect(res.status).toBe(500)
    expect((await res.json()).reason).toBe(reason)
    expect(m.record).not.toHaveBeenCalled()
  })

  it('says which domain, and whether a rejected key is kept in Vercel', async () => {
    m.send.mockResolvedValue('key_rejected')
    expect(await (await POST()).json()).toMatchObject({ domain: 'example.com', keyInVercel: true })
  })

  it('sends nothing for someone who is not an admin', async () => {
    m.denied.mockResolvedValue(new Response(null, { status: 401 }))
    expect((await POST()).status).toBe(401)
    expect(m.send).not.toHaveBeenCalled()
  })
})
