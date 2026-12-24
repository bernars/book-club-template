import { NextResponse } from 'next/server'
import { matchOpenLibraryBooks, MAX_BATCH, type BookToMatch } from '@/lib/open-library'

/**
 * POST /api/books/lookup/batch
 * Body: { books: { title, author }[] }, up to MAX_BATCH.
 * Finds covers for several known books with one Open Library request. The
 * Goodreads import uses it when the club has no Google key (#304).
 *
 * Response: { matches: (BookCandidate | null)[] }, in the order sent.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const books: unknown = body?.books
  const isBook = (b: unknown): b is BookToMatch =>
    typeof (b as BookToMatch)?.title === 'string' && typeof (b as BookToMatch)?.author === 'string'

  if (!Array.isArray(books) || books.length === 0 || books.length > MAX_BATCH || !books.every(isBook)) {
    return NextResponse.json({ error: `books must be 1 to ${MAX_BATCH} titles and authors` }, { status: 400 })
  }

  return NextResponse.json({ matches: await matchOpenLibraryBooks(books) })
}
