import { NextResponse } from 'next/server'
import { databaseUnavailable, requireAdmin } from '@/lib/route-auth'
import { getEmailSetup } from '@/lib/email-setup'
import { completeSetup } from '@/lib/data-server'

/**
 * POST /api/admin/setup/complete
 * The setup wizard's Finish step (#216). Admin only.
 *
 * Creates the upcoming meetings and records that setup is finished, so the
 * wizard stops opening. On failure nothing is marked finished and the wizard
 * can retry; see completeSetup.
 */
export async function POST() {
  const denied = await requireAdmin()
  if (denied) return denied

  // Members can't sign in until the app can email them a link (#106).
  const { setup, error: emailError } = await getEmailSetup()
  if (emailError) return databaseUnavailable('admin')
  if (!setup?.ready) return NextResponse.json({ error: 'No test email has gone out yet' }, { status: 409 })

  const { error, completedAt } = await completeSetup()
  if (error) {
    return NextResponse.json({ error: 'Setup was not finished' }, { status: 500 })
  }
  return NextResponse.json({ setup_completed_at: completedAt })
}
