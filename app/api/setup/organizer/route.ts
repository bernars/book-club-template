import { NextResponse } from 'next/server'
import { getClubSettings } from '@/lib/data-server'
import { getWaitingOrganizer, saveOrganizer } from '@/lib/organizer'
import { databaseUnavailable } from '@/lib/route-auth'

/**
 * POST /api/setup/organizer
 * Public: the setup wizard's "Sign in as the organizer" step (#106).
 * Body: { email, name }
 *
 * Creates the club's first admin, but only while the club is waiting for its
 * organizer and only for the email in ORGANIZER_EMAIL. It doesn't sign anyone
 * in: that takes the link sent to that address.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const name = typeof body?.name === 'string' ? body.name.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
  if (!email || !name) return NextResponse.json({ error: 'Name and email are required' }, { status: 400 })

  const { setup_completed_at } = await getClubSettings()
  const organizer = await getWaitingOrganizer(setup_completed_at)
  if (!organizer) return NextResponse.json({ error: 'Setup is not open' }, { status: 409 })
  if (email !== organizer) return NextResponse.json({ error: "Not the organizer's email" }, { status: 403 })

  const { error } = await saveOrganizer(organizer, name)
  if (error) return databaseUnavailable()
  return NextResponse.json({ ok: true })
}
