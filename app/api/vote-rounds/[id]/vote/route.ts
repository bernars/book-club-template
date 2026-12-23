import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'
import { isVoteRoundExpired } from '@/lib/utils'
import type { VoteRound } from '@/lib/types'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  // The voter is the signed-in member, never an id from the body: otherwise
  // anyone could cast or overwrite another member's ballot (#227).
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: roundId } = await params
  const body = await request.json().catch(() => ({}))
  const { rank1, rank2, rank3 } = body
  if (!rank1) {
    return NextResponse.json({ error: 'At least one ranking is required' }, { status: 400 })
  }

  // The deadline has to be enforced here, not just by hiding the ballot. A tab
  // opened before the close date can still submit after it, and nothing stops a
  // direct POST. Votes arriving late would otherwise be counted at close (#129).
  const { data: round, error: roundError } = await supabaseAdmin
    .from('vote_rounds')
    .select('*')
    .eq('id', roundId)
    .maybeSingle()

  // A failed read isn't a missing round (#245).
  if (roundError) {
    console.error('Read failed in vote-rounds/[id]/vote:', roundError)
    return databaseUnavailable('member')
  }
  if (!round) {
    return NextResponse.json({ error: 'Vote round not found', code: ERROR_CODES.voteRoundNotFound }, { status: 404 })
  }

  const typedRound = round as VoteRound
  if (typedRound.status !== 'voting' && typedRound.status !== 'extended') {
    return NextResponse.json({ error: 'Voting is closed for this round.', code: ERROR_CODES.votingClosed }, { status: 409 })
  }
  if (isVoteRoundExpired(typedRound)) {
    return NextResponse.json({ error: 'Voting has closed for this round.', code: ERROR_CODES.votingClosed }, { status: 409 })
  }

  const { data: vote, error } = await supabaseAdmin
    .from('ranked_votes')
    .upsert(
      {
        round_id: roundId,
        member_id: memberId,
        rank_1_book_id: rank1,
        rank_2_book_id: rank2 ?? null,
        rank_3_book_id: rank3 ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'round_id,member_id' }
    )
    .select()
    .single()

  if (error) {
    console.error('Error submitting ranked vote:', error)
    return NextResponse.json({ error: 'Failed to submit vote' }, { status: 500 })
  }

  return NextResponse.json({ vote })
}
