import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'

/**
 * PATCH /api/meetings/[id]/host-notes
 * Save the host's optional food notes for a meeting.
 * Only the current host can do this, identified by their session.
 * Body: { notes }
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: meetingId } = await params
  const body = await request.json().catch(() => ({}))
  const { notes } = body

  const { data: meeting, error: meetingError } = await supabaseAdmin
    .from('meetings')
    .select('id, host_id')
    .eq('id', meetingId)
    .maybeSingle()

  // A failed read isn't a missing meeting (#245).
  if (meetingError) {
    console.error('Read failed in meetings/[id]/host-notes:', meetingError)
    return databaseUnavailable('member')
  }
  if (!meeting) {
    return NextResponse.json({ error: 'Meeting not found', code: ERROR_CODES.meetingNotFound }, { status: 404 })
  }

  if (meeting.host_id !== memberId) {
    return NextResponse.json({ error: 'Only the host can edit food notes', code: ERROR_CODES.notHost }, { status: 403 })
  }

  const trimmed = typeof notes === 'string' ? notes.trim() : ''

  const { error } = await supabaseAdmin
    .from('meetings')
    .update({ host_notes: trimmed || null })
    .eq('id', meetingId)

  if (error) {
    console.error('Error saving host notes:', error)
    return NextResponse.json({ error: 'Failed to save host notes' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
