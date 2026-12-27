import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'
import { isQuestionsClosed } from '@/lib/utils'
import { getClubToday } from '@/lib/data-server'

/**
 * POST /api/meetings/[id]/questions
 * Adds a discussion question for a meeting's book.
 * Body: { questionText }. The asking member comes from the session.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: meetingId } = await params
  const body = await request.json().catch(() => ({}))
  const { questionText } = body

  if (!questionText || !questionText.trim()) {
    return NextResponse.json({ error: 'questionText is required' }, { status: 400 })
  }

  // Look up the meeting to check its date
  const { data: meeting, error: meetingError } = await supabaseAdmin
    .from('meetings')
    .select('id, date')
    .eq('id', meetingId)
    .maybeSingle()

  // A failed read isn't a missing meeting (#245).
  if (meetingError) {
    console.error('Read failed in meetings/[id]/questions:', meetingError)
    return databaseUnavailable('member')
  }
  if (!meeting) {
    return NextResponse.json({ error: 'Meeting not found', code: ERROR_CODES.meetingNotFound }, { status: 404 })
  }

  if (isQuestionsClosed(meeting.date as string, await getClubToday())) {
    return NextResponse.json({ error: 'Question window has closed for this meeting', code: ERROR_CODES.questionWindowClosed }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('discussion_questions')
    .insert({
      meeting_id: meetingId,
      question_text: questionText.trim(),
      asked_by: memberId,
    })
    .select('id, meeting_id, question_text, asked_by, created_at')
    .single()

  if (error) {
    console.error('Error inserting discussion question:', error)
    return NextResponse.json({ error: 'Failed to add question' }, { status: 500 })
  }

  return NextResponse.json({ question: data })
}
