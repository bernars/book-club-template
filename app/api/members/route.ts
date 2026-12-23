import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireAdmin } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'

/**
 * GET /api/members
 * Fetch active members. Admin only.
 */
export async function GET(request: Request) {
  const denied = await requireAdmin()
  if (denied) return denied

  // Active-only by default, since every other caller wants the current club.
  // The Members tab asks for everyone (includeInactive) so it can offer removed
  // people back, and asks for pending to show join requests awaiting approval.
  const params = new URL(request.url).searchParams
  const pendingOnly = params.get('pending') === 'true'
  const includeInactive = params.get('includeInactive') === 'true'

  let query = supabaseAdmin.from('members').select('*').order('name')
  if (pendingOnly) {
    query = query.eq('pending_approval', true)
  } else if (includeInactive) {
    // Active and removed, but not people still waiting to join.
    query = query.eq('pending_approval', false)
  } else {
    query = query.eq('is_active', true)
  }

  const { data, error } = await query

  if (error) {
    console.error('Error fetching members:', error)
    return NextResponse.json({ error: 'Failed to fetch members' }, { status: 500 })
  }

  return NextResponse.json(data)
}

/**
 * POST /api/members
 * Add someone to the club. Admin only.
 * Body: { name, email }
 *
 * The email is how they sign in, so it's stored lowercased and must be unique.
 */
export async function POST(request: Request) {
  const denied = await requireAdmin()
  if (denied) return denied

  const body = await request.json().catch(() => null)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''

  if (!name || !email) {
    return NextResponse.json({ error: 'name and email are required' }, { status: 400 })
  }

  const { data: existing } = await supabaseAdmin
    .from('members')
    .select('id, is_active, name')
    .eq('email', email)
    .maybeSingle()

  if (existing) {
    return NextResponse.json(
      {
        error: existing.is_active
          ? 'Someone in the club already uses that email address.'
          : 'That email belongs to a removed member. Add them back instead of creating a new one.',
        // The admin's screen names who it is (#247). Admin-only route, and
        // admins already see every member's name.
        code: existing.is_active ? ERROR_CODES.memberEmailInUse : ERROR_CODES.memberEmailRemoved,
        memberName: existing.name,
      },
      { status: 409 }
    )
  }

  const { data, error } = await supabaseAdmin
    .from('members')
    .insert({ name, email, is_active: true })
    .select()
    .single()

  if (error) {
    console.error('Error adding member:', error)
    return NextResponse.json({ error: 'Failed to add member' }, { status: 500 })
  }

  return NextResponse.json(data)
}
