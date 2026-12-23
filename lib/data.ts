// Write functions in this module return { error: string | null }.
// Callers must check the error — Promise<void> is not permitted here.

import { supabase } from './supabase'
import type { Meeting, BookInterest, RankedVote, DiscussionQuestion, ShelfEntry, Tag } from './types'

// ── Shared ─────────────────────────────────────────────────────────────────────
// Used across multiple pages and components.

// ── Meeting ratings ─────────────────────────────────────────────────────────────
//
// Meeting reads (past/future/last-host/profile) live in data-server.ts and run
// through supabaseAdmin from server components. The browser-client duplicates
// that used to sit here were unused and drifted from the server versions; they
// were removed with #181 when past/upcoming became date-derived.

/** RatingForm component */
export async function upsertRating(
  meetingId: string,
  memberId: string,
  stars: number | null,
  reaction: string | null,
  isPrivate: boolean
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('meeting_ratings')
    .upsert(
      { meeting_id: meetingId, member_id: memberId, stars, reaction, reaction_is_private: isPrivate },
      { onConflict: 'meeting_id,member_id' }
    )
  if (error) {
    console.error('Error upserting rating:', error)
    return { error: error.message }
  }
  return { error: null }
}

// ── Books page (app/books via BooksTabView) ─────────────────────────────────────
// Also used by: SuggestBookForm, BookInterestButton components.

/**
 * A book is dormant (hidden from the active pool) if it has been explicitly
 * archived by an admin, OR if it is older than 12 months and has fewer than
 * 2 active interest clicks (the suggester's counts as the first).
 * Only rows with is_interested = true count toward the threshold.
 */
export function isAutoHidden(book: { archived?: boolean; created_at: string | null; interests?: { id: string; is_interested?: boolean }[] }): boolean {
  if (book.archived) return true
  const activeInterests = (book.interests ?? []).filter(i => i.is_interested !== false)
  if (activeInterests.length >= 3) return false
  if (!book.created_at) return false
  const threeMonthsAgo = new Date()
  threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3)
  return new Date(book.created_at) < threeMonthsAgo
}

/** SuggestBookForm component */
export async function suggestBook(data: {
  title: string
  author: string
  note: string | null
  source: string | null
  description?: string | null
  coverUrl?: string | null
  isNonfiction?: boolean
  alreadyRead?: boolean
  readNote?: string | null
}): Promise<{ error: string | null }> {
  try {
    const res = await fetch('/api/books', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: data.title,
        author: data.author,
        note: data.note,
        source: data.source,
        description: data.description ?? null,
        coverUrl: data.coverUrl ?? null,
        isNonfiction: data.isNonfiction ?? false,
        alreadyRead: data.alreadyRead ?? false,
        readNote: data.readNote ?? null,
      }),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      return { error: (body as { error?: string }).error ?? 'Failed to add book' }
    }
    return { error: null }
  } catch {
    return { error: 'Failed to add book' }
  }
}

/** BookInterestButton component — toggle on */
export async function addBookInterest(bookId: string, memberId: string): Promise<BookInterest | null> {
  const { data, error } = await supabase
    .from('book_interests')
    .upsert(
      { book_id: bookId, member_id: memberId, is_interested: true },
      { onConflict: 'book_id,member_id' }
    )
    .select('*, member:members(id, name)')
    .single()
  if (error) {
    console.error('Error adding book interest:', error)
    return null
  }
  return data as BookInterest
}

/** BookInterestButton component — toggle off.
 * Preserves the row if already_read = true or dismissed = true.
 * Otherwise deletes it entirely. */
export async function removeBookInterest(bookId: string, memberId: string): Promise<{ error: string | null }> {
  const { data, error } = await supabase
    .from('book_interests')
    .update({ is_interested: false })
    .eq('book_id', bookId)
    .eq('member_id', memberId)
    .select('already_read, dismissed')
    .single()
  if (error) {
    console.error('Error removing book interest:', error)
    return { error: error.message }
  }
  if (data && !data.already_read && !data.dismissed) {
    const { error: deleteError } = await supabase
      .from('book_interests')
      .delete()
      .eq('book_id', bookId)
      .eq('member_id', memberId)
    if (deleteError) {
      console.error('Error deleting book interest row:', deleteError)
      return { error: deleteError.message }
    }
  }
  return { error: null }
}

/** "I've read this" toggle — on.
 * Upserts a row with already_read = true; preserves any existing is_interested value
 * (on insert, is_interested defaults to true at the DB level). */
export async function markAsRead(bookId: string, memberId: string, readNote?: string): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('book_interests')
    .upsert(
      { book_id: bookId, member_id: memberId, already_read: true, read_note: readNote ?? null },
      { onConflict: 'book_id,member_id' }
    )
  if (error) {
    console.error('Error marking book as read:', error)
    return { error: error.message }
  }
  return { error: null }
}

// ── My Books shelf ──────────────────────────────────────────────────────────────

// ── RSVPs (app/page.tsx + RSVPWidget component) ─────────────────────────────────

