import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireMember } from '@/lib/route-auth'

/**
 * POST /api/shelf/tags
 * Creates a new tag for the signed-in member.
 * Body: { name, isPublic }
 */
export async function POST(request: Request) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const body = await request.json().catch(() => ({}))
  const { name, isPublic } = body as {
    name?: string
    isPublic?: boolean
  }

  if (!name?.trim()) {
    return NextResponse.json({ error: 'name is required' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('tags')
    .insert({ member_id: memberId, name: name.trim(), is_public: isPublic })
    .select('id, member_id, name, is_public, created_at')
    .single()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ tag: data })
}
