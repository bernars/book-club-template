'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import type { Meeting, Book, ClubStatus, ShelfEntry } from '@/lib/types'
import SuggestBookForm from './SuggestBookForm'
import BookInterestButton from './BookInterestButton'
import BookPreview from './BookPreview'
import ReadStatus from './ReadStatus'
import type { ReadStatusMember } from './ReadStatus'
import { isAutoHidden, removeBookInterest } from '@/lib/data'
import { useMember } from '@/lib/MemberContext'
// Shared with My Book Shelf: both tabs read the same `fiction` URL param, so
// they must agree on its valid values. One declaration, not two (#101).
import type { FictionFilter } from './FilterSortSheet'

type SuggestedWithin = '1month' | '2months' | 'all'

// ── Helpers ───────────────────────────────────────────────────────────────────

function hasWeighedIn(book: Book, memberId: string | null | undefined): boolean {
  if (!memberId) return false
  return (book.interests ?? []).some(i => i.member_id === memberId)
}

function recencyCutoff(window: SuggestedWithin): Date | null {
  if (window === 'all') return null
  const d = new Date()
  if (window === '1month') d.setMonth(d.getMonth() - 1)
  else d.setMonth(d.getMonth() - 2)
  return d
}

const SUGGESTED_OPTIONS: { value: SuggestedWithin; label: string }[] = [
  { value: '1month', label: 'In the last month' },
  { value: '2months', label: 'In the last 2 months' },
  { value: 'all', label: 'All time' },
]

// ── Main component ────────────────────────────────────────────────────────────

