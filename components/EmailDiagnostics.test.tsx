// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import EmailDiagnostics from './EmailDiagnostics'

afterEach(() => vi.restoreAllMocks())

// Every email the club actually sends, each of which must appear as a row.
const EXPECTED_LABELS = [
  'Sign-in link',
  'Suggestion invite',
  'Voting open',
  'Quorum warning',
  'Winner announcement',
  'Meeting moved',
  'Meeting cancelled',
  'Two-week reminder',
  'Two-day reminder',
  'Host RSVP notice',
  'Join request notice',
  'Problem report',
  'Rating prompt',
  'Database alert',
]

describe('EmailDiagnostics — list', () => {
  it('lists every automatic email the club sends, in send-lifecycle order', () => {
    render(<EmailDiagnostics />)
    const previewButtons = screen.getAllByRole('button', { name: /^Preview the .+ email$/ })
    expect(previewButtons.map(b => b.getAttribute('aria-label'))).toEqual(
      EXPECTED_LABELS.map(l => `Preview the ${l} email`)
    )
  })

  it('shows the cancelled-meeting email, which the old preview panel omitted', () => {
    render(<EmailDiagnostics />)
    expect(
      screen.getByRole('button', { name: 'Preview the Meeting cancelled email' })
    ).toBeInTheDocument()
  })

  it('links "the emails the app sends" to the previews section', () => {
    render(<EmailDiagnostics />)
    const link = screen.getByRole('link', { name: 'the emails the app sends' })
    expect(link).toHaveAttribute('href', '#email-previews')
    expect(link.closest('p')).toHaveTextContent(
      'This test confirms that Resend can deliver the emails the app sends, including sign-in links.'
    )
    // The link target exists on the previews heading.
    expect(document.getElementById('email-previews')).toHaveTextContent('Email previews')
  })
})

describe('EmailDiagnostics — preview', () => {
  it('opens a single email preview and returns to the list', () => {
    render(<EmailDiagnostics />)

    fireEvent.click(screen.getByRole('button', { name: 'Preview the Winner announcement email' }))

    // The preview view: back link, heading, and the rendered email iframe.
    expect(screen.getByRole('button', { name: /all emails/i })).toBeInTheDocument()
    expect(screen.getByTitle('Winner announcement email preview')).toBeInTheDocument()
    // The list is gone while previewing.
    expect(
      screen.queryByRole('button', { name: 'Preview the Voting open email' })
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /all emails/i }))
    expect(
      screen.getByRole('button', { name: 'Preview the Voting open email' })
    ).toBeInTheDocument()
  })
})

describe('EmailDiagnostics — test delivery', () => {
  it('confirms the address on a successful send', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ to: 'admin@example.com' }) })
    )
    render(<EmailDiagnostics />)

    fireEvent.click(screen.getByRole('button', { name: 'Send test email' }))

    expect(await screen.findByRole('status')).toHaveTextContent(/sent to admin@example.com/i)
  })

  it('names the missing variable when the admin address is not configured', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ error: 'x', reason: 'no_address' }),
      })
    )
    render(<EmailDiagnostics />)

    fireEvent.click(screen.getByRole('button', { name: 'Send test email' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('RESEND_ADMIN_EMAIL')
  })

  // It used to blame the Resend key whatever went wrong.
  it.each([
    [{ reason: 'domain_not_ready', domain: 'example.com' }, "Resend hasn't confirmed that example.com is yours", 'https://resend.com/domains'],
    [{ reason: 'refused' }, "Resend didn't accept your test email", 'https://resend.com/logs'],
    [{ reason: 'not_set_up' }, "Email isn't set up yet", '/setup'],
    [{ reason: 'unreachable' }, "couldn't reach Resend", null],
    [{ reason: 'daily_limit' }, "reached Resend's daily limit. Try again tomorrow.", null],
  ])('says what went wrong and how to fix it for %o', async (body, message, href) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => body }))
    render(<EmailDiagnostics />)
    fireEvent.click(screen.getByRole('button', { name: 'Send test email' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    if (href) expect(screen.getByRole('link', { name: /^Open/ })).toHaveAttribute('href', href)
    expect(screen.queryByLabelText('New Resend key')).not.toBeInTheDocument()
  })

  // After setup, nothing in the app could replace a key that stopped working.
  it('takes a new key when the saved one is rejected, and keeps it in the box if that fails too', async () => {
    const answers = [
      { ok: false, body: { reason: 'key_rejected', keyInVercel: false } },
      { ok: true, body: { outcome: 'key_rejected' } },
      { ok: true, body: { outcome: 'sent', to: 'priya@example.com', from: 'bookclub@example.com' } },
    ]
    const fetchMock = vi.fn(async (..._args: unknown[]) => {
      const { ok, body } = answers.shift()!
      return { ok, json: async () => body }
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<EmailDiagnostics />)
    fireEvent.click(screen.getByRole('button', { name: 'Send test email' }))
    const box = await screen.findByLabelText('New Resend key')
    fireEvent.change(box, { target: { value: ' re_new ' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save and send a test' }))
    expect(await screen.findByText(/Resend didn't accept this key, so it wasn't saved/)).toBeInTheDocument()
    expect(fetchMock.mock.calls[1]).toEqual(['/api/admin/setup/email/test', expect.objectContaining({ body: '{"apiKey":"re_new"}' })])
    expect(screen.getByLabelText('New Resend key')).toHaveValue(' re_new ')

    fireEvent.click(screen.getByRole('button', { name: 'Save and send a test' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Test email sent to priya@example.com.')
    expect(screen.queryByLabelText('New Resend key')).not.toBeInTheDocument()
  })

  it('points to Vercel when the key is kept there', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ reason: 'key_rejected', keyInVercel: true }) }))
    render(<EmailDiagnostics />)
    fireEvent.click(screen.getByRole('button', { name: 'Send test email' }))
    expect(await screen.findByText(/kept in Vercel, so replace it there/)).toBeInTheDocument()
    expect(screen.queryByLabelText('New Resend key')).not.toBeInTheDocument()
  })

  it('shows a generic error on any other failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'boom' }) })
    )
    render(<EmailDiagnostics />)

    fireEvent.click(screen.getByRole('button', { name: 'Send test email' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Your test email wasn't sent.")
    // Not misattributed to the misconfiguration branch.
    expect(within(alert).queryByText('RESEND_ADMIN_EMAIL')).not.toBeInTheDocument()
  })
})
