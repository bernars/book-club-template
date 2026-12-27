import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireAdmin } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'
import { getClubToday, sendMeetingCancelledEmail } from '@/lib/data-server'
import { isPastMeeting } from '@/lib/utils'

/**
 * POST /api/meetings/[id]/cancel
 * Mark a meeting as cancelled and tell the club. Admin only.
 *
 * Keeps the row, its RSVPs, book, and host — cancelling only changes status and
 * notifies. What happens to the book afterward is left to the admin (#195).
 *
 * Works on past-dated meetings so a last-minute cancellation nobody recorded
 * can still be set right (#181). Completed meetings are refused: they're the
 * club record, and un-completing is separate.
 *
 * The email is sent here, not from the client, so it can't be skipped. A failed
 * send doesn't undo the cancellation — it's reported so the admin can tell the
 * club themselves.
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
    .select('id, status, date, book_id')
    .eq('id', meetingId)
    .maybeSingle()

  // A failed read isn't a missing meeting (#245).
  if (readError) {
    console.error('Read failed in meetings/[id]/cancel:', readError)
    return databaseUnavailable('admin')
  }
  if (!meeting) {
    return NextResponse.json({ error: 'Meeting not found', code: ERROR_CODES.meetingNotFound }, { status: 404 })
  }
  if (meeting.status === 'cancelled') {
    return NextResponse.json({ error: 'This meeting is already cancelled.', code: ERROR_CODES.meetingAlreadyCancelled }, { status: 409 })
  }

  // Cancelling a meeting that has already happened is a record correction (an
  // unrecorded last-minute cancellation), not a notification. Ratings are kept
  // either way — cancel only changes status (#181).
  const isPast = isPastMeeting(meeting, await getClubToday())

  const { data: updated, error: updateError } = await supabaseAdmin
    .from('meetings')
    .update({ status: 'cancelled' })
    .eq('id', meetingId)
    .select('*, book:books(*), host:members!meetings_host_id_fkey(*), rsvps:meeting_rsvps(status)')
    .single()

  if (updateError || !updated) {
    console.error('Error cancelling meeting', meetingId, ':', updateError)
    return NextResponse.json({ error: 'The meeting wasn\'t cancelled.' }, { status: 500 })
  }

  // Only a future cancellation emails the club — a past meeting's audience already
  // knows it didn't happen, and mail about a date that's gone only confuses.
  let emailSent: boolean | null = null
  if (!isPast) {
    const emailResult = await sendMeetingCancelledEmail(meetingId)
    if (!emailResult.ok) {
      console.error('Meeting cancelled but the email failed for', meetingId, ':', emailResult.error)
    }
    emailSent = emailResult.ok
  }

  return NextResponse.json({ meeting: updated, emailSent })
}
