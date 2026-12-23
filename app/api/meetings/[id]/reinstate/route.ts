import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireAdmin } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'

/**
 * POST /api/meetings/[id]/reinstate
 * Un-cancel a meeting: flip status from 'cancelled' back to 'upcoming'. Admin
 * only, and quiet — no email. Past/upcoming is derived from the date (#181), so
 * the meeting reappears in the right place with its book, host, and RSVPs still
 * attached. To re-rally a club that scattered after the cancellation, change the
 * date instead — that flow emails everyone and re-confirms their RSVPs (#195).
 *
 * Only an already-cancelled meeting can be reinstated.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: meetingId } = await params

  const { data: meeting, error: readError } = await supabaseAdmin
    .from('meetings')
    .select('id, status')
    .eq('id', meetingId)
    .maybeSingle()

  // A failed read isn't a missing meeting (#245).
  if (readError) {
    console.error('Read failed in meetings/[id]/reinstate:', readError)
    return databaseUnavailable('admin')
  }
  if (!meeting) {
    return NextResponse.json({ error: 'Meeting not found', code: ERROR_CODES.meetingNotFound }, { status: 404 })
  }
  if (meeting.status !== 'cancelled') {
    return NextResponse.json(
      { error: 'Only a cancelled meeting can be reinstated.', code: ERROR_CODES.meetingNotCancelled },
      { status: 409 }
    )
  }

  const { data: updated, error: updateError } = await supabaseAdmin
    .from('meetings')
    .update({ status: 'upcoming' })
    .eq('id', meetingId)
    .select('*, book:books(*), host:members!meetings_host_id_fkey(*), rsvps:meeting_rsvps(status)')
    .single()

  if (updateError || !updated) {
    console.error('Error reinstating meeting', meetingId, ':', updateError)
    return NextResponse.json({ error: 'The meeting wasn\'t reinstated.' }, { status: 500 })
  }

  return NextResponse.json({ meeting: updated })
}
