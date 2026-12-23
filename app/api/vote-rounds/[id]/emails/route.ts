import { NextResponse } from 'next/server'
import { sendVoteEmailDirect } from '@/lib/data-server'
import { requireAdmin } from '@/lib/route-auth'
import type { VoteEmailType } from '@/lib/data-server'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdmin()
  if (denied) return denied

  const { id: roundId } = await params
  const body = await request.json()
  const emailType = body.emailType as VoteEmailType

  if (!emailType) {
    return NextResponse.json({ error: 'emailType is required' }, { status: 400 })
  }

  const result = await sendVoteEmailDirect(roundId, emailType)

  if (!result.ok) {
    const status = result.error === 'Round not found' ? 404 : 500
    return NextResponse.json({ error: result.error }, { status })
  }

  if ('skipped' in result) {
    return NextResponse.json({ skipped: true, reason: result.reason })
  }

  return NextResponse.json({ sent: true, recipients: result.recipients })
}
