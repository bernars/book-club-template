import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isAdminGranted } from '@/lib/admin-auth'
import { requireAdmin } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'
import { getRequestMember } from '@/lib/member-auth'
import { MemberLookupError } from '@/lib/member-lookup-error'
import { databaseUnavailable } from '@/lib/route-auth'
import { getClubToday, sendMeetingDateChangedEmail } from '@/lib/data-server'
import { isPastMeeting } from '@/lib/utils'

/**
 * PATCH /api/meetings/[id]
 * Update a meeting's date and/or start time.
 * Body: { date?: string, startTime?: string | null }
 *
 * Allowed for the admin or the meeting's host. The host's identity comes from
 * their session, never the request body.
 *
 * date_changed_at is stamped only when the date actually changes. A time change
 * doesn't mark RSVPs stale — people show up late anyway, and making everyone
 * re-confirm over a time move isn't worth it.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: meetingId } = await params
  const body = await request.json().catch(() => null)
  if (!body) {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const { data: meeting, error: meetingError } = await supabaseAdmin
    .from('meetings')
    .select('id, date, host_id')
    .eq('id', meetingId)
    .maybeSingle()

  // A failed lookup isn't a missing meeting. Checked here, before the auth
  // check, because in an outage this query is the first thing to fail (#222).
  if (meetingError) return databaseUnavailable()
  if (!meeting) {
    return NextResponse.json({ error: 'Meeting not found', code: ERROR_CODES.meetingNotFound }, { status: 404 })
  }

  let isAdmin: boolean
  let actingMember: Awaited<ReturnType<typeof getRequestMember>>
  try {
    isAdmin = await isAdminGranted()
    // Resolved even for admins: an admin who is also a club member shouldn't be
    // asked to re-confirm an RSVP for a date they just picked (#152).
    actingMember = await getRequestMember()
  } catch (error) {
    if (error instanceof MemberLookupError) return databaseUnavailable()
    throw error
  }
  if (!isAdmin && (!actingMember || meeting.host_id !== actingMember.id)) {
    return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
  }

  const updates: Record<string, unknown> = {}

  if (body.date !== undefined) {
    if (typeof body.date !== 'string' || !body.date) {
      return NextResponse.json({ error: 'date must be a non-empty string' }, { status: 400 })
    }
    updates.date = body.date
    if (body.date !== meeting.date) {
      updates.date_changed_at = new Date().toISOString()
    }
  }

  if (body.startTime !== undefined) {
    if (body.startTime !== null && typeof body.startTime !== 'string') {
      return NextResponse.json({ error: 'startTime must be a string or null' }, { status: 400 })
    }
    // Empty string clears the time, same as null
    updates.start_time = body.startTime || null
  }

  // Assigning the book is admin-only — the host can move the date but not choose
  // what the club reads. There is no separate "complete" step: past-ness (and so
  // ratings) is derived from the date once a book is set (#181).
  if (body.bookId !== undefined) {
    if (!isAdmin) {
      return NextResponse.json({ error: 'Only an admin can set the book' }, { status: 403 })
    }
    if (body.bookId !== null && typeof body.bookId !== 'string') {
      return NextResponse.json({ error: 'bookId must be a string or null' }, { status: 400 })
    }
    updates.book_id = body.bookId || null
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }

  const { error } = await supabaseAdmin
    .from('meetings')
    .update(updates)
    .eq('id', meetingId)

  if (error) {
    console.error('Error updating meeting:', error)
    return NextResponse.json({ error: 'Failed to update meeting' }, { status: 500 })
  }

  const dateChanged = 'date_changed_at' in updates

  // Whoever moved the date plainly knows it moved, so their own RSVP shouldn't
  // go stale and prompt them about their own decision (#152). Runs after the
  // meeting update so this timestamp lands past date_changed_at. A no-op when
  // they have no RSVP, or when an admin who isn't a member made the change.
  if (dateChanged && actingMember) {
    const { error: rsvpError } = await supabaseAdmin
      .from('meeting_rsvps')
      .update({ updated_at: new Date().toISOString() })
      .eq('meeting_id', meetingId)
      .eq('member_id', actingMember.id)
    if (rsvpError) {
      console.error('Could not refresh the changer\'s RSVP for', meetingId, ':', rsvpError)
    }
  }

  // Tell the club, but only when the date moved. Sent from here rather than the
  // client so it can't be skipped. A failed send doesn't undo the change — the
  // caller surfaces it so the host knows to mention it themselves.
  let emailSent = true
  if (dateChanged) {
    const result = await sendMeetingDateChangedEmail(meetingId, meeting.date)
    emailSent = result.ok
    if (!result.ok) {
      console.error('Meeting date changed but the email failed for', meetingId, ':', result.error)
    }
  }

  return NextResponse.json({ ok: true, dateChanged, emailSent })
}

/**
 * DELETE /api/meetings/[id]
 * Permanently remove a meeting. Admin only.
 *
 * Dependent rows (RSVPs, ratings, questions, poll responses) cascade via the
 * schema's `on delete cascade`, so this removes them too — which is why the UI
 * confirms and names the RSVP count first.
 *
 * Completed meetings are refused: they're the club's record of what it read.
 * Undoing a past meeting is cancellation territory (#182), not deletion.
 */
export async function DELETE(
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
    console.error('Read failed in meetings/[id]:', readError)
    return databaseUnavailable('admin')
  }
  if (!meeting) {
    return NextResponse.json({ error: 'Meeting not found', code: ERROR_CODES.meetingNotFound }, { status: 404 })
  }

  // A meeting that has already happened is the club's record; deleting it would
  // cascade its ratings away. Undoing a past meeting is cancellation territory
  // (#181/#182), not deletion.
  if (isPastMeeting(meeting, await getClubToday())) {
    return NextResponse.json(
      { error: 'This meeting has already happened and is part of the club\'s record, so it can\'t be deleted.', code: ERROR_CODES.meetingInPast },
      { status: 409 }
    )
  }

  const { error: deleteError } = await supabaseAdmin
    .from('meetings')
    .delete()
    .eq('id', meetingId)

  if (deleteError) {
    console.error('Error deleting meeting', meetingId, ':', deleteError)
    return NextResponse.json({ error: 'The meeting wasn\'t deleted.' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
