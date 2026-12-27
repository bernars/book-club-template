import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireAdmin, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'
import { isQuestionsClosed } from '@/lib/utils'
import { getClubToday } from '@/lib/data-server'

/**
 * PATCH /api/questions/[id]
 * Edit a question's text. Only the original author may edit, identified by
 * their session.
 * Body: { questionText }
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: questionId } = await params
  const body = await request.json().catch(() => ({}))
  const { questionText } = body

  if (!questionText || !questionText.trim()) {
    return NextResponse.json({ error: 'questionText is required' }, { status: 400 })
  }

  // Fetch question + meeting date in one query
  const { data: question, error: fetchError } = await supabaseAdmin
    .from('discussion_questions')
    .select('id, asked_by, meeting:meetings(date)')
    .eq('id', questionId)
    .maybeSingle()

  // A failed read isn't a missing question (#245).
  if (fetchError) {
    console.error('Read failed in questions/[id]:', fetchError)
    return databaseUnavailable('member')
  }
  if (!question) {
    return NextResponse.json({ error: 'Question not found', code: ERROR_CODES.questionNotFound }, { status: 404 })
  }

  if (question.asked_by !== memberId) {
    return NextResponse.json({ error: 'Only the author may edit this question' }, { status: 403 })
  }

  const meetingRaw = question.meeting as unknown as { date: string } | { date: string }[] | null
  const meetingDate = Array.isArray(meetingRaw) ? meetingRaw[0]?.date : meetingRaw?.date
  if (!meetingDate || isQuestionsClosed(meetingDate, await getClubToday())) {
    return NextResponse.json({ error: 'Question window has closed for this meeting', code: ERROR_CODES.questionWindowClosed }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('discussion_questions')
    .update({ question_text: questionText.trim() })
    .eq('id', questionId)
    .select('id, meeting_id, question_text, asked_by, created_at')
    .single()

  if (error) {
    console.error('Error updating discussion question:', error)
    return NextResponse.json({ error: 'Failed to update question' }, { status: 500 })
  }

  return NextResponse.json({ question: data })
}

/**
 * DELETE /api/questions/[id]
 * Admin-only. Removes a question (upvotes cascade).
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: questionId } = await params

  const { error } = await supabaseAdmin
    .from('discussion_questions')
    .delete()
    .eq('id', questionId)

  if (error) {
    console.error('Error deleting discussion question:', error)
    return NextResponse.json({ error: 'Failed to delete question' }, { status: 500 })
  }

  return NextResponse.json({ deleted: true })
}
