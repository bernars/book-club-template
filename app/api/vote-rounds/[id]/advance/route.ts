import { NextResponse } from 'next/server'
import { advanceVoteRoundToVoting } from '@/lib/data-server'
import { requireAdmin } from '@/lib/route-auth'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: roundId } = await params
  const result = await advanceVoteRoundToVoting(roundId)
  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? 'Failed to advance vote round' }, { status: 500 })
  }
  return NextResponse.json({ advanced: true })
}
