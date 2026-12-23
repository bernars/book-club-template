import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'

/**
 * POST /api/shelf/entries/[id]/tags
 * Adds a tag to a shelf entry. The signed-in member must own both.
 * Body: { tagId }
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: shelfEntryId } = await params
  const body = await request.json().catch(() => ({}))
  const { tagId } = body as { tagId?: string }

  if (!tagId) {
    return NextResponse.json({ error: 'tagId is required' }, { status: 400 })
  }

  // Verify the shelf entry belongs to the member
  const { data: entry, error: entryError } = await supabaseAdmin
    .from('shelf_entries')
    .select('id')
    .eq('id', shelfEntryId)
    .eq('member_id', memberId)
    .maybeSingle()

  // A failed read isn't a missing entry (#245).
  if (entryError) {
    console.error('Read failed in shelf/entries/[id]/tags:', entryError)
    return databaseUnavailable('member')
  }
  if (!entry) {
    return NextResponse.json({ error: 'Shelf entry not found', code: ERROR_CODES.shelfEntryNotFound }, { status: 404 })
  }

  // Verify the tag belongs to the member
  const { data: tag, error: tagError } = await supabaseAdmin
    .from('tags')
    .select('id')
    .eq('id', tagId)
    .eq('member_id', memberId)
    .maybeSingle()

  // A failed read isn't a missing tag (#245).
  if (tagError) {
    console.error('Read failed in shelf/entries/[id]/tags:', tagError)
    return databaseUnavailable('member')
  }
  if (!tag) {
    return NextResponse.json({ error: 'Tag not found', code: ERROR_CODES.tagNotFound }, { status: 404 })
  }

  const { error } = await supabaseAdmin
    .from('shelf_entry_tags')
    .insert({ shelf_entry_id: shelfEntryId, tag_id: tagId })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
