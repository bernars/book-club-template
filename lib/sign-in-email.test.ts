import { describe, it, expect, vi, beforeEach } from 'vitest'

type Row = { member_id: string; sent_at: string }

const mocks = vi.hoisted(() => ({
  appUrl: vi.fn(),
  sender: vi.fn(),
  send: vi.fn(),
  generateLink: vi.fn(),
  read: vi.fn(),
  insert: vi.fn(),
  deletes: [] as [string, unknown][][],
}))

vi.mock('./app-url', () => ({ trustedAppUrl: mocks.appUrl }))
vi.mock('./email-config', () => ({ getEmailSender: mocks.sender }))
vi.mock('./data-server', () => ({ getClubSettings: async () => ({ club_name: 'Brookside Books' }) }))
vi.mock('./supabase-admin', () => ({
  supabaseAdmin: {
    auth: { admin: { generateLink: mocks.generateLink } },
    from: () => ({
      select: () => ({ gte: mocks.read }),
      insert: mocks.insert,
      delete: () => {
        const filters: [string, unknown][] = []
        mocks.deletes.push(filters)
        const chain = {
          eq: (col: string, val: unknown) => { filters.push([col, val]); return chain },
          lt: (col: string, val: unknown) => { filters.push([col, val]); return chain },
          then: (resolve: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve),
        }
        return chain
      },
    }),
  },
}))

import { CLUB_HOURLY_LIMIT, sendSignInEmail } from './sign-in-email'

const NOW = new Date('2026-12-21T18:00:30.000Z')
const SAM = { id: 'm-sam', name: 'Sam', email: 'sam@example.com' }
const secondsAgo = (s: number) => new Date(NOW.getTime() - s * 1000).toISOString()
const send = () => sendSignInEmail(SAM, NOW)
const recent = (rows: Row[]) => mocks.read.mockResolvedValue({ data: rows, error: null })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.deletes.length = 0
  mocks.appUrl.mockReturnValue('https://club.example')
  mocks.sender.mockResolvedValue({
    resend: { emails: { send: mocks.send } },
    envelope: { from: 'bookclub@club.example', replyTo: 'organizer@example.com' },
  })
  mocks.send.mockResolvedValue({ error: null })
  mocks.generateLink.mockResolvedValue({ data: { properties: { hashed_token: 'abc123' } }, error: null })
  mocks.insert.mockResolvedValue({ error: null })
  recent([])
})

describe('sendSignInEmail', () => {
  it("emails the member a link to the app's own confirm page", async () => {
    expect(await send()).toBe('sent')
    expect(mocks.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'sam@example.com' })
    const message = mocks.send.mock.calls[0][0]
    expect(message).toMatchObject({
      from: 'bookclub@club.example',
      replyTo: 'organizer@example.com',
      to: 'sam@example.com',
      subject: 'Your sign-in link for Brookside Books',
    })
    expect(message.html).toContain('https://club.example/auth/confirm?token_hash=abc123')
    expect(mocks.insert).toHaveBeenCalledWith({
      member_id: 'm-sam',
      sent_minute: '2026-12-21T18:00:00.000Z',
      sent_at: NOW.toISOString(),
    })
  })

  it('makes a member wait a minute, counting only their own emails', async () => {
    recent([{ member_id: 'm-sam', sent_at: secondsAgo(59) }])
    expect(await send()).toBe('just_sent')
    expect(mocks.generateLink).not.toHaveBeenCalled()

    recent([{ member_id: 'm-sam', sent_at: secondsAgo(61) }, { member_id: 'm-alex', sent_at: secondsAgo(5) }])
    expect(await send()).toBe('sent')
  })

  it('sends one email when two requests arrive together', async () => {
    mocks.insert.mockResolvedValue({ error: { code: '23505' } })
    expect(await send()).toBe('just_sent')
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it('stops at the hourly limit for the club', async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ member_id: `m-${i}`, sent_at: secondsAgo(600) }))
    recent(rows(CLUB_HOURLY_LIMIT - 1))
    expect(await send()).toBe('sent')
    recent(rows(CLUB_HOURLY_LIMIT))
    expect(await send()).toBe('too_many')
    expect(mocks.send).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['email is not set up', () => mocks.sender.mockResolvedValue(null)],
    ["the app doesn't know its address", () => mocks.appUrl.mockReturnValue(null)],
    ['recent emails cannot be read (migration_030 not run)', () => mocks.read.mockResolvedValue({ data: null, error: { code: 'PGRST205' } })],
    ['the send cannot be recorded', () => mocks.insert.mockResolvedValue({ error: { code: '42501' } })],
  ])('hands over to Supabase without creating a link when %s', async (_label, arrange) => {
    arrange()
    expect(await send()).toBe('unavailable')
    expect(mocks.generateLink).not.toHaveBeenCalled()
  })

  it.each([
    ['Supabase cannot create a link', () => mocks.generateLink.mockResolvedValue({ data: { properties: null }, error: { message: 'boom' } })],
    ['Resend rejects the email', () => mocks.send.mockResolvedValue({ error: { message: 'domain not verified' } })],
    ['Resend cannot be reached', () => mocks.send.mockRejectedValue(new Error('fetch failed'))],
  ])("hands over to Supabase, and doesn't count the send, when %s", async (_label, arrange) => {
    arrange()
    expect(await send()).toBe('unavailable')
    expect(mocks.deletes).toEqual([[['member_id', 'm-sam'], ['sent_minute', '2026-12-21T18:00:00.000Z']]])
  })
})
