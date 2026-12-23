import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireAdmin } from '@/lib/route-auth'

/**
 * POST /api/vote-rounds/[id]/cancel
 *
 * Cancels a stranded vote round without running RCV or assigning a winner.
 * Use when a round got stuck in suggesting/voting/extended and needs to be
 * cleared without side effects.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: roundId } = await params

  const { error } = await supabaseAdmin
    .from('vote_rounds')
    .update({ status: 'cancelled' })
    .eq('id', roundId)
    .in('status', ['suggesting', 'voting', 'extended'])

  if (error) {
    console.error('Error cancelling vote round:', error)
    return NextResponse.json({ error: 'Failed to cancel vote round' }, { status: 500 })
  }

  return NextResponse.json({ cancelled: true })
}
