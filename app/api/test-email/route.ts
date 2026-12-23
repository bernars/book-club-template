import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/route-auth'
import { bareDomain } from '@/lib/utils'
import { EMAIL_NOT_SET_UP, getEmailSender } from '@/lib/email-config'
import { isKeyKeptInVercel, recordTestEmail, sendTestEmail } from '@/lib/email-setup'

/** `reason` says why a test wasn't sent; components/TestEmailResult.tsx has the wording for each. */
export async function POST() {
  const denied = await requireAdmin()
  if (denied) return denied

  const sender = await getEmailSender()
  if (!sender) return NextResponse.json({ error: EMAIL_NOT_SET_UP, reason: 'not_set_up' }, { status: 500 })

  const adminEmail = sender.alertTo
  if (!adminEmail) {
    return NextResponse.json(
      { error: 'RESEND_ADMIN_EMAIL is not configured', reason: 'no_address' },
      { status: 500 }
    )
  }

  const outcome = await sendTestEmail(sender, adminEmail)
  if (outcome !== 'sent') {
    return NextResponse.json(
      {
        error: 'Email send failed',
        reason: outcome,
        domain: bareDomain(sender.envelope.from),
        ...(outcome === 'key_rejected' && { keyInVercel: await isKeyKeptInVercel() }),
      },
      { status: 500 }
    )
  }

  // The email went out either way. If the date isn't saved, Setup checks will
  // ask for another test next time.
  const testedAt = new Date().toISOString()
  await recordTestEmail(testedAt)

  return NextResponse.json({ sent: true, to: adminEmail, testedAt })
}
