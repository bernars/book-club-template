import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isAdminGranted } from '@/lib/admin-auth'
import { getRequestMember } from '@/lib/member-auth'
import { MemberLookupError } from '@/lib/member-lookup-error'
import { databaseUnavailable, signedOut } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'

/**
 * POST /api/meetings/[id]/host
 * Volunteer to host a meeting. Fails if the meeting already has a host.
 *
 * A member may only volunteer *themselves* — their identity comes from their
 * session, never from the request body. An admin may assign any member, and
 * passes { memberId } for that purpose.
 *
 * { takeover: true } replaces an existing host (#149). Without it the 409 stands,
 * which keeps two people volunteering at once from silently overwriting each
 * other. Taking over clears the previous host's notes: those are commitments the
 * new host never made.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: meetingId } = await params
  const body = await request.json().catch(() => null)

  // An admin naming a member is assigning them (the admin panel). Anyone else,
  // admins included, is volunteering themselves, identified by the session. An
  // admin is also a member, so "I'll host" with no memberId is them volunteering,
  // not an assignment missing its member (#237).
  let isAssigning: boolean
  let targetMemberId: string
  try {
    isAssigning = typeof body?.memberId === 'string' && body.memberId !== '' && (await isAdminGranted())
    if (isAssigning) {
      targetMemberId = body.memberId
    } else {
      const member = await getRequestMember()
      if (!member) {
        return signedOut('member')
      }
      targetMemberId = member.id
    }
  } catch (error) {
    if (error instanceof MemberLookupError) return databaseUnavailable()
    throw error
  }

  const { data: meeting, error: meetingError } = await supabaseAdmin
    .from('meetings')
    .select('id, host_id')
    .eq('id', meetingId)
    .maybeSingle()

  // A failed read isn't a missing meeting (#245).
  if (meetingError) {
    console.error('Read failed in meetings/[id]/host:', meetingError)
    return databaseUnavailable('member')
  }
  if (!meeting) {
    return NextResponse.json({ error: 'Meeting not found', code: ERROR_CODES.meetingNotFound }, { status: 404 })
  }

  const isTakeover = body?.takeover === true
  if (meeting.host_id !== null && !isAssigning && !isTakeover) {
    return NextResponse.json({ error: 'Meeting already has a host', code: ERROR_CODES.meetingHasHost }, { status: 409 })
  }

  const updates: { host_id: string; host_notes?: null } = { host_id: targetMemberId }
  if (meeting.host_id && meeting.host_id !== targetMemberId) {
    updates.host_notes = null
  }

  const { error } = await supabaseAdmin
    .from('meetings')
    .update(updates)
    .eq('id', meetingId)

  if (error) {
    console.error('Error assigning host:', error)
    return NextResponse.json({ error: 'Failed to assign host' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}

/**
 * DELETE /api/meetings/[id]/host
 * Remove the host from a meeting.
 *
 * Only the current host or an admin can do this. The requester's identity comes
 * from their session — a body-supplied member id would let anyone who knows the
 * host's id remove them.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: meetingId } = await params

  const { data: meeting, error: meetingError } = await supabaseAdmin
    .from('meetings')
    .select('id, host_id')
    .eq('id', meetingId)
    .maybeSingle()

  // A failed lookup isn't a missing meeting. Checked here, before the auth
  // check, because in an outage this query is the first thing to fail (#222).
  if (meetingError) return databaseUnavailable()
  if (!meeting) {
    return NextResponse.json({ error: 'Meeting not found', code: ERROR_CODES.meetingNotFound }, { status: 404 })
  }

  try {
    if (!(await isAdminGranted())) {
      const member = await getRequestMember()
      if (!member || meeting.host_id !== member.id) {
        return NextResponse.json({ error: 'Not authorized', code: ERROR_CODES.notHost }, { status: 403 })
      }
    }
  } catch (error) {
    if (error instanceof MemberLookupError) return databaseUnavailable()
    throw error
  }

  const { error } = await supabaseAdmin
    .from('meetings')
    .update({ host_id: null })
    .eq('id', meetingId)

  if (error) {
    console.error('Error removing host:', error)
    return NextResponse.json({ error: 'Failed to remove host' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
