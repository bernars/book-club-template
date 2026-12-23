import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({ setup: vi.fn(), save: vi.fn(), test: vi.fn() }))
vi.mock('@/lib/email-setup', async () => ({
  parseDomain: (raw: string) => (raw.includes('.') ? raw : null),
  getEmailSetup: mocks.setup,
  saveDomain: mocks.save,
  testEmailSetup: mocks.test,
}))
vi.mock('@/lib/admin-auth', () => ({ isAdminGranted: async () => true }))
vi.mock('@/lib/member-auth', () => ({ getRequestMember: async () => ({ id: 'm1', email: 'sam@example.com' }) }))

import { PUT } from './route'
import { POST } from './test/route'

const request = (body: unknown) => new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.setup.mockResolvedValue({ setup: { domain: 'example.com' }, error: null })
  mocks.save.mockResolvedValue({ error: null })
  mocks.test.mockResolvedValue({ outcome: 'sent', from: 'bookclub@example.com', error: null })
})

describe('PUT /api/admin/setup/email', () => {
  it("saves the domain with the signed-in organizer's own address", async () => {
    const res = await PUT(request({ domain: 'example.com', email: 'pat@example.com' }))
    expect(res.status).toBe(200)
    expect(mocks.save).toHaveBeenCalledWith('example.com', 'sam@example.com')
  })

  it('answers 400 for something that is not a domain, and 500 when the save fails', async () => {
    expect((await PUT(request({ domain: 'nope' }))).status).toBe(400)
    expect(mocks.save).not.toHaveBeenCalled()
    mocks.save.mockResolvedValue({ error: 'down' })
    expect((await PUT(request({ domain: 'a.com' }))).status).toBe(500)
  })
})

describe('POST /api/admin/setup/email/test', () => {
  // An address from the request would let a caller email anyone from the club.
  it('only ever emails the person asking', async () => {
    const res = await POST(request({ apiKey: ' re_abc ', to: 'pat@example.com' }))
    expect(mocks.test).toHaveBeenCalledWith('re_abc', 'sam@example.com')
    expect(await res.json()).toEqual({ outcome: 'sent', to: 'sam@example.com', from: 'bookclub@example.com' })
  })

  it('uses the saved key when none is sent, and answers 500 when it cannot save', async () => {
    mocks.test.mockResolvedValue({ outcome: null, from: null, error: 'down' })
    expect((await POST(request({}))).status).toBe(500)
    expect(mocks.test).toHaveBeenCalledWith(null, 'sam@example.com')
  })
})
