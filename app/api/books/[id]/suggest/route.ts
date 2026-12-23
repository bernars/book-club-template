import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireMember } from '@/lib/route-auth'
import { ERROR_CODES } from '@/lib/shared-messages'

/**
 * POST /api/books/[id]/suggest
 *
 * Brings an existing book into the club suggestion pool:
 * un-archives it as this member's suggestion, and records the member's
 * interest. Uses supabaseAdmin for both writes — books is
 * admin-controlled, and doing both server-side avoids a partial-failure window
 * where the book is un-archived but no interest row is recorded.
 *
 * Body: { alreadyRead?: boolean }. The suggesting member comes from the session.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const { id: bookId } = await params
  const body = await request.json().catch(() => ({}))
  const { alreadyRead } = body as { alreadyRead?: boolean }

  // Fetch current book state to preserve suggested_by if already set
  const { data: book, error: fetchError } = await supabaseAdmin
    .from('books')
    .select('id, archived, suggested_by')
    .eq('id', bookId)
    .single()

  // A failed read isn't a missing book (#245).
  if (fetchError) {
    console.error('Error fetching book for suggest:', fetchError)
    return databaseUnavailable('member')
  }
  if (!book) {
    return NextResponse.json({ error: 'Book not found' }, { status: 404 })
  }

  // An archived book isn't anyone's suggestion, so it comes back as this
  // member's, dated now: the pool reads created_at as the suggestion date, and
  // an old one would leave the book hidden under the recency filter (#233).
  // A book already in the pool keeps its suggester and date.
  const { error: bookError } = await supabaseAdmin
    .from('books')
    .update({
      archived: false,
      ...(book.archived
        ? { suggested_by: memberId, suggestion_note: null, created_at: new Date().toISOString() }
        : {}),
    })
    .eq('id', bookId)

  if (bookError) {
    console.error('Error suggesting book:', bookError)
    return NextResponse.json({ error: 'Failed to add book to suggestions' }, { status: 500 })
  }

  // Record interest — done server-side to avoid partial failure on client
  const { error: interestError } = await supabaseAdmin
    .from('book_interests')
    .upsert(
      {
        book_id: bookId,
        member_id: memberId,
        is_interested: true,
        already_read: alreadyRead ?? false,
      },
      { onConflict: 'book_id,member_id' }
    )

  if (interestError) {
    console.error('Error recording interest after suggest:', interestError)
    // Book is now un-archived but interest row failed — surface the error
    // so the user can retry rather than seeing a false success.
    return NextResponse.json(
      { error: 'Book added to suggestions but your interest wasn\'t recorded. Please try again.', code: ERROR_CODES.suggestedWithoutInterest },
      { status: 500 }
    )
  }

  return NextResponse.json({ suggested: true })
}
