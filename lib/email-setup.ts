import { createEmailSender, isEmailSetUpInVercel, type EmailSender } from './email-config'
import { appBaseUrl } from './app-url'
import { supabaseAdmin } from './supabase-admin'

/** The setup wizard's email steps (#106): saving the domain and key, and trying them. */

export type EmailSetup = {
  /** A test email has gone out, or email is set up in Vercel instead. */
  ready: boolean
  /** Email is set up entirely in Vercel, so the wizard skips its email steps. */
  setUpInVercel: boolean
  domain: string | null
  keySaved: boolean
}

export async function getEmailSetup(): Promise<{ setup: EmailSetup | null; error: string | null }> {
  const { data, error } = await supabaseAdmin
    .from('email_settings')
    .select('resend_api_key, from_email, tested_at')
    .maybeSingle()
  if (error) {
    console.error('Error reading the email setup:', error)
    return { setup: null, error: 'The email setup could not be read' }
  }

  const nothingSaved = !data?.resend_api_key && !data?.from_email
  const setUpInVercel = nothingSaved && isEmailSetUpInVercel()
  return {
    setup: {
      ready: setUpInVercel || !!data?.tested_at,
      setUpInVercel,
      domain: data?.from_email?.split('@')[1] ?? null,
      keySaved: !!data?.resend_api_key,
    },
    error: null,
  }
}

/** The bare domain in what someone typed or pasted, or null when there isn't one. */
export function parseDomain(raw: string): string | null {
  const domain = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '')
    .replace(/\.$/, '')
  const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
  return domain.length <= 253 && new RegExp(`^(?:${label}\\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$`).test(domain)
    ? domain
    : null
}

/**
 * Saves the domain as the club's sending address. Replies and alerts go to the
 * organizer unless addresses are already saved. A different domain has to be
 * tested again.
 */
export async function saveDomain(domain: string, organizerEmail: string): Promise<{ error: string | null }> {
  const { data: saved, error: readError } = await supabaseAdmin
    .from('email_settings')
    .select('from_email, reply_to_email, alert_email, tested_at')
    .maybeSingle()
  if (readError) {
    console.error('Error reading email settings before saving the domain:', readError)
    return { error: 'The domain was not saved' }
  }

  const sameDomain = saved?.from_email?.split('@')[1] === domain
  const { error } = await supabaseAdmin.from('email_settings').upsert(
    {
      id: true,
      from_email: sameDomain ? saved!.from_email : `bookclub@${domain}`,
      reply_to_email: saved?.reply_to_email || organizerEmail,
      alert_email: saved?.alert_email || organizerEmail,
      tested_at: sameDomain ? saved!.tested_at : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' },
  )
  if (error) console.error('Error saving the domain:', error)
  return { error: error ? 'The domain was not saved' : null }
}

export type TestEmailOutcome =
  | 'sent'
  /** Resend hasn't confirmed that the domain belongs to the club. */
  | 'domain_not_ready'
  | 'key_rejected'
  | 'unreachable'
  /** The account has sent all the emails Resend allows it in a day. */
  | 'daily_limit'
  /** Resend refused for some other reason. */
  | 'refused'

/** Checked against Resend's error reference and its live reply to a made-up key, 2026-12-21. */
function outcomeOf(error: { name?: string; statusCode?: number | null; message?: string }): TestEmailOutcome {
  const status = error.statusCode ?? 0
  if (status === 401 || /api key is (invalid|not active)/i.test(error.message ?? '')) return 'key_rejected'
  if (error.name === 'daily_quota_exceeded') return 'daily_limit'
  if (status === 403 && /domain/i.test(error.message ?? '')) return 'domain_not_ready'
  if (status === 0 || status >= 500) return 'unreachable'
  return 'refused'
}

export async function sendTestEmail(sender: EmailSender, to: string): Promise<TestEmailOutcome> {
  try {
    const { error } = await sender.resend.emails.send({
      ...sender.envelope,
      to,
      subject: '📧 Test — Book Club email is working',
      html: `
      <p>This is a test email from your book club app.</p>
      <p>If you're reading this, email delivery is working correctly. ✓</p>
      <p style="color:#999;font-size:12px;">
        Sent from: ${sender.envelope.from}<br/>
        App URL: ${appBaseUrl()}
      </p>
    `,
    })
    if (!error) return 'sent'
    console.error('Test email failed:', error)
    return outcomeOf(error)
  } catch (err) {
    console.error('Test email threw:', err)
    return 'unreachable'
  }
}

/**
 * Whether the app's own screens can replace the Resend key. They can't for a
 * club whose email settings are all in Vercel.
 */
export async function isKeyKeptInVercel(): Promise<boolean> {
  const { setup } = await getEmailSetup()
  return setup?.setUpInVercel ?? false
}

/**
 * Saves when a test email last went out, which Setup checks reports. An upsert,
 * because a club whose email is set up in Vercel has no settings row yet; one
 * holding only this date leaves the Vercel settings in charge.
 */
export async function recordTestEmail(testedAt: string): Promise<{ error: string | null }> {
  const { error } = await supabaseAdmin
    .from('email_settings')
    .upsert({ id: true, tested_at: testedAt }, { onConflict: 'id' })
  if (error) console.error('Error saving when the test email was sent:', error)
  return { error: error ? 'The test date was not saved' : null }
}

/**
 * Tries the pasted key, or the saved one, by sending a test email. A pasted key
 * is saved once Resend has accepted it, even if the domain isn't confirmed yet.
 */
export async function testEmailSetup(
  pastedKey: string | null,
  to: string,
): Promise<{ outcome: TestEmailOutcome | null; from: string | null; error: string | null }> {
  const { data: saved, error: readError } = await supabaseAdmin
    .from('email_settings')
    .select('resend_api_key, from_email, reply_to_email, alert_email')
    .maybeSingle()
  if (readError) {
    console.error('Error reading email settings for the test:', readError)
    return { outcome: null, from: null, error: 'The email settings could not be read' }
  }

  const from = saved?.from_email ?? null
  const sender = createEmailSender({
    apiKey: pastedKey ?? saved?.resend_api_key ?? null,
    from,
    replyTo: saved?.reply_to_email ?? null,
    alertTo: saved?.alert_email ?? null,
  })
  if (!sender) return { outcome: null, from, error: 'The domain or the key is missing' }

  const outcome = await sendTestEmail(sender, to)
  if (outcome === 'sent' || (outcome === 'domain_not_ready' && pastedKey)) {
    const now = new Date().toISOString()
    const { error } = await supabaseAdmin
      .from('email_settings')
      .update({
        ...(pastedKey ? { resend_api_key: pastedKey } : {}),
        tested_at: outcome === 'sent' ? now : null,
        updated_at: now,
      })
      .eq('id', true)
    if (error) {
      console.error('Error saving the email settings after the test:', error)
      return { outcome: null, from, error: 'The email settings were not saved' }
    }
  }
  return { outcome, from, error: null }
}
