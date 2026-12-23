import { NextResponse } from 'next/server'
import { requireAdmin, requireMember } from '@/lib/route-auth'
import { testEmailSetup } from '@/lib/email-setup'

/**
 * POST /api/admin/setup/email/test
 * Sends the organizer a test email with the key they pasted, or the saved one.
 * Body: { apiKey? }. Answers 200 with what Resend said, whether or not it sent.
 */
export async function POST(request: Request) {
  const denied = await requireAdmin()
  if (denied) return denied
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied

  const body = await request.json().catch(() => null)
  const pasted = typeof body?.apiKey === 'string' ? body.apiKey.trim() : ''

  // Goes to the person asking, never an address from the request.
  const to = caller.member.email
  const { outcome, from, error } = await testEmailSetup(pasted || null, to)
  if (error) return NextResponse.json({ error }, { status: 500 })
  return NextResponse.json({ outcome, to, from })
}