export default function BooksTabView({
  pastReads: _pastReads,
  suggestions,
  readBookIds,
  clubStatuses = {},
  clubShelfEntries = [],
}: {
  pastReads: Meeting[]
  suggestions: Book[]
  readBookIds: string[]
  clubStatuses?: Record<string, ClubStatus>
  clubShelfEntries?: ShelfEntry[]
}) {
  const { memberId: currentMemberId } = useMember()

  // Build a map of bookId → members who have finished it (state === 'read'), excluding current user
  const clubReadersByBook = clubShelfEntries.reduce<Record<string, ReadStatusMember[]>>((acc, e) => {
    if (e.state !== 'read') return acc
    if (e.member_id === currentMemberId) return acc
    if (!e.member) return acc
    const list = acc[e.book_id] ?? []
    acc[e.book_id] = [...list, { id: e.member.id, name: e.member.name }]
    return acc
  }, {})

  // Set of book IDs the current user has marked as read on their shelf
  const myReadBookIds = new Set(
    clubShelfEntries
      .filter(e => e.member_id === currentMemberId && e.state === 'read')
      .map(e => e.book_id)
  )

  const router = useRouter()
  const searchParams = useSearchParams()

  // Club filters live in the URL (like the tab itself) so they survive going
  // into a book detail page and back. Defaults are omitted from the URL.
  const fictionParam = searchParams.get('fiction')
  const filterFiction: FictionFilter =
    fictionParam === 'fiction' || fictionParam === 'nonfiction' ? fictionParam : 'all'
  const withinParam = searchParams.get('within')
  const suggestedWithin: SuggestedWithin =
    withinParam === '1month' || withinParam === 'all' ? withinParam : '2months'
  const filterUnweighed = searchParams.get('unweighed') === '1'

  // Writes a filter param (or clears it when set to its default) without
  // scrolling, preserving tab=club and any other params already present.
  function setFilterParam(key: string, value: string | null) {
    const params = new URLSearchParams(searchParams.toString())
    if (value === null) params.delete(key)
    else params.set(key, value)
    const query = params.toString()
    router.replace(`/books${query ? `?${query}` : ''}`, { scroll: false })
  }

  // Non-default filters, threaded onto book detail links so the breadcrumb can
  // restore this exact view on return.
  const filterQuery = (() => {
    const params = new URLSearchParams()
    if (filterFiction !== 'all') params.set('fiction', filterFiction)
    if (suggestedWithin !== '2months') params.set('within', suggestedWithin)
    if (filterUnweighed) params.set('unweighed', '1')
    const query = params.toString()
    return query ? `&${query}` : ''
  })()

  const [lowInterestOpen, setLowInterestOpen] = useState(false)

  // ── Suggestion pool filtering ────────────────────────────────────────────

  const readSet = new Set(readBookIds)
  // Full pool — used for SuggestBookForm duplicate detection
  const allNonReadBooks = suggestions.filter(b => !readSet.has(b.id))

  // Recency-filtered pool — used for display
  const cutoff = recencyCutoff(suggestedWithin)
  const nonReadBooks = cutoff
    ? allNonReadBooks.filter(b => b.created_at && new Date(b.created_at) >= cutoff)
    : allNonReadBooks

  function filterAndSortSuggestions(books: Book[]): Book[] {
    let result = books

    if (filterFiction !== 'all') {
      result = result.filter(b =>
        filterFiction === 'nonfiction' ? b.is_nonfiction : !b.is_nonfiction
      )
    }

    if (filterUnweighed && currentMemberId) {
      result = result.filter(b => !hasWeighedIn(b, currentMemberId))
    }

    // Fixed sort: most recently suggested first
    return [...result].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
  }

  const activeBooks = nonReadBooks.filter(b => !isAutoHidden(b))
  const dormantBooks = nonReadBooks.filter(b => isAutoHidden(b) && !b.archived)
  const filteredActive = filterAndSortSuggestions(activeBooks)
  const filteredDormant = filterAndSortSuggestions(dormantBooks)

  const isFiltered = filterFiction !== 'all' || filterUnweighed
  const hasNoResults = filteredActive.length === 0 && filteredDormant.length === 0

  return (
    <div className="space-y-5">
      {/* Suggest a book */}
      <SuggestBookForm allBooks={allNonReadBooks} />

      {/* Filter chips — horizontal scroll on narrow screens */}
      <div
        role="group"
        aria-label="Filter suggestions"
        className="flex items-center gap-2 flex-wrap"
      >
        {(['all', 'fiction', 'nonfiction'] as const).map(f => (
          <button
            key={f}
            aria-pressed={filterFiction === f}
            onClick={() => setFilterParam('fiction', f === 'all' ? null : f)}
            className="text-xs px-3 rounded-full transition-colors shrink-0"
            style={{
              backgroundColor: filterFiction === f ? 'var(--accent)' : 'var(--card)',
              color: filterFiction === f ? '#fff' : 'var(--muted)',
              border: '1px solid var(--border)',
              minHeight: '44px',
            }}
          >
            {f === 'all' ? 'All' : f === 'fiction' ? 'Fiction' : 'Nonfiction'}
          </button>
        ))}

        {currentMemberId && (
          <>
            <div
              aria-hidden="true"
              className="shrink-0 h-5 w-px"
              style={{ backgroundColor: 'var(--border)' }}
            />
            <button
              aria-pressed={filterUnweighed}
              onClick={() => setFilterParam('unweighed', filterUnweighed ? null : '1')}
              className="text-xs px-3 rounded-full transition-colors shrink-0"
              style={{
                backgroundColor: filterUnweighed ? 'var(--accent)' : 'var(--card)',
                color: filterUnweighed ? '#fff' : 'var(--muted)',
                border: filterUnweighed ? '1px solid var(--accent)' : '1px dashed var(--border)',
                minHeight: '44px',
              }}
            >
              Haven&apos;t weighed in
            </button>
          </>
        )}
      </div>

      {/* Recency filter — label stacks above chips on mobile, inline on desktop */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <span
          className="text-xs uppercase tracking-widest shrink-0"
          style={{ color: 'var(--muted)' }}
        >
          Suggested
        </span>
        <div
          role="group"
          aria-label="Suggested within"
          className="flex items-center gap-2 flex-wrap"
        >
          {SUGGESTED_OPTIONS.map(opt => {
            const active = suggestedWithin === opt.value
            return (
              <button
                key={opt.value}
                aria-pressed={active}
                onClick={() => setFilterParam('within', opt.value === '2months' ? null : opt.value)}
                className="text-xs px-3 rounded-full transition-colors shrink-0"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'var(--card)',
                  color: active ? '#fff' : 'var(--muted)',
                  border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
                  minHeight: '44px',
                }}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* ── Suggestion cards ──────────────────────────────────────────────── */}

      {hasNoResults ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {allNonReadBooks.length === 0
            ? 'No suggestions yet — add one above!'
            : 'No suggestions match these filters.'}
        </p>
      ) : (
        <>
          {filteredActive.length > 0 && (
            <div className="space-y-3">
              {!isFiltered && (
                <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
                  In the pool
                </p>
              )}
              {filteredActive.map(book => (
                <SuggestionCard
                  key={book.id}
                  book={book}
                  currentMemberId={currentMemberId}
                  clubStatus={clubStatuses[book.id]}
                  clubReaders={clubReadersByBook[book.id]}
                  filterQuery={filterQuery}
                  iHaveRead={
                    myReadBookIds.has(book.id) ||
                    (book.interests ?? []).some(i => i.member_id === currentMemberId && i.already_read)
                  }
                />
              ))}
            </div>
          )}

          {filteredDormant.length > 0 && (
            <div className="space-y-3">
              <button
                onClick={() => setLowInterestOpen(o => !o)}
                aria-expanded={lowInterestOpen}
                className="flex items-center gap-2 w-full text-left"
                style={{ minHeight: '44px' }}
              >
                <span
                  className="text-xs uppercase tracking-widest"
                  style={{ color: 'var(--muted)' }}
                >
                  Low interest ({filteredDormant.length})
                </span>
                <span
                  aria-hidden
                  style={{
                    color: 'var(--muted)',
                    fontSize: '0.75rem',
                    display: 'inline-block',
                    transform: lowInterestOpen ? 'rotate(90deg)' : 'rotate(0deg)',
                    transition: 'transform 0.15s',
                  }}
                >
                  ›
                </span>
              </button>
              {lowInterestOpen && filteredDormant.map(book => (
                <SuggestionCard
                  key={book.id}
                  book={book}
                  dormant
                  currentMemberId={currentMemberId}
                  clubStatus={clubStatuses[book.id]}
                  clubReaders={clubReadersByBook[book.id]}
                  filterQuery={filterQuery}
                  iHaveRead={
                    myReadBookIds.has(book.id) ||
                    (book.interests ?? []).some(i => i.member_id === currentMemberId && i.already_read)
                  }
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ── SuggestionCard ─────────────────────────────────────────────────────────────

function SuggestionCard({
  book,
  dormant = false,
  currentMemberId,
  clubStatus,
  clubReaders,
  iHaveRead = false,
  filterQuery = '',
}: {
  book: Book
  dormant?: boolean
  currentMemberId?: string | null
  clubStatus?: ClubStatus
  clubReaders?: ReadStatusMember[]
  iHaveRead?: boolean
  filterQuery?: string
}) {
  const router = useRouter()
  const [withdrawn, setWithdrawn] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const [withdrawError, setWithdrawError] = useState<string | null>(null)

  const isMySuggestion = !!currentMemberId && book.suggested_by === currentMemberId
  const activeInterests = (book.interests ?? []).filter(i => i.is_interested !== false)
  const otherActiveInterests = activeInterests.filter(i => i.member_id !== currentMemberId)
  const canWithdraw = isMySuggestion && otherActiveInterests.length === 0
  const othersInterestedCount =
    isMySuggestion && otherActiveInterests.length > 0 ? otherActiveInterests.length : 0

  async function handleWithdraw() {
    if (!currentMemberId) return
    setWithdrawing(true)
    setWithdrawError(null)
    // Archive first. If that fails nothing has changed, so selecting Withdraw
    // again works. If removing the interest then fails, the book is already out
    // of the suggestions, and the leftover interest is hidden while it's
    // archived, so the withdrawal still stands (#227).
    const archiving = otherActiveInterests.length === 0
    if (archiving) {
      const res = await fetch(`/api/books/${book.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived: true }),
      })
      if (!res.ok) {
        setWithdrawing(false)
        setWithdrawError("Your suggestion wasn't withdrawn, so nothing has changed. Select Withdraw my suggestion again.")
        return
      }
    }
    // Withdraw only shows when nobody else is interested, so `archiving` is
    // always true here and the withdrawal stands even if this step fails. The
    // "wasn't withdrawn" branch that used to follow could never run (#231).
    const { error } = await removeBookInterest(book.id, currentMemberId)
    if (error) console.error('Book archived, but removing the interest failed:', error)
    setWithdrawn(true)
    setWithdrawing(false)
    router.refresh()
  }

  const metaNode = (
    <>
      {(book.suggestion_note || book.suggested_by_member) && (
        <p className="text-xs italic" style={{ color: 'var(--muted)' }}>
          {book.suggestion_note && <>&ldquo;{book.suggestion_note}&rdquo; </>}
          {book.suggested_by_member && (
            <span>
              &mdash;{' '}
              <Link
                href={`/members/${book.suggested_by_member.id}?from=club`}
                className="hover:underline"
                style={{ color: 'inherit' }}
              >
                {book.suggested_by_member.name}
              </Link>
            </span>
          )}
        </p>
      )}
      {iHaveRead && (
        <p className="text-xs" style={{ color: 'var(--muted)' }}>You&apos;ve read this</p>
      )}
      {clubReaders && clubReaders.length > 0 && (
        <ReadStatus
          members={clubReaders}
          singular="has read this"
          plural="have read this"
          bookHref={`/books/${book.id}?from=club${filterQuery}`}
          memberFrom="club"
        />
      )}
    </>
  )

  const actionsNode = (
    <>
      {withdrawn ? (
        <p className="text-xs" style={{ color: 'var(--muted)' }}>
          ✓ Suggestion withdrawn.
        </p>
      ) : (
        <div className="space-y-2">
          <BookInterestButton bookId={book.id} initialInterests={book.interests ?? []} memberFrom="club" />
          {canWithdraw && (
            <button
              onClick={handleWithdraw}
              disabled={withdrawing}
              className="text-xs disabled:opacity-50"
              style={{ color: 'var(--muted)' }}
            >
              {withdrawing ? 'Withdrawing…' : 'Withdraw my suggestion'}
            </button>
          )}
          {withdrawError && (
            <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{withdrawError}</p>
          )}
          {othersInterestedCount > 0 && (
            <p className="text-xs" style={{ color: 'var(--muted)' }}>
              {othersInterestedCount === 1 ? '1 other person is' : `${othersInterestedCount} others are`}{' '}
              interested — it stays in the pool.
            </p>
          )}
        </div>
      )}
    </>
  )

  return (
    <div style={{ opacity: dormant ? 0.6 : 1 }}>
      <BookPreview
        book={book}
        href={`/books/${book.id}?from=club${filterQuery}`}
        clubStatus={clubStatus}
        meta={metaNode}
        actions={actionsNode}
      />
    </div>
  )
}
