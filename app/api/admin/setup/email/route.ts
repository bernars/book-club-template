import { NextResponse } from 'next/server'
import { databaseUnavailable, requireAdmin, requireMember } from '@/lib/route-auth'
import { getEmailSetup, parseDomain, saveDomain } from '@/lib/email-setup'

/** GET /api/admin/setup/email: how far email setup has got. Never includes the key. */
export async function GET() {
  const denied = await requireAdmin()
  if (denied) return denied
  const { setup, error } = await getEmailSetup()
  if (error) return databaseUnavailable('admin')
  return NextResponse.json(setup)
}

/** PUT /api/admin/setup/email: save the club's domain. Body: { domain } */
export async function PUT(request: Request) {
  const denied = await requireAdmin()
  if (denied) return denied
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied

  const body = await request.json().catch(() => null)
  const domain = typeof body?.domain === 'string' ? parseDomain(body.domain) : null
  if (!domain) return NextResponse.json({ error: 'Not a domain', code: 'invalid_domain' }, { status: 400 })

  const { error } = await saveDomain(domain, caller.member.email)
  if (error) return NextResponse.json({ error }, { status: 500 })
  const { setup, error: readError } = await getEmailSetup()
  if (readError) return databaseUnavailable('admin')
  return NextResponse.json(setup)
}
