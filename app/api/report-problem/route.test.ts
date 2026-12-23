import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Reports go to GitHub for a club that connected it, and otherwise to the club's
// admins by email. The button never worked for a club without GitHub.

type Row = Record<string, unknown>
const { batchSend, getRequestMember, state } = vi.hoisted(() => ({
  batchSend: vi.fn(),
  getRequestMember: vi.fn(),
  state: { admins: [] as Row[] | null, senderReady: true },
}))

vi.mock('@/lib/member-auth', () => ({ getRequestMember }))
vi.mock('@/lib/data-server', () => ({ getClubSettings: async () => ({ club_name: 'Brookside Books' }) }))
vi.mock('@/lib/app-url', () => ({ appBaseUrl: () => 'https://example.com' }))
vi.mock('@/lib/email-config', () => ({
  EMAIL_NOT_SET_UP: "Email isn't set up",
  getEmailSender: async () =>
    state.senderReady
      ? { resend: { batch: { send: batchSend } }, envelope: { from: 'bookclub@example.com', replyTo: 'organizer@example.com' } }
      : null,
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const chain: Row = {}
      for (const m of ['select', 'eq']) chain[m] = () => chain
      chain.maybeSingle = async () => ({ data: table === 'meetings' ? { date: '2027-01-02' } : null, error: null })
      chain.then = (resolve: (v: unknown) => unknown) =>
        resolve({ data: state.admins, error: state.admins ? null : { message: 'down' } })
      return chain
    },
  },
}))

import { POST } from './route'
import { MemberLookupError } from '@/lib/member-lookup-error'

const report = (body: Row = {}) =>
  POST(
    new Request('https://example.com/api/report-problem', {
      method: 'POST',
      body: JSON.stringify({
        description: 'My RSVP <b>vanished</b>.\nTwice.',
        page: 'https://evil.example/meetings/m1?token=secret',
        ...body,
      }),
    }),
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('GITHUB_TOKEN', '')
  vi.stubEnv('GITHUB_REPO', '')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  state.admins = [{ email: 'ada@example.com' }, { email: 'sam@example.com' }]
  state.senderReady = true
  batchSend.mockResolvedValue({ error: null })
  getRequestMember.mockResolvedValue({ id: 'm1', name: 'Priya Raghunathan', email: 'priya@example.com' })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('POST /api/report-problem without GitHub', () => {
  it('emails every admin separately, with replies going to the member', async () => {
    // The name comes from the sign-in, whatever the body claims.
    expect((await report({ reporterName: 'Someone Else' })).status).toBe(200)
    const [messages] = batchSend.mock.calls[0]
    expect(messages.map((m: Row) => m.to)).toEqual(['ada@example.com', 'sam@example.com'])
    const { subject, html, replyTo } = messages[0]
    expect(replyTo).toBe('priya@example.com')
    expect(subject).toBe('Priya reported a problem with the Brookside Books app')
    expect(html).toContain('<strong>Priya Raghunathan</strong> reported a problem:')
    expect(html).toContain('"My RSVP &lt;b&gt;vanished&lt;/b&gt;.<br>Twice."')
    expect(html).toContain('Reply to this email to write back to Priya.')
    expect(html).not.toContain('Someone Else')
  })

  it("links to the page in the club's own app, whatever address was sent", async () => {
    await report()
    const { html } = batchSend.mock.calls[0][0][0]
    expect(html).toContain('<a href="https://example.com/meetings/m1">Saturday, January 2 meeting</a>')
    expect(html).not.toMatch(/evil|secret/)
  })

  it('refuses anyone who is not signed in', async () => {
    getRequestMember.mockResolvedValue(null)
    expect((await report()).status).toBe(401)
    getRequestMember.mockRejectedValue(new MemberLookupError('down'))
    expect((await report()).status).toBe(503)
    expect(batchSend).not.toHaveBeenCalled()
  })

  it.each([
    ['the admins cannot be read', () => { state.admins = null }],
    ['there is no admin to email', () => { state.admins = [] }],
    ['email is not set up', () => { state.senderReady = false }],
    ['Resend rejects it', () => { batchSend.mockResolvedValue({ error: { message: 'no' } }) }],
  ])('says it failed when %s', async (_label, arrange) => {
    arrange()
    expect((await report()).status).toBe(502)
  })
})

describe('POST /api/report-problem with GitHub', () => {
  it('still files an issue, signed in or not, and emails no one', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'token')
    vi.stubEnv('GITHUB_REPO', 'your-username/book-club-app')
    getRequestMember.mockResolvedValue(null)
    const github = vi.fn(async (..._args: unknown[]) => new Response('{}', { status: 201 }))
    vi.stubGlobal('fetch', github)
    expect((await report()).status).toBe(200)
    expect(github.mock.calls[0][0]).toBe('https://api.github.com/repos/your-username/book-club-app/issues')
    expect(batchSend).not.toHaveBeenCalled()
  })
})
