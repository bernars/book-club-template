import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireMember } from '@/lib/route-auth'
import { getEmailSender } from '@/lib/email-config'
import { appBaseUrl } from '@/lib/app-url'
import { buildHostRsvpEmail } from '@/lib/email-templates'
import { formatShortDate } from '@/lib/utils'

/**
 * POST /api/notify-host-rsvp
 * Emails a meeting's host that the signed-in member RSVP'd.
 * Body: { meetingId, isChange }
 *
 * Who RSVP'd comes from the session and what they said comes from their saved
 * RSVP, never the body. Otherwise anyone could email a host a fake RSVP in any
 * member's name (#227). RSVPWidget calls this after the RSVP is saved.
 */
export async function POST(request: Request) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const { member } = caller

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }
  const { meetingId, isChange } = body
  if (typeof meetingId !== 'string' || !meetingId || typeof isChange !== 'boolean') {
    return NextResponse.json({ error: 'Invalid fields' }, { status: 400 })
  }

  const { data: rsvp } = await supabaseAdmin
    .from('meeting_rsvps')
    .select('status')
    .eq('meeting_id', meetingId)
    .eq('member_id', member.id)
    .maybeSingle()

  if (!rsvp) return NextResponse.json({ sent: false, reason: 'no rsvp' })
  const status = rsvp.status as 'yes' | 'no'

  // Fetch meeting with host details
  const { data: meeting } = await supabaseAdmin
    .from('meetings')
    .select('date, host:members!meetings_host_id_fkey(name, email)')
    .eq('id', meetingId)
    .maybeSingle()

  if (!meeting) return NextResponse.json({ sent: false, reason: 'meeting not found' })

  type HostJoin = { name: string; email: string }
  const host = meeting.host as HostJoin | HostJoin[] | null
  const hostEmail: string | null = (Array.isArray(host) ? host[0]?.email : host?.email) ?? null
  const hostName: string = Array.isArray(host) ? host[0]?.name : (host?.name ?? 'there')

  if (!hostEmail) return NextResponse.json({ sent: false, reason: 'no host' })

  const memberName = member.name
  const dateStr = formatShortDate(meeting.date as string)
  const appUrl = appBaseUrl()

  const { subject, html } = buildHostRsvpEmail({
    hostName,
    memberName,
    dateStr,
    status,
    isChange,
    appUrl,
  })

  const sender = await getEmailSender()
  if (!sender) return NextResponse.json({ sent: false, error: 'Email send failed' }, { status: 502 })

  const { error } = await sender.resend.emails.send({
    ...sender.envelope,
    to: hostEmail,
    subject,
    html,
  })

  // The member's RSVP already succeeded — this only tells the host about it, so a
  // failure here is logged and reported rather than surfaced to the member. The
  // caller in RSVPWidget treats it as best-effort deliberately (#167).
  if (error) {
    console.error('Host RSVP notification failed:', error)
    return NextResponse.json({ sent: false, error: 'Email send failed' }, { status: 502 })
  }

  return NextResponse.json({ sent: true })
}
