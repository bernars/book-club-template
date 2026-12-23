import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { databaseUnavailable, requireAdmin, requireMember } from '@/lib/route-auth'

/**
 * GET /api/books
 * Fetch all books, newest first. Admin only.
 */
export async function GET() {
  const denied = await requireAdmin()
  if (denied) return denied

  const { data, error } = await supabaseAdmin
    .from('books')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Error fetching books:', error)
    return NextResponse.json({ error: 'Failed to fetch books' }, { status: 500 })
  }

  return NextResponse.json(data)
}

/**
 * POST /api/books
 * Suggest a book. Any signed-in member can call this; the suggester is
 * the session member, never an id from the body (#227).
 * Uses supabaseAdmin to bypass RLS — the anon INSERT policy on books
 * requires a GRANT that isn't reliably available across environments.
 *
 * The book may already be in the catalog (#233): archived after a withdrawn
 * suggestion, or created archived from someone's shelf. An archived book isn't
 * anyone's suggestion, so it comes back as this member's, dated now. A book
 * already in the pool keeps its suggester, note and date. Either way, catalog
 * details already on the book win over the submitted ones.
 */
export async function POST(request: Request) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const suggestedBy = caller.member.id

  const body = await request.json().catch(() => ({}))
  const { note, source, description, coverUrl, isNonfiction, alreadyRead, readNote } = body
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const author = typeof body.author === 'string' ? body.author.trim() : ''

  if (!title || !author) {
    return NextResponse.json({ error: 'title and author are required' }, { status: 400 })
  }

  // ilike with the wildcards escaped is a case-insensitive equality match, the
  // same rule the shelf routes use to find an existing book.
  const { data: candidates, error: lookupError } = await supabaseAdmin
    .from('books')
    .select('id, title, author, archived, suggested_by, suggestion_note, source, description, cover_url')
    .ilike('title', title.replace(/[\\%_]/g, '\\$&'))

  if (lookupError) {
    console.error('Error looking up book before suggesting:', lookupError)
    return databaseUnavailable('member')
  }

  const existing = (candidates ?? []).find(b =>
    b.title.trim().toLowerCase() === title.toLowerCase() &&
    b.author.trim().toLowerCase() === author.toLowerCase()
  )

  let bookId: string
  if (existing) {
    const { error } = await supabaseAdmin
      .from('books')
      .update({
        archived: false,
        ...(existing.archived
          ? { suggested_by: suggestedBy, suggestion_note: note ?? null, created_at: new Date().toISOString() }
          : {}),
        source: existing.source ?? source ?? null,
        description: existing.description ?? description ?? null,
        cover_url: existing.cover_url ?? coverUrl ?? null,
      })
      .eq('id', existing.id)

    if (error) {
      console.error('Error bringing back book:', error)
      return NextResponse.json({ error: 'Failed to add book' }, { status: 500 })
    }
    bookId = existing.id
  } else {
    const { data: book, error } = await supabaseAdmin
      .from('books')
      .insert({
        title,
        author,
        suggestion_note: note ?? null,
        source: source ?? null,
        suggested_by: suggestedBy,
        description: description ?? null,
        cover_url: coverUrl ?? null,
        is_nonfiction: isNonfiction ?? false,
      })
      .select('id')
      .single()

    if (error || !book) {
      console.error('Error suggesting book:', error)
      return NextResponse.json({ error: 'Failed to add book' }, { status: 500 })
    }
    bookId = book.id
  }

  // Upsert on (member_id, book_id) so a retry after interest failure doesn't
  // double-insert, and a leftover "not interested" row is turned back on.
  const { error: interestError } = await supabaseAdmin
    .from('book_interests')
    .upsert(
      {
        book_id: bookId,
        member_id: suggestedBy,
        is_interested: true,
        already_read: alreadyRead ?? false,
        read_note: readNote ?? null,
      },
      { onConflict: 'member_id,book_id' }
    )
  if (interestError) {
    console.error('Error recording book interest:', interestError)
    return NextResponse.json({ error: 'Failed to add book' }, { status: 500 })
  }

  return NextResponse.json({ book: { id: bookId } })
}
