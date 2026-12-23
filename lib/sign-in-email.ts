import { trustedAppUrl } from './app-url'
import { getClubSettings } from './data-server'
import { getEmailSender } from './email-config'
import { buildSignInEmail } from './email-templates'
import { supabaseAdmin } from './supabase-admin'
import { clubName } from './utils'

/**
 * Emails a member a sign-in link from the club's own address (#106).
 *
 * Supabase creates the one-time link and the app sends it. Supabase doesn't
 * limit links created this way, so the limits are here.
 */

const MEMBER_WAIT_MS = 60 * 1000
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
export const CLUB_HOURLY_LIMIT = 30

export type SignInEmailResult =
  | 'sent'
  /** This member got one within the last minute. */
  | 'just_sent'
  /** The club reached its hourly limit. */
  | 'too_many'
  /** The app can't send it. The caller has Supabase send its own instead. */
  | 'unavailable'

type Claim = 'claimed' | Exclude<SignInEmailResult, 'sent'>

/** Reserves this send. The row's primary key lets only one request per member and minute through. */
async function claimSend(memberId: string, now: Date, sentMinute: string): Promise<Claim> {
  const { data: recent, error: readError } = await supabaseAdmin
    .from('sign_in_emails')
    .select('member_id, sent_at')
    .gte('sent_at', new Date(now.getTime() - HOUR_MS).toISOString())
  if (readError || !recent) {
    console.error('Sign-in email: could not read recent sends:', readError)
    return 'unavailable'
  }

  const minuteAgo = now.getTime() - MEMBER_WAIT_MS
  if (recent.some(row => row.member_id === memberId && new Date(row.sent_at).getTime() > minuteAgo)) return 'just_sent'
  if (recent.length >= CLUB_HOURLY_LIMIT) return 'too_many'

  const { error } = await supabaseAdmin
    .from('sign_in_emails')
    .insert({ member_id: memberId, sent_minute: sentMinute, sent_at: now.toISOString() })
  if (error?.code === '23505') return 'just_sent'
  if (error) {
    console.error('Sign-in email: could not record the send:', error)
    return 'unavailable'
  }
  return 'claimed'
}

export async function sendSignInEmail(
  member: { id: string; name: string; email: string },
  now: Date = new Date(),
): Promise<SignInEmailResult> {
  const appUrl = trustedAppUrl()
  const sender = await getEmailSender()
  if (!appUrl || !sender) return 'unavailable'

  const sentMinute = new Date(Math.floor(now.getTime() / MEMBER_WAIT_MS) * MEMBER_WAIT_MS).toISOString()
  const claim = await claimSend(member.id, now, sentMinute)
  if (claim !== 'claimed') return claim

  try {
    const { data, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: member.email,
    })
    if (linkError || !data?.properties?.hashed_token) throw linkError ?? new Error('Supabase returned no link')

    const link = `${appUrl}/auth/confirm?token_hash=${encodeURIComponent(data.properties.hashed_token)}`
    const { subject, html } = buildSignInEmail({
      memberName: member.name,
      clubName: clubName(await getClubSettings()),
      link,
    })
    const { error: sendError } = await sender.resend.emails.send({
      ...sender.envelope,
      to: member.email,
      subject,
      html,
    })
    if (sendError) throw sendError
  } catch (err) {
    console.error('Sign-in email: not sent:', err)
    const { error } = await supabaseAdmin
      .from('sign_in_emails')
      .delete()
      .eq('member_id', member.id)
      .eq('sent_minute', sentMinute)
    if (error) console.error('Sign-in email: could not undo the recorded send:', error)
    return 'unavailable'
  }

  const { error: cleanupError } = await supabaseAdmin
    .from('sign_in_emails')
    .delete()
    .lt('sent_at', new Date(now.getTime() - DAY_MS).toISOString())
  if (cleanupError) console.error('Sign-in email: could not delete old records:', cleanupError)
  return 'sent'
}
