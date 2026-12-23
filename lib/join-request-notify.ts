import { supabaseAdmin } from './supabase-admin'
import { buildJoinRequestEmail } from './email-templates'
import { EMAIL_NOT_SET_UP, getEmailSender } from './email-config'
import { appBaseUrl } from './app-url'

/** At most one join-request email per this many hours, after the first (#226). */
export const JOIN_REQUEST_CAP_HOURS = 6

export type JoinNotifyTrigger = 'new_request' | 'catch_up'

export type JoinNotifyResult = { sent: boolean; error: string | null }

const notSent: JoinNotifyResult = { sent: false, error: null }

/**
 * Emails every active admin about people waiting to join (#226).
 *
 * Two callers, two rules:
 *   - `new_request`, from POST /api/join: sends unless an email went out within
 *     the last JOIN_REQUEST_CAP_HOURS. The join link is shareable, so a flood of
 *     requests must not use up the Resend allowance the club's real emails need.
 *   - `catch_up`, from the daily cron: sends when someone asked to join after the
 *     last email, which covers requests that arrived inside a capped window and
 *     were never followed by another. Once a day, so it ignores the cap.
 *
 * The last-sent time lives in `club_settings.join_request_emailed_at`. It's
 * claimed with a conditional update on the value just read, so two requests
 * arriving together can't both send. A failed send puts the old value back, so
 * the next request or the next cron run tries again.
 *
 * Never throws for a database or Resend failure: it returns `error` instead, and
 * callers log it. Asking to join must not fail because a notification did.
 */
export async function notifyAdminsOfJoinRequests(
  trigger: JoinNotifyTrigger,
  now: Date = new Date(),
): Promise<JoinNotifyResult> {
  const { data: settings, error: settingsError } = await supabaseAdmin
    .from('club_settings')
    .select('join_request_emailed_at')
    .maybeSingle()
  if (settingsError) return { sent: false, error: "Couldn't read when admins were last emailed" }
  const lastSent: string | null = settings?.join_request_emailed_at ?? null

  if (trigger === 'new_request' && lastSent) {
    const hoursSince = (now.getTime() - new Date(lastSent).getTime()) / 3_600_000
    if (hoursSince < JOIN_REQUEST_CAP_HOURS) return notSent
  }

  const { data: waiting, error: waitingError } = await supabaseAdmin
    .from('members')
    .select('name, email, created_at')
    .eq('pending_approval', true)
    .order('created_at', { ascending: false })
  if (waitingError) return { sent: false, error: "Couldn't load join requests" }
  if (!waiting || waiting.length === 0) return notSent

  if (trigger === 'catch_up' && lastSent) {
    const lastSentMs = new Date(lastSent).getTime()
    const unheardOf = waiting.some(w => w.created_at && new Date(w.created_at).getTime() > lastSentMs)
    if (!unheardOf) return notSent
  }

  const { data: admins, error: adminsError } = await supabaseAdmin
    .from('members')
    .select('name, email')
    .eq('is_admin', true)
    .eq('is_active', true)
  if (adminsError) return { sent: false, error: "Couldn't load the club's admins" }
  const recipients = (admins ?? []).filter(a => a.email)
  if (recipients.length === 0) return notSent

  // Checked before claiming, so nothing has to be given back.
  const sender = await getEmailSender()
  if (!sender) return { sent: false, error: EMAIL_NOT_SET_UP }

  // Claim the send. Matching on the value just read means only one caller wins.
  const nowIso = now.toISOString()
  const claim = supabaseAdmin.from('club_settings').update({ join_request_emailed_at: nowIso })
  const { data: claimed, error: claimError } = await (lastSent
    ? claim.eq('join_request_emailed_at', lastSent)
    : claim.is('join_request_emailed_at', null)
  ).select('id')
  if (claimError) return { sent: false, error: "Couldn't record the join-request email" }
  if (!claimed || claimed.length === 0) return notSent

  const appUrl = appBaseUrl()
  const people = waiting.map(w => ({ name: w.name, email: w.email }))

  // One message per admin: each is greeted by name, and admins' addresses stay
  // private from each other (the same reason as sendIndividualEmails, #142).
  const { error: sendError } = await sender.resend.batch.send(
    recipients.map(admin => ({
      ...sender.envelope,
      to: admin.email,
      ...buildJoinRequestEmail({ adminName: admin.name, waiting: people, appUrl }),
    })),
  )

  if (sendError) {
    // Give the window back so the next request or cron run retries.
    const { error: releaseError } = await supabaseAdmin
      .from('club_settings')
      .update({ join_request_emailed_at: lastSent })
      .eq('join_request_emailed_at', nowIso)
    if (releaseError) console.error('Join-request email failed, and resetting its timestamp failed too:', releaseError)
    return { sent: false, error: 'Join-request email failed to send' }
  }

  return { sent: true, error: null }
}
