import { NextResponse } from 'next/server'
import { closeVoteRound, sendVoteEmailDirect } from '@/lib/data-server'
import { requireAdmin } from '@/lib/route-auth'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: roundId } = await params
  const winnerBookId = await closeVoteRound(roundId)

  if (winnerBookId === null) {
    return NextResponse.json({ error: 'Failed to close vote round' }, { status: 500 })
  }

  // Announce the winner, mirroring the cron close path. `ok` covers both a fresh
  // send and a skip (already sent) — either way the club has been notified. Only
  // a hard failure (ok: false) leaves the announcement unsent; report that back
  // so the admin UI can offer a retry rather than silently stranding the email.
  const emailResult = await sendVoteEmailDirect(roundId, 'winner')
  if (!emailResult.ok) {
    console.error('Vote closed but winner email failed for round', roundId, ':', emailResult.error)
  }

  return NextResponse.json({ winnerBookId, emailSent: emailResult.ok })
}
