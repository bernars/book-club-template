import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireMember } from '@/lib/route-auth'
import { resolveFinishedDate } from '@/lib/data-server'
import type { BookCandidate } from '@/app/api/books/lookup/route'
import { getOpenLibraryDescription } from '@/lib/open-library'

/**
 * POST /api/shelf/entries
 * Adds a book to the member's shelf, creating the book in the catalog if needed.
 * Body: { bookId, state, rating_tier?, personal_note?, is_visible_to_club?, finished_date? }
 *    OR { bookData: BookCandidate, state, rating_tier?, personal_note?, is_visible_to_club?, finished_date? }
 * The shelf's owner is the signed-in member, never the body (#227).
 * Pass bookId directly when the book already exists (e.g. a club book from Past Reads).
 *
 * finished_date behaviour when state is 'read':
 *   - Explicit finished_date in body → use it
 *   - Omitted + existing bookId → auto-computed (past meeting date or today)
 *   - Omitted + new book from bookData → today (no past meeting possible)
 */
export async function POST(request: Request) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const body = await request.json().catch(() => ({}))
  const {
    bookId: existingBookId,
    bookData,
    state,
    rating_tier,
    personal_note,
    is_visible_to_club,
    finished_date,
  } = body as {
    bookId?: string
    bookData?: BookCandidate
    state: string
    rating_tier?: number | null
    personal_note?: string | null
    is_visible_to_club: boolean
    finished_date?: string | null
  }

  if (!existingBookId && !bookData?.title) {
    return NextResponse.json({ error: 'bookId or bookData with title and author is required' }, { status: 400 })
  }
  if (!state) {
    return NextResponse.json({ error: 'state is required' }, { status: 400 })
  }

  // Use the supplied bookId directly, or find/create from bookData
  let bookId = existingBookId ?? null
  if (!bookId) {
    bookId = await findOrCreateBook(bookData!)
  }
  if (!bookId) {
    return NextResponse.json({ error: 'Failed to find or create book' }, { status: 500 })
  }

  // Compute finished_date for 'read' entries
  let resolvedFinishedDate: string | null = null
  if (state === 'read') {
    if (finished_date !== undefined) {
      resolvedFinishedDate = finished_date
    } else if (existingBookId) {
      // Known book — may have a past club meeting date
      resolvedFinishedDate = await resolveFinishedDate(existingBookId)
    } else {
      // New book from a search — no past meeting possible
      resolvedFinishedDate = new Date().toISOString().split('T')[0]
    }
  }

  // Upsert the shelf entry (handles the case where the book is already on shelf)
  const { data, error } = await supabaseAdmin
    .from('shelf_entries')
    .upsert(
      {
        member_id: memberId,
        book_id: bookId,
        state,
        rating_tier: rating_tier ?? null,
        personal_note: personal_note?.trim() || null,
        is_visible_to_club: is_visible_to_club ?? true,
        finished_date: resolvedFinishedDate,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'member_id,book_id' }
    )
    .select('*, book:books(*)')
    .single()

  if (error) {
    console.error('Error upserting shelf entry:', error)
    return NextResponse.json({ error: 'Failed to add book to shelf' }, { status: 500 })
  }

  return NextResponse.json({ entry: data })
}

/**
 * Looks up a book by normalized title + author. Creates it if not found.
 * Returns the book id, or null on failure.
 */
async function findOrCreateBook(bookData: BookCandidate): Promise<string | null> {
  const titleNorm = bookData.title.trim().toLowerCase()
  const authorNorm = bookData.author.trim().toLowerCase()

  // Search existing books by normalized title + author
  const { data: existing } = await supabaseAdmin
    .from('books')
    .select('id, title, author')
    .ilike('title', bookData.title.trim())

  const match = (existing ?? []).find(
    b => b.author.trim().toLowerCase() === authorNorm && b.title.trim().toLowerCase() === titleNorm
  )
  if (match) return match.id

  // Not found — insert as a catalog-only book (not a club suggestion)
  const { data: created, error } = await supabaseAdmin
    .from('books')
    .insert({
      title: bookData.title.trim(),
      author: bookData.author.trim(),
      cover_url: bookData.cover_url ?? null,
      description: bookData.description ?? (await getOpenLibraryDescription(bookData.open_library_id)),
      archived: true, // prevents it from appearing in suggestion pools
    })
    .select('id')
    .single()

  if (error) {
    console.error('Error creating book:', error)
    return null
  }
  return created.id
}
