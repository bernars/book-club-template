import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'
import { resolveFinishedDate } from '@/lib/data-server'

/**
 * PATCH /api/shelf/entries/[id]
 * Updates a shelf entry. The signed-in member must own the entry.
 * Body: { state?, rating_tier?, personal_note?, is_visible_to_club?, finished_date? }
 *
 * finished_date behaviour:
 *   - Explicit string value → use it as-is (user manually set a date)
 *   - Omitted and state is being set to 'read' for the first time → auto-computed
 *     (past club meeting date if one exists, otherwise today)
 *   - Omitted and state is not 'read' or entry already has a date → not changed
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: entryId } = await params
  const body = await request.json().catch(() => ({}))
  const { state, rating_tier, personal_note, is_visible_to_club, finished_date } = body as {
    state?: string
    rating_tier?: number | null
    personal_note?: string | null
    is_visible_to_club?: boolean
    finished_date?: string | null
  }

  // Verify ownership and fetch book_id + existing finished_date before updating
  const { data: entry, error: fetchError } = await supabaseAdmin
    .from('shelf_entries')
    .select('id, member_id, book_id, finished_date')
    .eq('id', entryId)
    .maybeSingle()

  // A failed read isn't a missing entry (#245).
  if (fetchError) {
    console.error('Read failed in shelf/entries/[id]:', fetchError)
    return databaseUnavailable('member')
  }
  if (!entry) {
    return NextResponse.json({ error: 'Entry not found', code: ERROR_CODES.shelfEntryNotFound }, { status: 404 })
  }
  if (entry.member_id !== memberId) {
    return NextResponse.json({ error: 'You can only edit your own shelf' }, { status: 403 })
  }

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (state !== undefined) updates.state = state
  if (rating_tier !== undefined) updates.rating_tier = rating_tier ?? null
  if (personal_note !== undefined) updates.personal_note = personal_note?.trim() || null
  if (is_visible_to_club !== undefined) updates.is_visible_to_club = is_visible_to_club

  // Set finished_date when transitioning to 'read'
  if (finished_date !== undefined) {
    // User explicitly provided a date (or null to clear)
    updates.finished_date = finished_date
  } else if (state === 'read' && !entry.finished_date) {
    // Auto-compute: use past meeting date if one exists, otherwise today
    updates.finished_date = await resolveFinishedDate(entry.book_id)
  }

  const { data, error } = await supabaseAdmin
    .from('shelf_entries')
    .update(updates)
    .eq('id', entryId)
    .select('*, book:books(*)')
    .single()

  if (error) {
    console.error('Error updating shelf entry:', error)
    return NextResponse.json({ error: 'Failed to update shelf entry' }, { status: 500 })
  }

  return NextResponse.json({ entry: data })
}

/**
 * DELETE /api/shelf/entries/[id]
 * Removes a book from the shelf. The signed-in member must own the entry.
 * Takes no body.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: entryId } = await params

  // Verify ownership before deleting
  const { data: entry, error: fetchError } = await supabaseAdmin
    .from('shelf_entries')
    .select('id, member_id')
    .eq('id', entryId)
    .maybeSingle()

  // A failed read isn't a missing entry (#245).
  if (fetchError) {
    console.error('Read failed in shelf/entries/[id]:', fetchError)
    return databaseUnavailable('member')
  }
  if (!entry) {
    return NextResponse.json({ error: 'Entry not found', code: ERROR_CODES.shelfEntryNotFound }, { status: 404 })
  }
  if (entry.member_id !== memberId) {
    return NextResponse.json({ error: 'You can only remove books from your own shelf' }, { status: 403 })
  }

  const { error } = await supabaseAdmin
    .from('shelf_entries')
    .delete()
    .eq('id', entryId)

  if (error) {
    console.error('Error deleting shelf entry:', error)
    return NextResponse.json({ error: 'Failed to remove book from shelf' }, { status: 500 })
  }

  return NextResponse.json({ deleted: true })
}
