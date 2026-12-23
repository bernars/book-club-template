// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import SetupChecks from './SetupChecks'
import type { SetupCheckResult } from '@/lib/setup-checks'

afterEach(() => vi.restoreAllMocks())

function mockChecks(result: SetupCheckResult, ok = true) {
  const fetchMock = vi.fn(() =>
    Promise.resolve({ ok, json: () => Promise.resolve(result) } as Response),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const HEALTHY: SetupCheckResult = {
  database: { status: 'ok' },
  email: { status: 'ok', domain: 'books.example' },
  cron: {
    status: 'ok',
    jobs: [
      { job: 'reminders', lastRunAt: new Date(Date.now() - 3600e3).toISOString(), status: 'ok', lastStatus: 'ok' },
      { job: 'vote_cron', lastRunAt: new Date(Date.now() - 3600e3).toISOString(), status: 'ok', lastStatus: 'ok' },
    ],
  },
}

describe('SetupChecks', () => {
  it('runs on mount and renders all three sections when healthy', async () => {
    mockChecks(HEALTHY)
    render(<SetupChecks />)

    await waitFor(() => expect(screen.getByLabelText('Your club’s information check')).toBeInTheDocument())
    expect(screen.getByLabelText('Email check')).toBeInTheDocument()
    expect(screen.getByLabelText('Daily tasks check')).toBeInTheDocument()
    expect(screen.getByText(/everything it needs is there/)).toBeInTheDocument()
    expect(screen.getByText(/confirmed that books\.example is yours, so your app can send email/)).toBeInTheDocument()
    // Both jobs are named.
    expect(screen.getByText(/Meeting reminders: last ran about 1 hour ago\.$/i)).toBeInTheDocument()
    expect(screen.getByText(/Book votes: last ran/i)).toBeInTheDocument()
  })

  it('names each missing table and column, without the old re-run advice', async () => {
    mockChecks({
      ...HEALTHY,
      database: {
        status: 'incomplete',
        missingUpdates: ['028'],
        missingTables: ['cron_runs'],
        missingColumns: ['club_settings.join_request_emailed_at'],
        updateSql: null,
      },
    })
    render(<SetupChecks />)
    await waitFor(() =>
      expect(screen.getByText(/Some of what your app needs is missing from Supabase/)).toBeInTheDocument(),
    )
    const hint = screen.getByText(/^Missing:/)
    expect(hint).toHaveTextContent(
      'Missing: update 028, cron_runs (table), club_settings.join_request_emailed_at (column). If you ask someone for help, share this list with them.',
    )
    // schema.sql can't be re-run on a database that already has tables (#252).
    expect(screen.queryByText(/schema\.sql/)).not.toBeInTheDocument()
  })

  it('gives a missing update to copy, with steps for running it', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('blocked'))
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    mockChecks({
      ...HEALTHY,
      database: { status: 'incomplete', missingUpdates: ['031'], missingTables: [], missingColumns: ['email_settings.tested_at'], updateSql: 'ALTER TABLE x;' },
    })
    render(<SetupChecks />)
    expect(await screen.findByText('There’s one more step to finish updating your app.')).toBeInTheDocument()
    expect(screen.queryByText(/^Missing:/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Open Supabase/ })).toHaveAttribute('href', expect.stringMatching(/\/sql\/new$/))

    const copy = screen.getByRole('button', { name: 'Copy the update' })
    fireEvent.click(copy)
    expect(await screen.findByText('Copied ✓')).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith('ALTER TABLE x;')

    // When the browser blocks copying, the text itself is there to select.
    fireEvent.click(copy)
    expect(await screen.findByLabelText('The update to copy')).toHaveValue('ALTER TABLE x;')
    vi.unstubAllGlobals()
  })

  it('warns when a job ran but something went wrong', async () => {
    mockChecks({
      ...HEALTHY,
      cron: {
        status: 'ok',
        jobs: [
          { job: 'reminders', lastRunAt: new Date(Date.now() - 3 * 3600e3).toISOString(), status: 'ok', lastStatus: 'error' },
          { job: 'vote_cron', lastRunAt: new Date(Date.now() - 3600e3).toISOString(), status: 'ok', lastStatus: 'ok' },
        ],
      },
    })
    render(<SetupChecks />)
    await waitFor(() =>
      expect(screen.getByText(/Meeting reminders: last ran about 3 hours ago, but something went wrong\./)).toBeInTheDocument(),
    )
    const row = screen.getByText(/but something went wrong/).closest('p')
    expect(row).toHaveTextContent('Warning:')
    expect(screen.getByText(/may not have gone out, or may go out twice/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Open Vercel/ })).toHaveAttribute('href', 'https://vercel.com/dashboard')
    // The other job's clean run still reads as a pass.
    expect(screen.getByText(/Book votes: last ran about 1 hour ago\.$/)).toBeInTheDocument()
  })

  it("shows one row, not 'no run recorded', when the run records can't be read", async () => {
    mockChecks({ ...HEALTHY, cron: { status: 'unavailable' } })
    render(<SetupChecks />)
    await waitFor(() =>
      expect(screen.getByText(/The app couldn’t check its daily tasks right now\./)).toBeInTheDocument(),
    )
    expect(screen.queryByText(/hasn’t run yet/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Meeting reminders/)).not.toBeInTheDocument()
  })

  it('names the app as the subject when email could not be checked', async () => {
    mockChecks({ ...HEALTHY, email: { status: 'error', detail: 'timeout' } })
    render(<SetupChecks />)
    await waitFor(() =>
      expect(screen.getByText(/The app couldn’t check email right now\./)).toBeInTheDocument(),
    )
  })

  it('wording distinguishes a never-run job from a stalled one', async () => {
    mockChecks({
      ...HEALTHY,
      cron: {
        status: 'ok',
        jobs: [
          { job: 'reminders', lastRunAt: null, status: 'never', lastStatus: null },
          { job: 'vote_cron', lastRunAt: new Date(Date.now() - 5 * 86400e3).toISOString(), status: 'stale', lastStatus: 'ok' },
        ],
      },
    })
    render(<SetupChecks />)
    await waitFor(() =>
      expect(screen.getByText(/Meeting reminders: hasn’t run yet/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/Book votes: hasn.t run in/i)).toBeInTheDocument()
  })

  // The warning used to stay forever, because setup gives every club a
  // send-only key (#260).
  it('passes a send-only key once a test email has worked', async () => {
    mockChecks({ ...HEALTHY, email: { status: 'send_only', testedAt: '2025-06-15T18:00:00Z' } })
    render(<SetupChecks />)
    const row = await screen.findByText(/Email is working\. The last test email was sent on June 15, 2025\./)
    expect(row.closest('p')).toHaveTextContent('Passed:')
    expect(screen.getByRole('button', { name: 'Send another test' })).toBeInTheDocument()
  })

  it('asks for a test before one has worked, and passes when it does', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url === '/api/test-email'
          ? { to: 'priya@example.com', testedAt: new Date().toISOString() }
          : { ...HEALTHY, email: { status: 'send_only', testedAt: null } },
    }))
    vi.stubGlobal('fetch', fetchMock)
    render(<SetupChecks />)
    const row = await screen.findByText('The app hasn’t sent a test email yet.')
    expect(row.closest('p')).toHaveTextContent('Warning:')

    fireEvent.click(screen.getByRole('button', { name: 'Send test email' }))
    expect(await screen.findByText(/Email is working\./)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Test email sent to priya@example.com.')
  })

  it('keeps the warning and says why when the test fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url === '/api/test-email'
        ? { ok: false, json: async () => ({ reason: 'unreachable' }) }
        : { ok: true, json: async () => ({ ...HEALTHY, email: { status: 'send_only', testedAt: null } }) },
    ))
    render(<SetupChecks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Send test email' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("The app couldn't reach Resend")
    expect(screen.getByText('The app hasn’t sent a test email yet.')).toBeInTheDocument()
  })

  it('asks for a new key straight away when Resend rejects the saved one', async () => {
    let finish: (() => void) | undefined
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/setup-checks') {
        return { ok: true, json: async () => ({ ...HEALTHY, email: { status: 'invalid_key', keyInVercel: false } }) }
      }
      await new Promise<void>(resolve => { finish = resolve })
      return { ok: true, json: async () => ({ outcome: 'domain_not_ready', from: 'bookclub@books.example' }) }
    }))
    render(<SetupChecks />)
    fireEvent.change(await screen.findByLabelText('New Resend key'), { target: { value: 're_new' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save and send a test' }))
    // The box keeps what was typed while the key is being tried.
    await waitFor(() => expect(finish).toBeDefined())
    expect(screen.getByLabelText('New Resend key')).toHaveValue('re_new')
    finish!()
    // Resend accepted the key, so only the domain is left to fix.
    expect(await screen.findByRole('alert')).toHaveTextContent("Resend hasn't confirmed that books.example is yours")
    expect(screen.queryByText(/Resend no longer accepts your app’s key/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('New Resend key')).not.toBeInTheDocument()
  })

  it('points to Vercel when the rejected key is kept there', async () => {
    mockChecks({ ...HEALTHY, email: { status: 'invalid_key', keyInVercel: true } })
    render(<SetupChecks />)
    expect(await screen.findByText(/kept in Vercel, so replace it there/)).toBeInTheDocument()
    expect(screen.queryByLabelText('New Resend key')).not.toBeInTheDocument()
  })

  it.each([
    [{ database: { status: 'unreachable' } }, /Your Supabase project may be paused/, /^Open Supabase/, /^https:\/\/supabase\.com\/dashboard\/project\//],
    [{ email: { status: 'not_configured' } }, /Go to setup to finish it/, 'Open setup', /^\/setup$/],
    [{ email: { status: 'domain_missing', domain: 'books.example' } }, /add your domain and finish the steps/, /^Open Resend domains/, /^https:\/\/resend\.com\/domains$/],
    [{ email: { status: 'domain_unverified', domain: 'books.example', state: 'pending' } }, /go to your domains to see what’s missing/, /^Open Resend domains/, /^https:\/\/resend\.com\/domains$/],
  ])('links to where the fix is for %o', async (problem, hint, name, href) => {
    mockChecks({ ...HEALTHY, ...problem } as SetupCheckResult)
    render(<SetupChecks />)
    expect(await screen.findByText(hint)).toBeInTheDocument()
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', expect.stringMatching(href))
  })

  it('offers no test when email is not set up', async () => {
    mockChecks({ ...HEALTHY, email: { status: 'not_configured' } })
    render(<SetupChecks />)
    await screen.findByLabelText('Email check')
    expect(screen.queryByRole('button', { name: /test/i })).not.toBeInTheDocument()
  })

  it('surfaces an error state when the checks endpoint fails', async () => {
    mockChecks(HEALTHY, false)
    render(<SetupChecks />)
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/may be out of date/),
    )
    expect(screen.queryByLabelText('Your club’s information check')).not.toBeInTheDocument()
  })

  it('re-runs the checks when Re-run is pressed', async () => {
    const fetchMock = mockChecks(HEALTHY)
    render(<SetupChecks />)
    await waitFor(() => expect(screen.getByLabelText('Your club’s information check')).toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })
})
