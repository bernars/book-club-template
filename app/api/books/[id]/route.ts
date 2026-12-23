import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireMember } from '@/lib/route-auth'

/**
 * PATCH /api/books/[id]
 * Updates editable book details (description, is_nonfiction).
 * Any signed-in member can help fill in book info. Signing in is required:
 * without it, anyone with a book's id could edit or archive it (#227).
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied

  const { id } = await params
  const body = await request.json()

  // Whitelist: only allow updating these editable fields
  const updates: Record<string, unknown> = {}
  if ('description' in body) updates.description = body.description ?? null
  if ('is_nonfiction' in body) updates.is_nonfiction = Boolean(body.is_nonfiction)
  if ('cover_url' in body) updates.cover_url = body.cover_url ?? null
  if ('suggestion_note' in body) updates.suggestion_note = body.suggestion_note ?? null
  if ('source' in body) updates.source = body.source ?? null
  if ('archived' in body) updates.archived = Boolean(body.archived)

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 })
  }

  const { error } = await supabaseAdmin
    .from('books')
    .update(updates)
    .eq('id', id)

  if (error) {
    console.error('Error updating book:', error)
    return NextResponse.json({ error: 'Failed to update book' }, { status: 500 })
  }

  return NextResponse.json({ updated: true })
}
