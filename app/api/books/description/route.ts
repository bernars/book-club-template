import { NextResponse } from 'next/server'
import { getOpenLibraryDescription } from '@/lib/open-library'

/**
 * GET /api/books/description?id=<Open Library work id>
 * The description for one search result. Open Library's search results don't
 * include it, so it's fetched when someone picks a book (#304).
 *
 * Response: { description: string | null }
 */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get('id')
  return NextResponse.json({ description: await getOpenLibraryDescription(id) })
}
