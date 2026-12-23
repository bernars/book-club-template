import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'

/**
 * DELETE /api/shelf/entries/[id]/tags/[tagId]
 * Removes a tag from a shelf entry. The signed-in member must own the entry.
 * Takes no body.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; tagId: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: shelfEntryId, tagId } = await params

  // Verify the shelf entry belongs to the member
  const { data: entry, error: entryError } = await supabaseAdmin
    .from('shelf_entries')
    .select('id')
    .eq('id', shelfEntryId)
    .eq('member_id', memberId)
    .maybeSingle()

  // A failed read isn't a missing entry (#245).
  if (entryError) {
    console.error('Read failed in shelf/entries/[id]/tags/[tagId]:', entryError)
    return databaseUnavailable('member')
  }
  if (!entry) {
    return NextResponse.json({ error: 'Shelf entry not found', code: ERROR_CODES.shelfEntryNotFound }, { status: 404 })
  }

  const { error } = await supabaseAdmin
    .from('shelf_entry_tags')
    .delete()
    .eq('shelf_entry_id', shelfEntryId)
    .eq('tag_id', tagId)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
