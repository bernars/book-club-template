import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'
import { isQuestionsClosed } from '@/lib/utils'
import { getClubToday } from '@/lib/data-server'

/**
 * POST /api/questions/[id]/upvote
 * Toggles the signed-in member's upvote on a question.
 * Returns: { upvoted: boolean, upvote_count: number }
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: questionId } = await params

  // Fetch question + meeting date
  const { data: question, error: fetchError } = await supabaseAdmin
    .from('discussion_questions')
    .select('id, asked_by, meeting:meetings(date)')
    .eq('id', questionId)
    .maybeSingle()

  // A failed read isn't a missing question (#245).
  if (fetchError) {
    console.error('Read failed in questions/[id]/upvote:', fetchError)
    return databaseUnavailable('member')
  }
  if (!question) {
    return NextResponse.json({ error: 'Question not found', code: ERROR_CODES.questionNotFound }, { status: 404 })
  }

  if (question.asked_by === memberId) {
    return NextResponse.json({ error: 'You cannot upvote your own question' }, { status: 400 })
  }

  const meetingRaw = question.meeting as unknown as { date: string } | { date: string }[] | null
  const meetingDate = Array.isArray(meetingRaw) ? meetingRaw[0]?.date : meetingRaw?.date
  if (!meetingDate || isQuestionsClosed(meetingDate, await getClubToday())) {
    return NextResponse.json({ error: 'Question window has closed for this meeting', code: ERROR_CODES.questionWindowClosed }, { status: 400 })
  }

  // Check for existing upvote
  const { data: existing } = await supabaseAdmin
    .from('question_upvotes')
    .select('id')
    .eq('question_id', questionId)
    .eq('member_id', memberId)
    .maybeSingle()

  if (existing) {
    const { error: deleteError } = await supabaseAdmin
      .from('question_upvotes')
      .delete()
      .eq('id', existing.id)

    if (deleteError) {
      console.error('Error removing upvote:', deleteError)
      return NextResponse.json({ error: 'Failed to remove upvote' }, { status: 500 })
    }
  } else {
    const { error: insertError } = await supabaseAdmin
      .from('question_upvotes')
      .insert({ question_id: questionId, member_id: memberId })

    if (insertError) {
      console.error('Error adding upvote:', insertError)
      return NextResponse.json({ error: 'Failed to add upvote' }, { status: 500 })
    }
  }

  // Return fresh count. It's read after the upvote is saved, so a failed count
  // isn't a failed upvote: send no count and let the page adjust its own (#245).
  const { count, error: countError } = await supabaseAdmin
    .from('question_upvotes')
    .select('*', { count: 'exact', head: true })
    .eq('question_id', questionId)
  if (countError) console.error('Error counting upvotes:', countError)

  return NextResponse.json({ upvoted: !existing, upvote_count: countError ? null : (count ?? 0) })
}
