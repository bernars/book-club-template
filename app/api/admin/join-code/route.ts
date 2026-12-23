import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireAdmin } from '@/lib/route-auth'

/**
 * GET /api/admin/join-code
 * The club's join code, used to build the shareable join link. Admin only —
 * this is what gates the public /api/join endpoint, so it isn't exposed to
 * members.
 */
export async function GET() {
  const denied = await requireAdmin()
  if (denied) return denied
  const { data, error } = await supabaseAdmin.from('club_settings').select('join_code').maybeSingle()
  // A failed read isn't "no code yet": the panel would show no invite link (#245).
  if (error) {
    console.error('Read failed in admin/join-code:', error)
    return databaseUnavailable('admin')
  }
  return NextResponse.json({ code: data?.join_code ?? null })
}
