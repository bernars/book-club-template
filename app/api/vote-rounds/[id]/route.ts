import { NextResponse } from 'next/server'
import { updateVoteRoundCloseDate } from '@/lib/data-server'
import { requireAdmin } from '@/lib/route-auth'

/**
 * PATCH /api/vote-rounds/[id]
 *
 * Changes an active round's close date. The future-date rule is enforced here,
 * not just in the UI, so it can't be bypassed by calling the API directly.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: roundId } = await params

  let body: { voteClosesAt?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { voteClosesAt } = body
  if (typeof voteClosesAt !== 'string' || !voteClosesAt) {
    return NextResponse.json({ error: 'voteClosesAt is required' }, { status: 400 })
  }

  const result = await updateVoteRoundCloseDate(roundId, voteClosesAt)
  if (!result.ok) {
    // Validation failures are the caller's fault; anything else is ours.
    const status = result.error === 'Round not found' ? 404
      : result.error === 'Invalid date'
        || result.error === 'Close date must be in the future'
        || result.error === 'Only an active round can have its close date changed'
        ? 400
        : 500
    return NextResponse.json({ error: result.error ?? 'Failed to update close date' }, { status })
  }

  return NextResponse.json({ updated: true, closesAt: new Date(voteClosesAt).toISOString() })
}
