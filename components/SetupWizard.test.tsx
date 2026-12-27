// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SetupWizard from './SetupWizard'
import { wasSetupShownThisVisit, markSetupShownThisVisit, resetSetupShownForTests } from './SetupRedirect'

const { mockUseMember, mockReplace, mockGoHome, mockSignIn } = vi.hoisted(() => ({
  mockUseMember: vi.fn(),
  mockReplace: vi.fn(),
  mockGoHome: vi.fn(),
  mockSignIn: vi.fn(),
}))

vi.mock('@/lib/MemberContext', () => ({ useMember: mockUseMember }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }))
vi.mock('@/lib/useSignIn', () => ({ useSignIn: mockSignIn }))
vi.mock('@/lib/go-home', () => ({ goHome: mockGoHome }))

const SAVED = {
  meeting_ordinal: 'first',
  meeting_weekday: 6,
  meeting_interval_months: 1,
  meeting_anchor_month: 0,
  runway_months: 12,
  time_zone: 'America/New_York' as string | null,
  club_name: null as string | null,
  library_name: null,
  library_search_url: null,
  library_author_search_url: null,
  setup_completed_at: null,
}

/** Email set up in Vercel, like the original club: only the last four steps show. */
const EMAIL_IN_VERCEL = { ready: true, setUpInVercel: true, domain: null, keySaved: false }
const EMAIL_NEW = { ready: false, setUpInVercel: false, domain: null, keySaved: false }
const DOMAIN = 'example.com'

type Call = { url: string; method: string; body: Record<string, unknown> | null }

type Outcome = 'ok' | 'fail' | 'signin' | 'unavailable'

/** A fake server for the four endpoints the wizard uses. 'signin' answers 401,
 *  the server's reply when it can't confirm an admin is signed in; 'unavailable'
 *  answers 503, its reply when it can't reach the database. */
