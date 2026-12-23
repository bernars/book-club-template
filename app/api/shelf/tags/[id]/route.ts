import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'

/**
 * PATCH /api/shelf/tags/[id]
 * Updates a tag's name and/or visibility. Rename propagates to all shelf entries.
 * The signed-in member must own the tag.
 * Body: { name?, isPublic? }
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const { name, isPublic } = body as {
    name?: string
    isPublic?: boolean
  }

  // Verify ownership before updating
  const { data: existing, error: existingError } = await supabaseAdmin
    .from('tags')
    .select('id')
    .eq('id', id)
    .eq('member_id', memberId)
    .maybeSingle()

  // A failed read isn't a missing existing (#245).
  if (existingError) {
    console.error('Read failed in shelf/tags/[id]:', existingError)
    return databaseUnavailable('member')
  }
  if (!existing) {
    return NextResponse.json({ error: 'Tag not found', code: ERROR_CODES.tagNotFound }, { status: 404 })
  }

  const updates: Record<string, unknown> = {}
  if (name !== undefined) updates.name = name.trim()
  if (isPublic !== undefined) updates.is_public = isPublic

  const { error } = await supabaseAdmin
    .from('tags')
    .update(updates)
    .eq('id', id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}

/**
 * DELETE /api/shelf/tags/[id]
 * Deletes a tag. Cascades to remove all shelf_entry_tags entries.
 * The signed-in member must own the tag. Takes no body.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id } = await params

  // Verify ownership before deleting
  const { data: existing, error: existingError } = await supabaseAdmin
    .from('tags')
    .select('id')
    .eq('id', id)
    .eq('member_id', memberId)
    .maybeSingle()

  // A failed read isn't a missing existing (#245).
  if (existingError) {
    console.error('Read failed in shelf/tags/[id]:', existingError)
    return databaseUnavailable('member')
  }
  if (!existing) {
    return NextResponse.json({ error: 'Tag not found', code: ERROR_CODES.tagNotFound }, { status: 404 })
  }

  const { error } = await supabaseAdmin
    .from('tags')
    .delete()
    .eq('id', id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