/** RSVPWidget component — upsert a member's RSVP. Sets updated_at so changes are detectable. */
export async function upsertRsvp(
  meetingId: string,
  memberId: string,
  status: 'yes' | 'no'
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('meeting_rsvps')
    .upsert(
      { meeting_id: meetingId, member_id: memberId, status, updated_at: new Date().toISOString() },
      { onConflict: 'meeting_id,member_id' }
    )
  if (error) {
    console.error('Error upserting RSVP:', error)
    return { error: error.message }
  }
  return { error: null }
}

// ── Schedule page (app/schedule) ───────────────────────────────────────────────
// Also used by: SchedulePollResponse component.

/** SchedulePollResponse component */
export async function upsertPollResponse(
  pollId: string,
  memberId: string,
  dates: string[]
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from('schedule_poll_responses')
    .upsert(
      { poll_id: pollId, member_id: memberId, available_dates: dates },
      { onConflict: 'poll_id,member_id' }
    )
  if (error) {
    console.error('Error upserting poll response:', error)
    return { error: error.message }
  }
  return { error: null }
}

// ── Member profiles (app/members/[id]) ─────────────────────────────────────────

// The MemberProfile shape is shared with getMemberProfileServer (data-server.ts),
// which is the one that runs (server component, supabaseAdmin). The browser-client
// getMemberProfile that lived here was unused and was removed with #181.
export interface MemberProfile {
  member: import('./types').Member
  hosted: Meeting[]
  ratings: import('./types').MeetingRating[]
  suggested: import('./types').Book[]
}

// ── Admin dashboard (app/admin) ─────────────────────────────────────────────────

// ── Vote Rounds ─────────────────────────────────────────────────────────────────

/** Returns a member's current ballot for a round, or null if not yet voted. */
export async function getMemberRankedVote(
  roundId: string,
  memberId: string
): Promise<RankedVote | null> {
  const { data, error } = await supabase
    .from('ranked_votes')
    .select('*')
    .eq('round_id', roundId)
    .eq('member_id', memberId)
    .maybeSingle()

  if (error) {
    console.error('Error fetching member ranked vote:', error)
    return null
  }
  return data as RankedVote | null
}

// submitRankedVote was removed in migration_020: voting goes through
// POST /api/vote-rounds/[id]/vote (service role), which enforces the voting
// window. ranked_votes has no browser write policy, so a browser-client upsert
// would silently fail RLS anyway.

// ── Discussion Questions ─────────────────────────────────────────────────────

/**
 * Fetch all discussion questions for a meeting, with asker name and upvote data.
 * Sorted by upvote count descending, then oldest first for ties.
 */
export async function getDiscussionQuestions(
  meetingId: string,
  memberId: string | null
): Promise<DiscussionQuestion[]> {
  const { data, error } = await supabase
    .from('discussion_questions')
    .select(`
      *,
      asker:members!discussion_questions_asked_by_fkey(name),
      upvotes:question_upvotes(member_id)
    `)
    .eq('meeting_id', meetingId)
    .order('created_at', { ascending: true })

  if (error) {
    console.error('Error fetching discussion questions:', error)
    return []
  }

  return ((data ?? []) as Array<{
    id: string
    meeting_id: string
    question_text: string
    asked_by: string
    created_at: string
    asker: { name: string } | null
    upvotes: { member_id: string }[]
  }>)
    .map(q => ({
      id: q.id,
      meeting_id: q.meeting_id,
      question_text: q.question_text,
      asked_by: q.asked_by,
      created_at: q.created_at,
      asker_name: q.asker?.name ?? 'Unknown',
      upvote_count: q.upvotes.length,
      upvoted_by_me: memberId ? q.upvotes.some(u => u.member_id === memberId) : false,
    }))
    .sort((a, b) =>
      b.upvote_count - a.upvote_count ||
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )
}

// ── My Shelf ──────────────────────────────────────────────────────────────────

/** Returns shelf entries for a member, newest first, with book data joined.
 *  Pass { visibleOnly: true } to restrict to entries shared with the club. */
export async function getShelfForMember(
  memberId: string,
  options?: { visibleOnly?: boolean; bookId?: string }
): Promise<ShelfEntry[]> {
  let query = supabase
    .from('shelf_entries')
    .select('*, book:books(*), shelf_entry_tags(tags(id, member_id, name, is_public, created_at))')
    .eq('member_id', memberId)

  if (options?.visibleOnly) {
    query = query.eq('is_visible_to_club', true)
  }
  if (options?.bookId) {
    query = query.eq('book_id', options.bookId)
  }

  const { data, error } = await query.order('updated_at', { ascending: false })

  if (error) {
    console.error('Error fetching shelf:', error)
    return []
  }

  return (data ?? []).map((entry: Record<string, unknown>) => {
    const { shelf_entry_tags, ...rest } = entry
    return {
      ...rest,
      tags: ((shelf_entry_tags as { tags: unknown }[] | null) ?? []).map(r => r.tags),
    }
  }) as unknown as ShelfEntry[]
}

// ── Tags ──────────────────────────────────────────────────────────────────────

/** Returns all tags belonging to a member, for use in type-to-search. */
export async function getTagsForMember(memberId: string): Promise<Tag[]> {
  const { data, error } = await supabase
    .from('tags')
    .select('id, member_id, name, is_public, created_at')
    .eq('member_id', memberId)
    .order('name', { ascending: true })

  if (error) {
    console.error('Error fetching tags:', error)
    return []
  }
  return (data ?? []) as Tag[]
}
