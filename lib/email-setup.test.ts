import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({ read: vi.fn(), upsert: vi.fn(), update: vi.fn(), send: vi.fn(), inVercel: vi.fn(), key: vi.fn() }))
vi.mock('./supabase-admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ maybeSingle: mocks.read }),
      upsert: mocks.upsert,
      update: (values: unknown) => ({ eq: async () => mocks.update(values) }),
    }),
  },
}))
vi.mock('./email-config', () => ({
  isEmailSetUpInVercel: mocks.inVercel,
  createEmailSender: ({ apiKey, from }: { apiKey: string | null; from: string | null }) => {
    mocks.key(apiKey)
    return apiKey && from ? { resend: { emails: { send: mocks.send } }, envelope: { from } } : null
  },
}))

import { getEmailSetup, parseDomain, recordTestEmail, saveDomain, testEmailSetup } from './email-setup'

const saved = (row: object | null) => mocks.read.mockResolvedValue({ data: row, error: null })
const FROM = 'bookclub@example.com'
const NOT_CONFIRMED = { statusCode: 403, name: 'validation_error', message: 'The example.com domain is not verified.' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.inVercel.mockReturnValue(false)
  mocks.upsert.mockResolvedValue({ error: null })
  mocks.update.mockReturnValue({ error: null })
  saved({ from_email: FROM })
})

describe('parseDomain', () => {
  it.each([
    ['example.com', 'example.com'],
    ['  https://www.Example.com/about?x=1 ', 'example.com'],
    ['mail.example.co.uk.', 'mail.example.co.uk'],
    ['bookclub@example.com', null],
    ['brookside books', null],
    ['example', null],
    ['-bad.com', null],
    ['192.168.0.1', null],
    ['', null],
  ])('reads %o as %o', (raw, expected) => expect(parseDomain(raw)).toBe(expected))
})

describe('getEmailSetup', () => {
  it('reports progress without ever returning the key', async () => {
    saved({ resend_api_key: 're_secret', from_email: FROM, tested_at: null })
    const { setup } = await getEmailSetup()
    expect(setup).toEqual({ ready: false, setUpInVercel: false, domain: 'example.com', keySaved: true })
  })

  it("counts email set up in Vercel as ready, unless the app has its own settings", async () => {
    mocks.inVercel.mockReturnValue(true)
    saved(null)
    expect((await getEmailSetup()).setup).toMatchObject({ ready: true, setUpInVercel: true })
    saved({ from_email: FROM })
    expect((await getEmailSetup()).setup).toMatchObject({ ready: false, setUpInVercel: false })
  })

  it('reports a failed read', async () => {
    mocks.read.mockResolvedValue({ data: null, error: { message: 'down' } })
    expect((await getEmailSetup()).error).toBeTruthy()
  })
})

describe('saveDomain', () => {
  it('sends from bookclub@ the domain, with replies and alerts to the organizer', async () => {
    saved(null)
    await saveDomain('example.com', 'sam@example.com')
    expect(mocks.upsert.mock.calls[0][0]).toMatchObject({
      from_email: FROM, reply_to_email: 'sam@example.com', alert_email: 'sam@example.com', tested_at: null,
    })
  })

  it('needs a new test only when the domain changes', async () => {
    saved({ from_email: FROM, reply_to_email: 'pat@example.com', alert_email: null, tested_at: '2026-12-21' })
    await saveDomain('example.com', 'sam@example.com')
    await saveDomain('other.com', 'sam@example.com')
    expect(mocks.upsert.mock.calls[0][0]).toMatchObject({ tested_at: '2026-12-21', reply_to_email: 'pat@example.com' })
    expect(mocks.upsert.mock.calls[1][0]).toMatchObject({ from_email: 'bookclub@other.com', tested_at: null })
  })

  it('reports a failed save', async () => {
    mocks.upsert.mockResolvedValue({ error: { message: 'down' } })
    expect((await saveDomain('example.com', 'sam@example.com')).error).toBeTruthy()
  })
})

describe('recordTestEmail', () => {
  it('saves only the date, so the key and addresses stay as they were', async () => {
    expect(await recordTestEmail('2026-12-21T18:00:00Z')).toEqual({ error: null })
    expect(mocks.upsert).toHaveBeenCalledWith({ id: true, tested_at: '2026-12-21T18:00:00Z' }, { onConflict: 'id' })
    mocks.upsert.mockResolvedValue({ error: { message: 'down' } })
    expect((await recordTestEmail('2026-12-21T18:00:00Z')).error).toBeTruthy()
  })
})

describe('testEmailSetup', () => {
  it('saves a pasted key and records the test when it sends', async () => {
    mocks.send.mockResolvedValue({ error: null })
    expect(await testEmailSetup('re_new', 'sam@example.com')).toEqual({ outcome: 'sent', from: FROM, error: null })
    expect(mocks.send.mock.calls[0][0]).toMatchObject({ from: FROM, to: 'sam@example.com' })
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ resend_api_key: 're_new', tested_at: expect.any(String) }))
  })

  it('saves a pasted key, but no test, while the domain is unconfirmed', async () => {
    mocks.send.mockResolvedValue({ error: NOT_CONFIRMED })
    expect((await testEmailSetup('re_new', 'sam@example.com')).outcome).toBe('domain_not_ready')
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ resend_api_key: 're_new', tested_at: null }))
  })

  // The rejected-key reply is what Resend's live API answers a made-up key with.
  it.each([
    [{ statusCode: 401, name: 'validation_error', message: 'API key is invalid' }, 'key_rejected'],
    [{ statusCode: 403, name: 'restricted_api_key', message: 'API key is not active.' }, 'key_rejected'],
    [{ statusCode: null, name: 'application_error', message: 'Unable to fetch data.' }, 'unreachable'],
    [{ statusCode: 500, name: 'internal_server_error', message: 'x' }, 'unreachable'],
    [{ statusCode: 429, name: 'daily_quota_exceeded', message: 'x' }, 'daily_limit'],
    [{ statusCode: 429, name: 'rate_limit_exceeded', message: 'x' }, 'refused'],
  ])('saves nothing for %o', async (error, outcome) => {
    mocks.send.mockResolvedValue({ error })
    expect((await testEmailSetup('re_new', 'sam@example.com')).outcome).toBe(outcome)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('uses the saved key when none is pasted', async () => {
    saved({ from_email: FROM, resend_api_key: 're_saved' })
    mocks.send.mockResolvedValue({ error: null })
    await testEmailSetup(null, 'sam@example.com')
    expect(mocks.key).toHaveBeenCalledWith('re_saved')
    expect(mocks.update.mock.calls[0][0]).not.toHaveProperty('resend_api_key')
  })

  it('does not claim success when the key could not be saved', async () => {
    mocks.send.mockResolvedValue({ error: null })
    mocks.update.mockReturnValue({ error: { message: 'down' } })
    expect(await testEmailSetup('re_new', 'sam@example.com')).toMatchObject({ outcome: null, error: expect.any(String) })
  })
})
