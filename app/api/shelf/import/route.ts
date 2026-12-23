import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireMember } from '@/lib/route-auth'
import type { ShelfState, RatingTier } from '@/lib/types'

export type ImportEntry = {
  /** Book data from Google Books (or CSV fallback if lookup found nothing). */
  bookData: {
    title: string
    author: string
    cover_url: string | null
    description: string | null
    is_nonfiction: boolean
  }
  /** If the book already exists in our catalog, pass its id to skip find-or-create. */
  existingBookId?: string
  state: ShelfState
  rating_tier: RatingTier | null
  finished_date: string | null
  /**
   * True when this book is already on the member's shelf.
   * Merge behavior: only fills in null rating_tier / finished_date — never overwrites.
   */
  isDuplicate: boolean
}

export type ImportResult = {
  imported: number
  merged: number
  errors: string[]
}

const CHUNK_SIZE = 8

async function findOrCreateBook(bookData: ImportEntry['bookData']): Promise<string | null> {
  const titleNorm = bookData.title.trim().toLowerCase()
  const authorNorm = bookData.author.trim().toLowerCase()

  const { data: existing } = await supabaseAdmin
    .from('books')
    .select('id, title, author')
    .ilike('title', bookData.title.trim())

  const match = (existing ?? []).find(
    b =>
      b.author.trim().toLowerCase() === authorNorm &&
      b.title.trim().toLowerCase() === titleNorm
  )
  if (match) return match.id

  const { data: created, error } = await supabaseAdmin
    .from('books')
    .insert({
      title: bookData.title.trim(),
      author: bookData.author.trim(),
      cover_url: bookData.cover_url ?? null,
      description: bookData.description ?? null,
      archived: true, // personal reads don't appear in club suggestion pools
    })
    .select('id')
    .single()

  if (error) {
    // Another concurrent insert may have won the race — try fetching once more
    const { data: retry } = await supabaseAdmin
      .from('books')
      .select('id, title, author')
      .ilike('title', bookData.title.trim())

    const retryMatch = (retry ?? []).find(
      b =>
        b.author.trim().toLowerCase() === authorNorm &&
        b.title.trim().toLowerCase() === titleNorm
    )
    if (retryMatch) return retryMatch.id

    console.error('Error creating book:', error)
    return null
  }

  return created.id
}

/**
 * POST /api/shelf/import
 *
 * Bulk-imports shelf entries from a Goodreads CSV export.
 * New entries are inserted; duplicates are merged (only null fields filled in).
 *
 * Body: { entries: ImportEntry[] }. Imports onto the signed-in member's shelf.
 */
export async function POST(request: Request) {
  const caller = await requireMember()
  if ('denied' in caller) return caller.denied
  const memberId = caller.member.id

  const body = await request.json().catch(() => ({}))
  const { entries } = body as { entries?: ImportEntry[] }

  if (!Array.isArray(entries) || entries.length === 0) {
    return NextResponse.json({ error: 'entries must be a non-empty array' }, { status: 400 })
  }

  let imported = 0
  let merged = 0
  const errors: string[] = []

  // Process in chunks to avoid overwhelming the DB with parallel queries
  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = entries.slice(i, i + CHUNK_SIZE)
    await Promise.all(
      chunk.map(async entry => {
        const label = `${entry.bookData.title} by ${entry.bookData.author}`
        try {
          // Resolve book id
          const bookId =
            entry.existingBookId ?? (await findOrCreateBook(entry.bookData))

          if (!bookId) {
            errors.push(`Could not create book record for "${label}"`)
            return
          }

          if (entry.isDuplicate) {
            // Merge: only fill in fields that are currently null
            const { data: current, error: fetchErr } = await supabaseAdmin
              .from('shelf_entries')
              .select('rating_tier, finished_date')
              .eq('member_id', memberId)
              .eq('book_id', bookId)
              .single()

            if (fetchErr || !current) {
              // Entry not found on shelf despite isDuplicate flag — insert it fresh
              const { error: insertErr } = await supabaseAdmin
                .from('shelf_entries')
                .insert({
                  member_id: memberId,
                  book_id: bookId,
                  state: entry.state,
                  rating_tier: entry.rating_tier ?? null,
                  finished_date: entry.finished_date ?? null,
                  is_visible_to_club: true,
                  updated_at: new Date().toISOString(),
                })
              if (insertErr) {
                errors.push(`Failed to import "${label}"`)
              } else {
                imported++
              }
              return
            }

            const updates: Record<string, unknown> = {}
            if (current.rating_tier === null && entry.rating_tier !== null) {
              updates.rating_tier = entry.rating_tier
            }
            if (current.finished_date === null && entry.finished_date !== null) {
              updates.finished_date = entry.finished_date
            }

            if (Object.keys(updates).length > 0) {
              updates.updated_at = new Date().toISOString()
              const { error: updateErr } = await supabaseAdmin
                .from('shelf_entries')
                .update(updates)
                .eq('member_id', memberId)
                .eq('book_id', bookId)

              if (updateErr) {
                errors.push(`Failed to merge "${label}"`)
              } else {
                merged++
              }
            }
            // (No changes needed — counts as a silent no-op, not an error)
          } else {
            // New entry: insert
            const { error: insertErr } = await supabaseAdmin
              .from('shelf_entries')
              .insert({
                member_id: memberId,
                book_id: bookId,
                state: entry.state,
                rating_tier: entry.rating_tier ?? null,
                finished_date: entry.finished_date ?? null,
                is_visible_to_club: true,
                updated_at: new Date().toISOString(),
              })

            if (insertErr) {
              // Conflict = already on shelf despite not being flagged as duplicate
              // Treat as a safe no-op rather than an error
              if (insertErr.code === '23505') return
              errors.push(`Failed to import "${label}"`)
            } else {
              imported++
            }
          }
        } catch (err) {
          console.error('Unexpected error importing entry:', err)
          errors.push(`Unexpected error importing "${label}"`)
        }
      })
    )
  }

  const result: ImportResult = { imported, merged, errors }
  return NextResponse.json(result)
}
