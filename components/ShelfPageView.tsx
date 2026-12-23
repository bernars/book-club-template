'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { getShelfForMember } from '@/lib/data'
import { SHELF_STATE_LABELS, RATING_TIER_LABELS } from '@/lib/types'
import type { ShelfEntry, ShelfState, RatingTier, Meeting, Book, ClubStatus } from '@/lib/types'
import type { ReadStatusMember } from './ReadStatus'
import type { BookCandidate } from '@/app/api/books/lookup/route'
import { useMember } from '@/lib/MemberContext'
import SignInPrompt from './SignInPrompt'
import ShelfBookCard from './ShelfBookCard'
import BookPreviewCompact from './BookPreviewCompact'
import ShelfAddSheet from './ShelfAddSheet'
import FilterSortSheet from './FilterSortSheet'
import GoodreadsImportFlow from './GoodreadsImportFlow'
import type { FictionFilter, SortChoice } from './FilterSortSheet'

type ShelfSortBy = 'recently_added' | 'recently_finished' | 'highest_rated' | 'lowest_rated'

const STATE_ORDER: ShelfState[] = [
  'currently_reading',
  'want_to_read',
  'on_pause',
  'read',
  'left_behind',
]

const COLLAPSE_THRESHOLD = 6
const COLLAPSIBLE_STATES = new Set<ShelfState>(['want_to_read', 'on_pause', 'read', 'left_behind'])

const SORT_OPTIONS: SortChoice[] = [
  { value: 'recently_added', label: 'Recently added' },
  { value: 'recently_finished', label: 'Recently finished' },
  { value: 'highest_rated', label: 'Highest rated' },
  { value: 'lowest_rated', label: 'Lowest rated' },
]

const SHELF_SORTS = SORT_OPTIONS.map(o => o.value) as ShelfSortBy[]
const RATING_TIERS: RatingTier[] = [1, 2, 3, 4, 5]

/** The filter params this tab owns, cleared together by "clear all". */
const SHELF_FILTER_PARAMS = ['states', 'fiction', 'ratings', 'sort'] as const

/**
 * Parses a comma-separated URL value into a Set, keeping only recognized
 * values. Uses the stored enum values directly, so there's no mapping layer
 * between the URL and the database that could drift.
 */
function parseSetParam<T extends string>(raw: string | null, allowed: readonly T[]): Set<T> {
  if (!raw) return new Set()
  return new Set(
    raw.split(',').filter((v): v is T => (allowed as readonly string[]).includes(v))
  )
}

/** Rating tiers are numeric, so they need their own parse. */
function parseRatingParam(raw: string | null): Set<RatingTier> {
  if (!raw) return new Set()
  return new Set(
    raw
      .split(',')
      .map(Number)
      .filter((n): n is RatingTier => RATING_TIERS.includes(n as RatingTier))
  )
}

function bookToCandidate(book: Book): BookCandidate {
  return {
    title: book.title,
    author: book.author,
    cover_url: book.cover_url,
    description: book.description,
    is_nonfiction: book.is_nonfiction,
  }
}

