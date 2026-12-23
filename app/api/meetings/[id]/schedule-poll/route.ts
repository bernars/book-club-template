import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isAdminGranted } from '@/lib/admin-auth'
import { MemberLookupError } from '@/lib/member-lookup-error'
import { databaseUnavailable, requireAdmin } from '@/lib/route-auth'
import { getRequestMember } from '@/lib/member-auth'

/**
 * GET /api/meetings/[id]/schedule-poll
 * The open poll for a meeting, with responses. Admin only.
 *
 * Exists so the admin panel doesn't read poll state through the member browser
 * client: admin auth is a cookie, not a Supabase session, so RLS would answer
 * for whichever member happened to be signed in — or nobody, silently
 * reporting "no open poll" and inviting a duplicate (#139).
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: meetingId } = await params

  const { data, error } = await supabaseAdmin
    .from('schedule_polls')
    .select('*, responses:schedule_poll_responses(*, member:members(*))')
    .eq('meeting_id', meetingId)
    .eq('is_open', true)
    .maybeSingle()

  if (error) {
    console.error('Error fetching schedule poll:', error)
    return NextResponse.json({ error: 'Failed to fetch poll' }, { status: 500 })
  }

  return NextResponse.json({ poll: data ?? null })
}

/**
 * POST /api/meetings/[id]/schedule-poll
 * Create a date poll for a meeting. Admin only.
 * Closes any existing open poll first.
 * Body: { proposedDates: string[] }
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: meetingId } = await params
  const body = await request.json()
  const { proposedDates } = body

  if (!Array.isArray(proposedDates) || proposedDates.filter(Boolean).length < 2) {
    return NextResponse.json({ error: 'At least 2 proposed dates are required' }, { status: 400 })
  }

  // Close any existing open poll for this meeting
  await supabaseAdmin
    .from('schedule_polls')
    .update({ is_open: false })
    .eq('meeting_id', meetingId)

  const { error } = await supabaseAdmin
    .from('schedule_polls')
    .insert({ meeting_id: meetingId, proposed_dates: proposedDates.filter(Boolean) })

  if (error) {
    console.error('Error creating schedule poll:', error)
    return NextResponse.json({ error: 'Failed to create schedule poll' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}

/**
 * PATCH /api/meetings/[id]/schedule-poll
 * Close the open poll for a meeting.
 *
 * Allowed for the admin or the meeting's host: when the host sets the date
 * directly, the open poll is superseded and closing it is part of that action.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: meetingId } = await params

  try {
    if (!(await isAdminGranted())) {
      const { data: meeting } = await supabaseAdmin
        .from('meetings')
        .select('host_id')
        .eq('id', meetingId)
        .maybeSingle()

      const member = await getRequestMember()
      if (!meeting || !member || meeting.host_id !== member.id) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
      }
    }
  } catch (error) {
    if (error instanceof MemberLookupError) return databaseUnavailable()
    throw error
  }

  const { error } = await supabaseAdmin
    .from('schedule_polls')
    .update({ is_open: false })
    .eq('meeting_id', meetingId)
    .eq('is_open', true)

  if (error) {
    console.error('Error closing schedule poll:', error)
    return NextResponse.json({ error: 'Failed to close poll' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
