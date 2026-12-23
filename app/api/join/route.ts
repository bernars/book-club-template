import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ERROR_CODES, JOIN_UNAVAILABLE } from '@/lib/shared-messages'
import { notifyAdminsOfJoinRequests } from '@/lib/join-request-notify'

/** A failed read is an outage, not a bad link: the person may have a good one (#245). */
function joinUnavailable(error: unknown) {
  console.error('Join: a read failed:', error)
  return NextResponse.json({ error: JOIN_UNAVAILABLE, code: ERROR_CODES.databaseUnavailable }, { status: 503 })
}

/**
 * POST /api/join
 * Public: someone adds themselves to the club through its shared join link.
 * Body: { name, email, code }
 *
 * Creates a PENDING member (is_active false), which an admin approves before
 * they can sign in (#214). This is a public write, so it's gated two ways: the
 * `code` must match the club's join_code baked into the link, and nothing
 * becomes a real member until an admin approves it. Uses the service role
 * because members is admin-controlled with no browser write policy.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const code = typeof body?.code === 'string' ? body.code.trim() : ''

  if (!name || !email) {
    return NextResponse.json({ error: 'Please enter your name and email.', code: ERROR_CODES.joinDetailsMissing }, { status: 400 })
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ error: 'Please enter a valid email address.', code: ERROR_CODES.joinEmailInvalid }, { status: 400 })
  }

  // The code from the join link must match the club's. A bare hit with no code,
  // or the wrong one, is turned away here.
  const { data: settings, error: settingsError } = await supabaseAdmin
    .from('club_settings')
    .select('join_code')
    .maybeSingle()
  if (settingsError) return joinUnavailable(settingsError)
  if (!code || !settings?.join_code || code !== settings.join_code) {
    return NextResponse.json({ error: 'This join link is not valid.', code: ERROR_CODES.joinLinkInvalid }, { status: 403 })
  }

  // One row per email. Don't reveal whether the address is active, pending, or
  // removed; a single neutral message covers all three.
  const { data: existing, error: existingError } = await supabaseAdmin
    .from('members')
    .select('id')
    .eq('email', email)
    .maybeSingle()
  if (existingError) return joinUnavailable(existingError)
  if (existing) {
    return NextResponse.json(
      { error: "That email is already on the club's list. If you can't sign in, ask whoever set up the club.", code: ERROR_CODES.joinEmailOnList },
      { status: 409 },
    )
  }

  const { error } = await supabaseAdmin
    .from('members')
    .insert({ name, email, is_active: false, pending_approval: true })
  if (error) {
    console.error('Error creating pending member:', error)
    return NextResponse.json({ error: 'Something went wrong on our end. Please try again.' }, { status: 500 })
  }

  // Tell the admins (#226). The request is already saved, so a failure here is
  // logged and never reaches the person asking. The daily cron's catch-up
  // retries anything this misses.
  try {
    const { error: notifyError } = await notifyAdminsOfJoinRequests('new_request')
    if (notifyError) console.error('Join: admin notification failed:', notifyError)
  } catch (err) {
    console.error('Join: admin notification threw:', err)
  }

  return NextResponse.json({ ok: true })
}
