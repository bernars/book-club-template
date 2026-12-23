import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { createVoteRound } from '@/lib/data-server'
import { databaseUnavailable, requireAdmin } from '@/lib/route-auth'
import type { VoteRound } from '@/lib/types'

/**
 * GET /api/vote-rounds
 * Returns the active vote round (status: suggesting/voting/extended) and its vote count.
 * Admin only. Returns { round: VoteRound | null, voteCount: number }.
 *
 * Deliberately does NOT apply the member-facing expiry guard: a round past its
 * close date but not yet closed is precisely what the admin needs to see so
 * they can close it (same reasoning as includeStranded in the vote cron).
 */
export async function GET() {
  const denied = await requireAdmin()
  if (denied) return denied

  const { data, error } = await supabaseAdmin
    .from('vote_rounds')
    .select(`*, nominations:vote_round_nominations(*, book:books(*)), target_meeting:meetings(id, date)`)
    .in('status', ['suggesting', 'voting', 'extended'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error('Error fetching active vote round:', error)
    return databaseUnavailable('admin')
  }

  if (!data) {
    return NextResponse.json({ round: null, voteCount: 0 })
  }

  const round = data as VoteRound

  const { count, error: countError } = await supabaseAdmin
    .from('ranked_votes')
    .select('*', { count: 'exact', head: true })
    .eq('round_id', round.id)

  // A failed count used to show 0 votes, which could lead an admin to close the
  // round thinking nobody had voted (#245).
  if (countError) {
    console.error('Error counting votes:', countError)
    return databaseUnavailable('admin')
  }

  return NextResponse.json({ round, voteCount: count ?? 0 })
}

export async function POST(request: Request) {
  const denied = await requireAdmin()
  if (denied) return denied

  const body = await request.json()
  const { targetMeetingId, voteOpensAt, voteClosesAt, suggestionOpensAt, suggestionClosesAt } = body

  if (!voteOpensAt || !voteClosesAt) {
    return NextResponse.json({ error: 'voteOpensAt and voteClosesAt are required' }, { status: 400 })
  }

  const round = await createVoteRound({
    targetMeetingId: targetMeetingId ?? null,
    voteOpensAt,
    voteClosesAt,
    suggestionOpensAt: suggestionOpensAt ?? null,
    suggestionClosesAt: suggestionClosesAt ?? null,
  })

  if (!round) {
    return NextResponse.json({ error: 'Failed to create vote round' }, { status: 500 })
  }

  return NextResponse.json({ round })
}