export default function ShelfPageView({
  meetingBooks,
  suggestions = [],
  embedded = false,
  clubStatuses = {},
  clubShelfEntries = [],
}: {
  meetingBooks: Meeting[]
  suggestions?: Book[]
  embedded?: boolean
  clubStatuses?: Record<string, ClubStatus>
  /**
   * Other members' club-visible entries, from the server page (no notes). The
   * browser can't read other members' shelf rows itself (#240).
   */
  clubShelfEntries?: ShelfEntry[]
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const autoFocusSearch = searchParams.get('focus') === 'search'
  const { memberId, isLoadingAuth } = useMember()

  // Shelf data
  const [shelf, setShelf] = useState<ShelfEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<Partial<Record<ShelfState, boolean>>>({})

  // Club social reading data — who is currently reading / has finished each book (excluding current user)

  // Section jump pills
  const [activeJumpSection, setActiveJumpSection] = useState<ShelfState | null>(null)

  // Search
  const [query, setQuery] = useState('')
  const [googleResults, setGoogleResults] = useState<BookCandidate[]>([])
  const [searching, setSearching] = useState(false)
  const [lookupFailed, setLookupFailed] = useState(false)
  const [addingBook, setAddingBook] = useState<BookCandidate | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Import
  const [showImport, setShowImport] = useState(false)

  // Filters live in the URL (like the tab itself) so they survive going into a
  // book detail page and back. Defaults are omitted. Note `fiction` is shared
  // with the Club tab; BooksPageView clears it on a tab switch so neither tab
  // inherits the other's choice.
  const filterStates = parseSetParam(searchParams.get('states'), STATE_ORDER)
  const fictionParam = searchParams.get('fiction')
  const filterFiction: FictionFilter =
    fictionParam === 'fiction' || fictionParam === 'nonfiction' ? fictionParam : 'all'
  const filterRatingTiers = parseRatingParam(searchParams.get('ratings'))
  const sortParam = searchParams.get('sort')
  const sortBy: ShelfSortBy = SHELF_SORTS.includes(sortParam as ShelfSortBy)
    ? (sortParam as ShelfSortBy)
    : 'recently_added'

  const [showFilterSheet, setShowFilterSheet] = useState(false)

  // Writes a filter param (or clears it when set to its default) without
  // scrolling, preserving any other params already present.
  const setFilterParam = useCallback(
    (key: string, value: string | null) => {
      const params = new URLSearchParams(searchParams.toString())
      if (value === null) params.delete(key)
      else params.set(key, value)
      const query = params.toString()
      router.replace(`/books${query ? `?${query}` : ''}`, { scroll: false })
    },
    [router, searchParams]
  )

  // Multi-selects serialize in a fixed order so the URL is stable regardless of
  // the order the user tapped the options.
  function setFilterStates(next: Set<ShelfState>) {
    const ordered = STATE_ORDER.filter(s => next.has(s))
    setFilterParam('states', ordered.length ? ordered.join(',') : null)
  }
  function setFilterFiction(v: FictionFilter) {
    setFilterParam('fiction', v === 'all' ? null : v)
  }
  function setFilterRatingTiers(next: Set<RatingTier>) {
    const ordered = RATING_TIERS.filter(t => next.has(t))
    setFilterParam('ratings', ordered.length ? ordered.join(',') : null)
  }
  function setSortBy(v: ShelfSortBy) {
    setFilterParam('sort', v === 'recently_added' ? null : v)
  }

  // Non-default filters, threaded onto book detail links so the breadcrumb can
  // restore this exact view on return.
  const filterQuery = (() => {
    const params = new URLSearchParams()
    const states = STATE_ORDER.filter(s => filterStates.has(s))
    if (states.length) params.set('states', states.join(','))
    if (filterFiction !== 'all') params.set('fiction', filterFiction)
    const ratings = RATING_TIERS.filter(t => filterRatingTiers.has(t))
    if (ratings.length) params.set('ratings', ratings.join(','))
    if (sortBy !== 'recently_added') params.set('sort', sortBy)
    const query = params.toString()
    return query ? `&${query}` : ''
  })()

  useEffect(() => {
    if (autoFocusSearch) inputRef.current?.focus()
  }, [autoFocusSearch])

  useEffect(() => {
    if (isLoadingAuth) return
    if (!memberId) {
      setLoading(false)
      return
    }
    getShelfForMember(memberId).then(data => {
      setShelf(data)
      setLoading(false)
    })
  }, [memberId, isLoadingAuth])

  // Who else in the club is reading or has finished each book.
  const { clubReadingByBook, clubFinishedByBook } = useMemo(() => {
    const readingByBook: Record<string, ReadStatusMember[]> = {}
    const finishedByBook: Record<string, ReadStatusMember[]> = {}
    if (!memberId) return { clubReadingByBook: readingByBook, clubFinishedByBook: finishedByBook }
    for (const e of clubShelfEntries) {
      if (e.member_id === memberId) continue
      if (!e.member) continue
      const member = { id: e.member.id, name: e.member.name }
      if (e.state === 'currently_reading') {
        readingByBook[e.book_id] = [...(readingByBook[e.book_id] ?? []), member]
      } else if (e.state === 'read') {
        finishedByBook[e.book_id] = [...(finishedByBook[e.book_id] ?? []), member]
      }
    }
    return { clubReadingByBook: readingByBook, clubFinishedByBook: finishedByBook }
  }, [clubShelfEntries, memberId])

  // Wire up IntersectionObserver to track which shelf section is in view
  const observerRef = useRef<IntersectionObserver | null>(null)
  const connectObserver = useCallback(() => {
    if (typeof IntersectionObserver === 'undefined') return
    observerRef.current?.disconnect()
    const observer = new IntersectionObserver(
      entries => {
        const visible = entries
          .filter(e => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible.length > 0) {
          const id = visible[0].target.id.replace('shelf-section-', '')
          setActiveJumpSection(id as ShelfState)
        }
      },
      { threshold: 0.2 }
    )
    STATE_ORDER.forEach(state => {
      const el = document.getElementById(`shelf-section-${state}`)
      if (el) observer.observe(el)
    })
    observerRef.current = observer
  }, [])

  useEffect(() => {
    if (!loading && shelf.length > 0) connectObserver()
    return () => observerRef.current?.disconnect()
  }, [loading, shelf, connectObserver])

  const q = query.trim().toLowerCase()
  const isSearchActive = q.length > 0
  const hasActiveFilters =
    filterStates.size > 0 || filterFiction !== 'all' || filterRatingTiers.size > 0

  // Debounced Google Books fetch — suppressed when any filter is active
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    if (!q || hasActiveFilters) {
      setGoogleResults([])
      setSearching(false)
      setLookupFailed(false)
      return
    }
    setSearching(true)
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/books/lookup?q=${encodeURIComponent(query.trim())}`)
        const json = (await res.json()) as { results: BookCandidate[]; error?: boolean }
        setGoogleResults(json.results ?? [])
        setLookupFailed(!!json.error)
      } catch {
        setGoogleResults([])
        setLookupFailed(true)
      } finally {
        setSearching(false)
      }
    }, 300)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, hasActiveFilters])

  function handleAdded(entry: ShelfEntry) {
    setShelf(prev => {
      const without = prev.filter(e => e.book_id !== entry.book_id)
      return [entry, ...without]
    })
    setAddingBook(null)
    setQuery('')
    router.refresh()
  }

  function handleUpdated(updated: ShelfEntry) {
    setShelf(prev => prev.map(e => (e.id === updated.id ? updated : e)))
    router.refresh()
  }

  function handleRemoved(id: string) {
    setShelf(prev => prev.filter(e => e.id !== id))
    router.refresh()
  }

  function handleImportComplete() {
    setShowImport(false)
    // Reload shelf data to reflect newly imported books
    if (memberId) {
      getShelfForMember(memberId).then(data => setShelf(data))
    }
    router.refresh()
  }

  // Clears every filter param in a single replace. Calling the four setters in
  // sequence would not work: each clones the current searchParams, which don't
  // update until the next render, so the last write would restore what the
  // earlier ones deleted.
  function clearAllFilters() {
    const params = new URLSearchParams(searchParams.toString())
    for (const key of SHELF_FILTER_PARAMS) params.delete(key)
    const query = params.toString()
    router.replace(`/books${query ? `?${query}` : ''}`, { scroll: false })
  }

  const activeFilterCount =
    (filterStates.size > 0 ? 1 : 0) +
    (filterFiction !== 'all' ? 1 : 0) +
    (filterRatingTiers.size > 0 ? 1 : 0) +
    (sortBy !== 'recently_added' ? 1 : 0)

  const isDefaultView = activeFilterCount === 0

  // ── Search result sets ───────────────────────────────────────────────────────

  const shelfBookIds = new Set(shelf.map(e => e.book_id))
  const meetingBookIds = new Set(
    meetingBooks.filter(m => m.book_id).map(m => m.book_id as string)
  )

  const shelfMatches = isSearchActive
    ? shelf.filter(e => {
        const b = e.book
        if (!b) return false
        return b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
      })
    : []

  const meetingMatches = isSearchActive
    ? meetingBooks.filter(m => {
        const b = m.book
        if (!b || shelfBookIds.has(b.id)) return false
        return b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
      })
    : []

  const suggestionMatches = isSearchActive
    ? suggestions.filter(book => {
        if (shelfBookIds.has(book.id) || meetingBookIds.has(book.id)) return false
        return book.title.toLowerCase().includes(q) || book.author.toLowerCase().includes(q)
      })
    : []

  // Deduplicate Google results against everything we already have internally
  const internalTitleAuthorSet = new Set([
    ...shelf
      .filter(e => e.book)
      .map(e => `${e.book!.title.toLowerCase()}|${e.book!.author.toLowerCase()}`),
    ...meetingBooks
      .filter(m => m.book)
      .map(m => `${m.book!.title.toLowerCase()}|${m.book!.author.toLowerCase()}`),
    ...suggestions.map(b => `${b.title.toLowerCase()}|${b.author.toLowerCase()}`),
  ])
  const googleFiltered = googleResults.filter(
    r =>
      !internalTitleAuthorSet.has(`${r.title.toLowerCase()}|${r.author.toLowerCase()}`)
  )

  const showNoResults =
    isSearchActive &&
    !searching &&
    shelfMatches.length === 0 &&
    meetingMatches.length === 0 &&
    suggestionMatches.length === 0 &&
    googleFiltered.length === 0

  // ── Filtered/sorted shelf ────────────────────────────────────────────────────

  function applyFiltersAndSort(entries: ShelfEntry[]): ShelfEntry[] {
    let result = entries

    if (filterStates.size > 0) {
      result = result.filter(e => filterStates.has(e.state))
    }

    if (filterFiction !== 'all') {
      result = result.filter(e => {
        const isNonfiction = e.book?.is_nonfiction ?? false
        return filterFiction === 'nonfiction' ? isNonfiction : !isNonfiction
      })
    }

    if (filterRatingTiers.size > 0) {
      result = result.filter(
        e => e.rating_tier !== null && filterRatingTiers.has(e.rating_tier)
      )
    }

    return [...result].sort((a, b) => {
      switch (sortBy) {
        case 'recently_added':
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        case 'recently_finished': {
          const canA = a.state === 'read' || a.state === 'left_behind'
          const canB = b.state === 'read' || b.state === 'left_behind'
          if (!canA && !canB) return 0
          if (!canA) return 1
          if (!canB) return -1
          if (!a.finished_date && !b.finished_date) return 0
          if (!a.finished_date) return 1
          if (!b.finished_date) return -1
          return new Date(b.finished_date).getTime() - new Date(a.finished_date).getTime()
        }
        case 'highest_rated':
          if (a.rating_tier === null && b.rating_tier === null) return 0
          if (a.rating_tier === null) return 1
          if (b.rating_tier === null) return -1
          return b.rating_tier - a.rating_tier
        case 'lowest_rated':
          if (a.rating_tier === null && b.rating_tier === null) return 0
          if (a.rating_tier === null) return 1
          if (b.rating_tier === null) return -1
          return a.rating_tier - b.rating_tier
      }
    })
  }

  function meetingContext(meeting: Meeting): string {
    if (!meeting.date) return ''
    const dateStr = format(parseISO(meeting.date), 'MMMM yyyy')
    if (meeting.status === 'completed') return `Read ${dateStr}`
    if (meeting.status === 'upcoming')
      return `Coming up ${format(parseISO(meeting.date), 'MMMM d')}`
    return dateStr
  }

  const containerClass = embedded ? '' : 'max-w-lg mx-auto px-4 py-8'

  if (isLoadingAuth || loading) {
    return (
      <div className={containerClass}>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Loading…
        </p>
      </div>
    )
  }

  if (!memberId) {
    return (
      <div className={containerClass}>
        <SignInPrompt action="view your shelf" />
      </div>
    )
  }

  const hasAnyBooks = shelf.length > 0
  const byState = Object.fromEntries(
    STATE_ORDER.map(s => [s, shelf.filter(e => e.state === s)])
  ) as Record<ShelfState, ShelfEntry[]>

  return (
    <div className={`${containerClass} space-y-6`}>

      {/* ── Search + Filter row ─────────────────────────────────────────────── */}
      <section aria-label="Find and filter books">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Find a book…"
              aria-label="Search for a book"
              className="w-full rounded-xl px-3 sm:px-4 py-2 sm:py-3 text-xs sm:text-sm"
              style={{
                border: '1px solid var(--border)',
                backgroundColor: 'var(--card)',
                color: 'inherit',
                minHeight: '44px',
              }}
            />
            {searching && (
              <span
                className="absolute right-4 top-1/2 -translate-y-1/2 text-xs"
                style={{ color: 'var(--muted)' }}
                aria-live="polite"
              >
                Searching…
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowFilterSheet(true)}
              aria-label={
                activeFilterCount > 0
                  ? `Filter and sort — ${activeFilterCount} active`
                  : 'Filter and sort'
              }
              className="flex items-center gap-1.5 text-xs px-3 rounded-xl"
              style={{
                border: '1px solid var(--border)',
                backgroundColor: activeFilterCount > 0 ? 'var(--accent)' : 'var(--card)',
                color: activeFilterCount > 0 ? '#fff' : 'var(--muted)',
                minHeight: '44px',
              }}
            >
              Filter &amp; Sort
              {activeFilterCount > 0 && (
                <span
                  onClick={e => { e.stopPropagation(); clearAllFilters() }}
                  role="button"
                  aria-label="Clear all filters and sort"
                  className="flex items-center justify-center rounded-full text-xs font-bold leading-none"
                  style={{
                    width: 16,
                    height: 16,
                    backgroundColor: 'rgba(255,255,255,0.3)',
                    cursor: 'pointer',
                  }}
                >
                  ×
                </span>
              )}
            </button>

            <button
              onClick={() => setShowImport(true)}
              className="text-xs px-3 rounded-xl hidden sm:block"
              style={{
                border: '1px solid var(--border)',
                backgroundColor: 'var(--card)',
                color: 'var(--muted)',
                minHeight: '48px',
              }}
            >
              Import from Goodreads
            </button>
          </div>
        </div>

        <div className="mt-2 sm:hidden">
          <button
            onClick={() => setShowImport(true)}
            className="text-xs"
            style={{ color: 'var(--muted)', minHeight: '44px' }}
          >
            Import from Goodreads
          </button>
        </div>
      </section>

      {/* ── Add-to-shelf form ────────────────────────────────────────────────── */}
      {addingBook && (
        <div
          className="rounded-xl p-4"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        >
          <div className="flex items-center gap-3 mb-4">
            {addingBook.cover_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={addingBook.cover_url}
                alt=""
                aria-hidden
                width={32}
                height={48}
                className="rounded shadow shrink-0"
              />
            )}
            <div>
              <p className="font-semibold text-sm">{addingBook.title}</p>
              <p className="text-xs" style={{ color: 'var(--muted)' }}>
                {addingBook.author}
              </p>
            </div>
          </div>
          <ShelfAddSheet
            memberId={memberId}
            bookData={addingBook}
            onSaved={handleAdded}
            onCancel={() => setAddingBook(null)}
          />
        </div>
      )}

      {/* ── Search results ───────────────────────────────────────────────────── */}
      {isSearchActive && !addingBook && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ border: '1px solid var(--border)', backgroundColor: 'var(--card)' }}
        >
          {/* Section 1: On your shelf */}
          {shelfMatches.length > 0 && (
            <section aria-label="On your shelf">
              <p
                className="text-xs uppercase tracking-widest px-4 py-2"
                style={{ color: 'var(--muted)', borderBottom: '1px solid var(--border)' }}
              >
                On your shelf
              </p>
              {shelfMatches.map(entry => (
                <div
                  key={entry.id}
                  className="flex items-center gap-3 px-4 py-3"
                  style={{ borderBottom: '1px solid var(--border)' }}
                >
                  <div className="flex-1 min-w-0">
                    <BookPreviewCompact
                      book={entry.book!}
                      compact
                      href={`/books/${entry.book!.id}?from=books${filterQuery}`}
                      footer={
                        <p className="text-xs" style={{ color: 'var(--muted)' }}>
                          {SHELF_STATE_LABELS[entry.state]}
                          {entry.rating_tier
                            ? ` · ${RATING_TIER_LABELS[entry.rating_tier]}`
                            : ''}
                        </p>
                      }
                    />
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* Section 2: Club reads */}
          {meetingMatches.length > 0 && (
            <section aria-label="Club reads">
              <p
                className="text-xs uppercase tracking-widest px-4 py-2"
                style={{ color: 'var(--muted)', borderBottom: '1px solid var(--border)' }}
              >
                Club reads
              </p>
              {meetingMatches.map(meeting => (
                <div
                  key={meeting.id}
                  className="flex items-center gap-3 px-4 py-3"
                  style={{ borderBottom: '1px solid var(--border)' }}
                >
                  <div className="flex-1 min-w-0">
                    <BookPreviewCompact
                      book={meeting.book!}
                      compact
                      clubStatus={clubStatuses[meeting.book!.id]}
                      footer={
                        <p className="text-xs" style={{ color: 'var(--muted)' }}>
                          {meetingContext(meeting)}
                        </p>
                      }
                    />
                  </div>
                  <button
                    onClick={() => setAddingBook(bookToCandidate(meeting.book!))}
                    className="text-xs shrink-0 px-3 py-1.5 rounded-lg"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: '#fff',
                      minHeight: '36px',
                    }}
                    aria-label={`Add ${meeting.book?.title} to shelf`}
                  >
                    + Add
                  </button>
                </div>
              ))}
            </section>
          )}

          {/* Section 3: Suggested for the club */}
          {suggestionMatches.length > 0 && (
            <section aria-label="Suggested for the club">
              <p
                className="text-xs uppercase tracking-widest px-4 py-2"
                style={{ color: 'var(--muted)', borderBottom: '1px solid var(--border)' }}
              >
                Suggested for the club
              </p>
              {suggestionMatches.map(book => (
                <div
                  key={book.id}
                  className="flex items-center gap-3 px-4 py-3"
                  style={{ borderBottom: '1px solid var(--border)' }}
                >
                  <div className="flex-1 min-w-0">
                    <BookPreviewCompact
                      book={book}
                      compact
                      clubStatus={clubStatuses[book.id]}
                    />
                  </div>
                  <button
                    onClick={() => setAddingBook(bookToCandidate(book))}
                    className="text-xs shrink-0 px-3 py-1.5 rounded-lg"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: '#fff',
                      minHeight: '36px',
                    }}
                    aria-label={`Add ${book.title} to shelf`}
                  >
                    + Add
                  </button>
                </div>
              ))}
            </section>
          )}

          {/* Section 4: Add to your shelf (Google Books) — hidden when filters active */}
          {!hasActiveFilters &&
            (googleFiltered.length > 0 || (!searching && isSearchActive)) && (
              <section aria-label="Add to your shelf">
                <p
                  className="text-xs uppercase tracking-widest px-4 py-2"
                  style={{ color: 'var(--muted)', borderBottom: '1px solid var(--border)' }}
                >
                  Add to your shelf
                </p>
                {googleFiltered.length === 0 && !searching ? (
                  lookupFailed ? (
                    <p role="status" className="px-4 py-3 text-sm" style={{ color: 'var(--muted)' }}>
                      Book search is having trouble — try again in a moment.
                    </p>
                  ) : (
                    <p className="px-4 py-3 text-sm" style={{ color: 'var(--muted)' }}>
                      No other results found.
                    </p>
                  )
                ) : (
                  googleFiltered.map((candidate, i) => {
                    const fakeBook: Book = {
                      id: '',
                      title: candidate.title,
                      author: candidate.author,
                      cover_url: candidate.cover_url,
                      description: candidate.description,
                      source: null,
                      suggested_by: null,
                      suggestion_note: null,
                      is_nonfiction: candidate.is_nonfiction,
                      archived: false,
                      created_at: '',
                    }
                    return (
                      <div
                        key={i}
                        className="flex items-center gap-3 px-4 py-3"
                        style={{ borderBottom: '1px solid var(--border)' }}
                      >
                        <div className="flex-1 min-w-0">
                          <BookPreviewCompact book={fakeBook} compact noLink />
                        </div>
                        <button
                          onClick={() => setAddingBook(candidate)}
                          className="text-xs shrink-0 px-3 py-1.5 rounded-lg"
                          style={{
                            backgroundColor: 'var(--accent)',
                            color: '#fff',
                            minHeight: '36px',
                          }}
                          aria-label={`Add ${candidate.title} to shelf`}
                        >
                          + Add
                        </button>
                      </div>
                    )
                  })
                )}
              </section>
            )}

          {/* All sections empty */}
          {showNoResults && (
            <p
              className="px-4 py-6 text-sm text-center"
              style={{ color: 'var(--muted)' }}
            >
              No books found for &ldquo;{query}&rdquo;.
            </p>
          )}
        </div>
      )}

      {/* ── Shelf list (non-search) ──────────────────────────────────────────── */}
      {!isSearchActive && !addingBook && (
        <>
          {!hasAnyBooks ? (
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              Your shelf is empty — add a book you&rsquo;re reading or want to read.
            </p>
          ) : isDefaultView ? (
            <div className="space-y-8">
              {/* ── Section jump pills (mobile only) ──────────────────────── */}
              {(() => {
                const nonEmptyStates = STATE_ORDER.filter(s => byState[s].length > 0)
                if (nonEmptyStates.length < 2) return null
                return (
                  <div className="sm:hidden sticky top-0 z-10 -mx-4 px-4 py-2" style={{ backgroundColor: 'var(--bg)' }}>
                    <div className="relative">
                      <div
                        className="flex gap-1.5 overflow-x-auto"
                        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                        aria-label="Jump to section"
                        role="navigation"
                      >
                        {nonEmptyStates.map(state => {
                          const isActive = activeJumpSection === state
                          return (
                            <a
                              key={state}
                              href={`#shelf-section-${state}`}
                              onClick={() => setActiveJumpSection(state)}
                              className="text-xs px-3 rounded-full whitespace-nowrap flex-shrink-0 flex items-center"
                              style={{
                                backgroundColor: isActive ? 'var(--accent)' : 'var(--card)',
                                color: isActive ? '#fff' : 'var(--muted)',
                                border: isActive ? 'none' : '1px solid var(--border)',
                                minHeight: '30px',
                              }}
                            >
                              {SHELF_STATE_LABELS[state]}
                            </a>
                          )
                        })}
                        {/* Spacer so last pill clears the fade */}
                        <div className="w-6 flex-shrink-0" aria-hidden="true" />
                      </div>
                      {/* Right-edge fade */}
                      <div
                        className="absolute right-0 top-0 bottom-0 w-8 pointer-events-none"
                        style={{ background: 'linear-gradient(to left, var(--bg) 40%, transparent)' }}
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                )
              })()}

              {STATE_ORDER.map(state => {
                const entries = byState[state]
                if (entries.length === 0) return null

                const isCollapsible = COLLAPSIBLE_STATES.has(state)
                const isExpanded = expanded[state] ?? false
                const showAll =
                  !isCollapsible || isExpanded || entries.length <= COLLAPSE_THRESHOLD
                const displayed = showAll ? entries : entries.slice(0, COLLAPSE_THRESHOLD)
                const hiddenCount = entries.length - COLLAPSE_THRESHOLD

                return (
                  <section key={state} id={`shelf-section-${state}`} aria-label={SHELF_STATE_LABELS[state]}>
                    <h2
                      className="text-xs uppercase tracking-widest mb-3"
                      style={{ color: 'var(--muted)' }}
                    >
                      {SHELF_STATE_LABELS[state]}
                    </h2>
                    <div className="space-y-3">
                      {displayed.map(entry => (
                        <ShelfBookCard
                          key={entry.id}
                          entry={entry}
                          clubStatus={clubStatuses[entry.book_id]}
                          clubReading={clubReadingByBook[entry.book_id]}
                          clubFinished={clubFinishedByBook[entry.book_id]}
                          memberFrom="shelf"
                          filterQuery={filterQuery}
                          onUpdated={handleUpdated}
                          onRemoved={handleRemoved}
                        />
                      ))}
                    </div>
                    {isCollapsible && !isExpanded && entries.length > COLLAPSE_THRESHOLD && (
                      <button
                        onClick={() =>
                          setExpanded(prev => ({ ...prev, [state]: true }))
                        }
                        className="mt-3 text-sm"
                        style={{ color: 'var(--accent)', minHeight: '44px' }}
                      >
                        Show all {entries.length} books
                        <span className="sr-only"> in {SHELF_STATE_LABELS[state]}</span>
                      </button>
                    )}
                    {isCollapsible && isExpanded && hiddenCount > 0 && (
                      <button
                        onClick={() =>
                          setExpanded(prev => ({ ...prev, [state]: false }))
                        }
                        className="mt-3 text-sm"
                        style={{ color: 'var(--muted)', minHeight: '44px' }}
                      >
                        Show fewer
                      </button>
                    )}
                  </section>
                )
              })}
            </div>
          ) : (
            // Flat filtered/sorted list
            <div className="space-y-3">
              {applyFiltersAndSort(shelf).length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--muted)' }}>
                  No books match these filters.
                </p>
              ) : (
                applyFiltersAndSort(shelf).map(entry => (
                  <ShelfBookCard
                    key={entry.id}
                    entry={entry}
                    clubStatus={clubStatuses[entry.book_id]}
                    clubReading={clubReadingByBook[entry.book_id]}
                    clubFinished={clubFinishedByBook[entry.book_id]}
                    memberFrom="shelf"
                          filterQuery={filterQuery}
                    onUpdated={handleUpdated}
                    onRemoved={handleRemoved}
                  />
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* ── Goodreads import ────────────────────────────────────────────────── */}
      {showImport && memberId && (
        <GoodreadsImportFlow
          currentShelf={shelf}
          onImportComplete={handleImportComplete}
          onDismiss={() => setShowImport(false)}
        />
      )}

      {/* ── Filter/Sort sheet ────────────────────────────────────────────────── */}
      {showFilterSheet && (
        <FilterSortSheet
          filterStates={filterStates}
          onFilterStatesChange={setFilterStates}
          filterFiction={filterFiction}
          onFilterFictionChange={setFilterFiction}
          filterRatingTiers={filterRatingTiers}
          onFilterRatingTiersChange={setFilterRatingTiers}
          sortOptions={SORT_OPTIONS}
          sortBy={sortBy}
          onSortByChange={v => setSortBy(v as ShelfSortBy)}
          onClearAll={clearAllFilters}
          onClose={() => setShowFilterSheet(false)}
        />
      )}
    </div>
  )
}