function stubServer(
  opts: {
    load?: Outcome
    save?: Outcome
    finish?: Outcome | Promise<Response>
    joinCode?: 'ok' | 'fail'
    saved?: object
    email?: object
    /** What each test email in turn comes back with. */
    tests?: (string | number)[]
    domain?: number
    organizer?: number
  } = {}
) {
  const calls: Call[] = []
  const tests = [...(opts.tests ?? [])]
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(init.body as string) : null
    calls.push({ url, method, body })
    const json = (data: unknown, status = 200) =>
      ({ ok: status < 300, status, json: async () => data }) as Response
    const respond = (outcome: Outcome | undefined, data: unknown) =>
      outcome === 'fail'
        ? json({ error: 'nope' }, 500)
        : outcome === 'signin'
          ? json({ error: 'Unauthorized' }, 401)
          : outcome === 'unavailable'
            ? json({ error: 'Database unavailable' }, 503)
            : json(data)
    if (url === '/api/admin/settings' && method === 'GET') return respond(opts.load, { ...SAVED, ...opts.saved })
    if (url === '/api/admin/settings' && method === 'PUT') return respond(opts.save, body)
    if (url === '/api/admin/setup/email' && method === 'GET') return json(opts.email ?? EMAIL_IN_VERCEL)
    if (url === '/api/admin/setup/email' && method === 'PUT') {
      return opts.domain ? json({ error: 'nope' }, opts.domain) : json({ ...EMAIL_NEW, domain: DOMAIN })
    }
    if (url === '/api/admin/setup/email/test') {
      const outcome = tests.shift()
      return typeof outcome === 'number'
        ? json({ error: 'nope' }, outcome)
        : json({ outcome, to: 'sam@example.com', from: `bookclub@${DOMAIN}` })
    }
    if (url === '/api/setup/organizer') return json({}, opts.organizer ?? 200)
    if (url === '/api/admin/join-code') return opts.joinCode === 'fail' ? json({ error: 'nope' }, 500) : json({ code: 'abc123' })
    if (url === '/api/admin/setup/complete') {
      if (opts.finish instanceof Promise) return opts.finish
      return respond(opts.finish, { setup_completed_at: '2026-10-04T12:00:00Z' })
    }
    throw new Error(`unexpected ${method} ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

const puts = (calls: Call[]) => calls.filter(c => c.url === '/api/admin/settings' && c.method === 'PUT')
const continueButton = () => screen.getByRole('button', { name: 'Continue' })

async function advance(times: number) {
  for (let i = 0; i < times; i++) {
    const heading = screen.getByRole('heading', { level: 1 }).textContent
    await userEvent.click(continueButton())
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).not.toBe(heading))
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  resetSetupShownForTests()
  sessionStorage.clear()
  mockUseMember.mockReturnValue({ isAdmin: true, isLoadingAuth: false })
  mockSignIn.mockReturnValue({ state: 'idle', submit: vi.fn(), reset: vi.fn(), errorMessage: null })
})

afterEach(() => vi.restoreAllMocks())

describe('SetupWizard', () => {
  it('fills in answers saved earlier, so a returning organizer picks up where they left off', async () => {
    stubServer({ saved: { club_name: 'Brookside Books' } })
    render(<SetupWizard />)

    expect(await screen.findByRole('textbox', { name: 'Book club name' })).toHaveValue('Brookside Books')
  })

  it('saves the name on Continue and moves to the schedule step, focusing its heading', async () => {
    const calls = stubServer()
    render(<SetupWizard />)

    await userEvent.type(await screen.findByRole('textbox', { name: 'Book club name' }), 'Brookside Books')
    await userEvent.click(continueButton())

    const heading = await screen.findByRole('heading', { name: 'When does Brookside Books meet?' })
    expect(puts(calls)[0].body).toMatchObject({ club_name: 'Brookside Books' })
    // Focus moves to the new step, so the change is announced.
    expect(heading).toHaveFocus()
    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument()
  })

  it('stays on the step and says so when a save fails', async () => {
    stubServer({ save: 'fail' })
    render(<SetupWizard />)

    await screen.findByRole('textbox', { name: 'Book club name' })
    await userEvent.click(continueButton())

    expect(await screen.findByRole('alert')).toHaveTextContent("aren't saved yet, but they're still here")
    expect(screen.getByRole('heading', { name: 'What do you call your book club?' })).toBeInTheDocument()
  })

  it('keeps entered answers when going back', async () => {
    stubServer()
    render(<SetupWizard />)

    await userEvent.type(await screen.findByRole('textbox', { name: 'Book club name' }), 'Brookside Books')
    await advance(1)
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))

    expect(await screen.findByRole('textbox', { name: 'Book club name' })).toHaveValue('Brookside Books')
  })

  // The library step is optional: Continue with it blank skips it, saving no link.
  it('lets the organizer continue past the library step with it blank', async () => {
    const calls = stubServer()
    render(<SetupWizard />)

    await screen.findByRole('textbox', { name: 'Book club name' })
    await advance(3)

    expect(screen.getByRole('heading', { name: 'Invite people to the app' })).toBeInTheDocument()
    expect(puts(calls).at(-1)?.body).toMatchObject({ library_search_url: null })
  })

  it('shows the invite link built from the club join code', async () => {
    stubServer()
    render(<SetupWizard />)

    await screen.findByRole('textbox', { name: 'Book club name' })
    await advance(3)

    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Your invite link' })).toHaveValue(
        `${window.location.origin}/join?c=abc123`
      )
    )
  })

  // Finish must not be clickable twice while it works, or two requests could
  // race to create meetings.
  it('disables Finish while finishing, then shows the finish screen', async () => {
    let resolveFinish!: (r: Response) => void
    const finish = new Promise<Response>(r => (resolveFinish = r))
    const calls = stubServer({ finish })
    render(<SetupWizard />)

    await screen.findByRole('textbox', { name: 'Book club name' })
    await advance(3)
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }))

    expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled()
    resolveFinish({ ok: true, json: async () => ({ setup_completed_at: 'x' }) } as Response)

    expect(await screen.findByRole('heading', { name: 'Book Club is ready' })).toBeInTheDocument()
    expect(calls.filter(c => c.url === '/api/admin/setup/complete')).toHaveLength(1)

    await userEvent.click(screen.getByRole('button', { name: 'Go to your book club' }))
    expect(mockGoHome).toHaveBeenCalled()
  })

  it('stays on the invite step and says so when finishing fails', async () => {
    stubServer({ finish: 'fail' })
    render(<SetupWizard />)

    await screen.findByRole('textbox', { name: 'Book club name' })
    await advance(3)
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("Setup isn't finished")
    expect(screen.getByRole('heading', { name: 'Invite people to the app' })).toBeInTheDocument()
  })

  it('saves the current step before leaving with "Save and come back later"', async () => {
    const calls = stubServer()
    render(<SetupWizard />)

    await userEvent.type(await screen.findByRole('textbox', { name: 'Book club name' }), 'Brookside Books')
    await userEvent.click(screen.getByRole('button', { name: 'Save and come back later' }))

    await waitFor(() => expect(mockGoHome).toHaveBeenCalled())
    expect(puts(calls)[0].body).toMatchObject({ club_name: 'Brookside Books' })
  })

  // Leaving with unsaved answers would contradict the button's own label.
  it('does not leave when that save fails', async () => {
    stubServer({ save: 'fail' })
    render(<SetupWizard />)

    await screen.findByRole('textbox', { name: 'Book club name' })
    await userEvent.click(screen.getByRole('button', { name: 'Save and come back later' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("aren't saved yet, but they're still here")
    expect(mockGoHome).not.toHaveBeenCalled()
  })

  // When the server can't confirm an admin is signed in, reloading or retrying
  // won't help, so each failure says to sign in again and links there.
  it.each([
    ['loading', { load: 'signin' as Outcome }, 0, "setup can't load"],
    ['saving a step', { save: 'signin' as Outcome }, 0, "this step wasn't saved"],
    ['finishing', { finish: 'signin' as Outcome }, 3, "setup isn't finished"],
  ])('asks the organizer to sign in again when %s fails that way', async (_label, opts, steps, text) => {
    markSetupShownThisVisit()
    stubServer(opts)
    render(<SetupWizard />)

    if (!('load' in opts)) {
      await screen.findByRole('textbox', { name: 'Book club name' })
      await advance(steps)
      await userEvent.click(screen.getByRole('button', { name: steps === 3 ? 'Finish' : 'Continue' }))
    }

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Your sign-in may have expired')
    expect(alert).toHaveTextContent(text)
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/')
    // Cleared, so after signing in again the redirect brings them back to setup.
    expect(wasSetupShownThisVisit()).toBe(false)
  })

  // An outage used to answer 401 and blame the sign-in (#222). Signing in
  // again can't help, so these name the likely cause and give no sign-in link.
  it.each([
    [
      'loading', { load: 'unavailable' as Outcome }, 0,
      "Setup can't load because the app can't reach its database. If your Supabase project is paused, resume it from your Supabase dashboard (opens in a new tab), then reload this page.",
    ],
    [
      'saving a step', { save: 'unavailable' as Outcome }, 0,
      "This step wasn't saved because the app can't reach its database. If your Supabase project is paused, resume it from your Supabase dashboard (opens in a new tab), then try again.",
    ],
    [
      'finishing', { finish: 'unavailable' as Outcome }, 3,
      "Setup isn't finished because the app can't reach its database. Everything from the earlier steps is saved. If your Supabase project is paused, resume it from your Supabase dashboard (opens in a new tab), then select Finish again.",
    ],
  ])('says the database is unreachable when %s gets a 503', async (_label, opts, steps, text) => {
    markSetupShownThisVisit()
    stubServer(opts)
    render(<SetupWizard />)

    if (!('load' in opts)) {
      await screen.findByRole('textbox', { name: 'Book club name' })
      await advance(steps)
      await userEvent.click(screen.getByRole('button', { name: steps === 3 ? 'Finish' : 'Continue' }))
    }

    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(screen.queryByRole('link', { name: 'Go to sign in' })).not.toBeInTheDocument()
    expect(wasSetupShownThisVisit()).toBe(true)
  })

  it('suggests reloading, without a sign-in link, when loading fails some other way', async () => {
    stubServer({ load: 'fail' })
    render(<SetupWizard />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Reload the page to try again')
    expect(screen.queryByRole('link', { name: 'Go to sign in' })).not.toBeInTheDocument()
  })

  // Counting a failed load as "shown" would keep the redirect from bringing
  // the organizer back once things work.
  it('counts the wizard as shown this visit only once it loads', async () => {
    stubServer()
    render(<SetupWizard />)

    expect(wasSetupShownThisVisit()).toBe(false)
    await screen.findByRole('textbox', { name: 'Book club name' })
    expect(wasSetupShownThisVisit()).toBe(true)
  })

  it('lets the organizer finish without the invite link when it fails to load', async () => {
    stubServer({ joinCode: 'fail' })
    render(<SetupWizard />)

    await screen.findByRole('textbox', { name: 'Book club name' })
    await advance(3)

    expect(await screen.findByRole('alert')).toHaveTextContent('You can finish setup without it')
    expect(screen.getByRole('button', { name: 'Finish' })).toBeEnabled()
  })

  // During an outage nobody's admin status can be read, so the organizer used to
  // be sent home before the wizard could say why (#229).
  it('stays put during an outage and says setup can\'t load', async () => {
    mockUseMember.mockReturnValue({ isAdmin: false, isLoadingAuth: false, identityUnavailable: true })
    stubServer({ load: 'unavailable' })
    render(<SetupWizard />)

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent(
      "Setup can't load because the app can't reach its database. If your Supabase project is paused, resume it from your Supabase dashboard (opens in a new tab), then reload this page.",
    )
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('sends anyone who is not an admin home', async () => {
    mockUseMember.mockReturnValue({ isAdmin: false, isLoadingAuth: false })
    stubServer()
    render(<SetupWizard />)

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'))
  })
})

const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const testBodies = (calls: Call[]) => calls.filter(c => c.url === '/api/admin/setup/email/test').map(c => c.body)

describe('the email steps', () => {
  it('goes from the domain to a sent test email, then on to the club name', async () => {
    const calls = stubServer({ email: EMAIL_NEW, tests: ['sent'] })
    render(<SetupWizard />)

    await heading("Get a domain for your club's emails")
    expect(screen.getByText('Step 3 of 10')).toBeInTheDocument()
    // Signing in is done, so there's nothing to go back to.
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'The domain you bought' }), 'https://www.example.com/')
    await click('Continue')

    await heading('Create a Resend account')
    await click('Continue')
    await heading('Set up your domain to send email')
    // The cleaned-up domain, ready to paste into Resend.
    expect(screen.getByRole('textbox', { name: 'Your domain' })).toHaveValue(DOMAIN)
    await click('Continue')

    await heading('Connect your app to Resend')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Resend key' }), ' re_abc ')
    await click('Send me a test email')

    expect(await heading('Look for your test email')).toHaveFocus()
    expect(screen.getByText(/on its way to sam@example.com from bookclub@example.com/)).toBeInTheDocument()
    expect(testBodies(calls)).toEqual([{ apiKey: 're_abc' }])
    await click('Continue')
    await heading('What do you call your book club?')
    expect(screen.getByText('Step 7 of 10')).toBeInTheDocument()
  })

  it('says what a domain looks like when the app does not recognize one', async () => {
    stubServer({ email: EMAIL_NEW, domain: 400 })
    render(<SetupWizard />)
    await heading("Get a domain for your club's emails")
    await click('Continue')
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter only the domain, like example.com.')
  })

  it.each([
    [{ ...EMAIL_NEW, domain: DOMAIN }, 'Create a Resend account'],
    [{ ...EMAIL_NEW, domain: DOMAIN, keySaved: true }, "Resend hasn't confirmed your domain yet"],
    [{ ready: true, setUpInVercel: false, domain: DOMAIN, keySaved: true }, 'What do you call your book club?'],
  ])('picks up at the first unfinished step: %o', async (email, name) => {
    stubServer({ email })
    render(<SetupWizard />)
    expect(await heading(name)).toBeInTheDocument()
  })

  it.each([
    ['key_rejected', "Resend didn't accept this key, so it wasn't saved."],
    ['unreachable', "The app couldn't reach Resend, so your key isn't saved"],
  ])('keeps the key in the box when the test comes back %s', async (outcome, text) => {
    stubServer({ email: { ...EMAIL_NEW, domain: DOMAIN }, tests: [outcome] })
    render(<SetupWizard />)
    await heading('Create a Resend account')
    await click('Continue')
    await click('Continue')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Resend key' }), 're_abc')
    await click('Send me a test email')

    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(screen.getByRole('textbox', { name: 'Your Resend key' })).toHaveValue('re_abc')
  })

  // The key was saved earlier, so "it wasn't saved" would be wrong.
  it('asks for a new key when the saved one stops working', async () => {
    const calls = stubServer({ email: { ...EMAIL_NEW, domain: DOMAIN, keySaved: true }, tests: ['key_rejected'] })
    render(<SetupWizard />)
    await heading("Resend hasn't confirmed your domain yet")
    await click('Try the test email again')

    expect(await screen.findByRole('alert')).toHaveTextContent('Resend no longer accepts your saved key.')
    expect(screen.getByRole('textbox', { name: 'Your Resend key' })).toHaveValue('')
    expect(testBodies(calls)).toEqual([{}])
  })
})

describe('the invite step before a test email has worked', () => {
  async function openLocked(tests: (string | number)[]) {
    const calls = stubServer({ email: { ...EMAIL_NEW, domain: DOMAIN, keySaved: true }, tests })
    render(<SetupWizard />)
    await heading("Resend hasn't confirmed your domain yet")
    await click('Continue and test later')
    await heading('What do you call your book club?')
    await advance(3)
    return calls
  }

  it('hides the invite link and Finish, then shows both once a test goes out', async () => {
    const calls = await openLocked(['domain_not_ready', 'sent'])
    const hidden = () => {
      expect(screen.queryByRole('button', { name: 'Finish' })).not.toBeInTheDocument()
      expect(screen.queryByText('Your invite link')).not.toBeInTheDocument()
      expect(calls.some(c => c.url === '/api/admin/join-code')).toBe(false)
    }
    hidden()

    await click('Send me a test email')
    expect(await screen.findByText(/hasn't confirmed yet that example.com is yours/)).toBeInTheDocument()
    hidden()

    await click('Try the test email again')
    expect(await screen.findByText(/on its way to sam@example.com. When it arrives, you're ready/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Your invite link' })).toHaveValue(`${window.location.origin}/join?c=abc123`),
    )
  })

  it.each([
    ['unreachable', "The app couldn't reach Resend, so your test email wasn't sent."],
    [500, "Your test email wasn't sent."],
  ])('stays locked and says why when the test comes back %s', async (outcome, text) => {
    await openLocked([outcome])
    await click('Send me a test email')
    expect(await screen.findByText(new RegExp(text))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Finish' })).not.toBeInTheDocument()
  })
})

describe('the organizer signing in', () => {
  const WAITING = {
    maskedEmail: 's••••••@example.com',
    callbackUrl: 'https://club.example/auth/callback',
    supabaseSettingsUrl: 'https://supabase.com/dashboard/project/abc/auth/url-configuration',
  }
  const submit = vi.fn()

  beforeEach(() => {
    mockUseMember.mockReturnValue({ isAdmin: false, isLoadingAuth: false })
    mockSignIn.mockReturnValue({ state: 'idle', submit, reset: vi.fn(), errorMessage: null })
  })

  async function fillIn() {
    await click('Continue')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your email' }), 'sam@example.com')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your name' }), 'Sam')
    await click('Send me a sign-in link')
  }

  it("shows the app's address first, then creates the organizer before asking for a link", async () => {
    const calls = stubServer()
    render(<SetupWizard waiting={WAITING} />)
    await heading('Get ready to sign in')
    expect(screen.getByText('Step 1 of 10')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: "Your app's address" })).toHaveValue(WAITING.callbackUrl)

    await fillIn()
    await waitFor(() => expect(submit).toHaveBeenCalledWith('sam@example.com'))
    expect(calls).toEqual([
      { url: '/api/setup/organizer', method: 'POST', body: { email: 'sam@example.com', name: 'Sam' } },
    ])
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it('names the masked address when a different email is entered, and sends nothing', async () => {
    stubServer({ organizer: 403 })
    render(<SetupWizard waiting={WAITING} />)
    await fillIn()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "That's not the address you entered in Vercel's setup form. Use s••••••@example.com.",
    )
    expect(submit).not.toHaveBeenCalled()
  })

  it('leaves for the usual sign-in when the organizer has already signed in elsewhere', async () => {
    stubServer({ organizer: 409 })
    render(<SetupWizard waiting={WAITING} />)
    await fillIn()
    await waitFor(() => expect(mockGoHome).toHaveBeenCalled())
  })

  it('offers Step 1 again when they come back to the tab still signed out', async () => {
    stubServer()
    render(<SetupWizard waiting={WAITING} />)
    await click('Continue')
    mockSignIn.mockReturnValue({ state: 'sent', submit, reset: vi.fn(), errorMessage: null })
    await userEvent.type(screen.getByRole('textbox', { name: 'Your name' }), 'S')
    await heading('Try your sign-in link')
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()

    document.dispatchEvent(new Event('visibilitychange'))
    await userEvent.click(await screen.findByRole('button', { name: 'Go back to Step 1' }, { timeout: 3000 }))
    expect(await heading('Get ready to sign in')).toBeInTheDocument()
  })

  it('moves on to the domain step once they are signed in', async () => {
    stubServer({ email: EMAIL_NEW })
    const { rerender } = render(<SetupWizard waiting={WAITING} />)
    await heading('Get ready to sign in')
    mockUseMember.mockReturnValue({ isAdmin: true, isLoadingAuth: false })
    rerender(<SetupWizard waiting={WAITING} />)
    expect(await heading("Get a domain for your club's emails")).toBeInTheDocument()
  })
})

describe('the time zone on the schedule step', () => {
  /** What the browser reports. The tests run in UTC, which the app treats as no answer. */
  function browserIn(timeZone: string) {
    const real = Intl.DateTimeFormat.prototype.resolvedOptions
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...real.call(this), timeZone }
    })
  }
  const picker = () => screen.getByLabelText("The club's time zone is") as HTMLSelectElement
  const SUGGESTED = /Your browser suggested this one\./

  async function openScheduleStep(saved: string | null) {
    const calls = stubServer({ saved: { time_zone: saved } })
    render(<SetupWizard />)
    await screen.findByRole('heading', { level: 1 })
    await advance(1)
    return calls
  }

  it("suggests the browser's time zone, says so, and saves it", async () => {
    browserIn('Europe/London')
    const calls = await openScheduleStep(null)
    expect(picker().selectedOptions[0].textContent).toMatch(/\(London\)$/)
    expect(screen.getByText(SUGGESTED)).toBeInTheDocument()
    await advance(1)
    expect(puts(calls).at(-1)?.body).toMatchObject({ time_zone: 'Europe/London' })
  })

  it("doesn't call a different choice the browser's suggestion", async () => {
    browserIn('Europe/London')
    const calls = await openScheduleStep(null)
    await userEvent.selectOptions(picker(), 'Asia/Tokyo')
    expect(screen.queryByText(SUGGESTED)).not.toBeInTheDocument()
    await advance(1)
    expect(puts(calls).at(-1)?.body).toMatchObject({ time_zone: 'Asia/Tokyo' })
  })

  it('keeps a saved time zone rather than the browser\'s', async () => {
    browserIn('Europe/London')
    await openScheduleStep('America/New_York')
    expect(picker().value).toBe('America/New_York')
    expect(screen.queryByText(SUGGESTED)).not.toBeInTheDocument()
  })

  it("asks for one before continuing when the browser doesn't say", async () => {
    await openScheduleStep(null)
    expect(picker().selectedOptions[0].textContent).toBe('Choose a time zone')
    expect(screen.queryByText(SUGGESTED)).not.toBeInTheDocument()
    expect(continueButton()).toBeDisabled()
    await userEvent.selectOptions(picker(), 'America/Chicago')
    expect(continueButton()).toBeEnabled()
  })
})
