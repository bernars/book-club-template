'use client'

import { Suspense, useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import type { Member, ShelfEntry, ShelfState, ClubStatus, Meeting, Book } from '@/lib/types'
import { SHELF_STATE_LABELS, RATING_TIER_LABELS } from '@/lib/types'
import { useMember } from '@/lib/MemberContext'
import BookPreview from './BookPreview'
import BookPreviewCompact from './BookPreviewCompact'
import SignInPrompt from './SignInPrompt'

function MemberBreadcrumbInner({ memberName }: { memberName: string }) {
  const searchParams = useSearchParams()
  const from = searchParams.get('from')

  const crumbs =
    from === 'club'
      ? [{ label: 'Books', href: '/books' }, { label: 'Club Books', href: '/books?tab=club' }]
      : from === 'shelf'
        ? [{ label: 'Books', href: '/books' }, { label: 'My Book Shelf', href: '/books' }]
        : [{ label: 'Books', href: '/books' }]

  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex items-center gap-1 text-sm flex-wrap" style={{ color: 'var(--muted)' }}>
        {crumbs.map((crumb, i) => (
          <li key={crumb.href + i} className="flex items-center gap-1">
            <Link href={crumb.href} className="hover:underline" style={{ color: 'var(--muted)', minHeight: '44px', display: 'inline-flex', alignItems: 'center' }}>
              {crumb.label}
            </Link>
            <span aria-hidden="true">/</span>
          </li>
        ))}
        <li>
          <span>{memberName}{"\u2019"}s Book Shelf</span>
        </li>
      </ol>
    </nav>
  )
}

function MemberBreadcrumb({ memberName }: { memberName: string }) {
  return (
    <Suspense fallback={
      <nav aria-label="Breadcrumb">
        <ol className="flex items-center gap-1 text-sm" style={{ color: 'var(--muted)' }}>
          <li className="flex items-center gap-1">
            <Link href="/books" className="hover:underline" style={{ color: 'var(--muted)', minHeight: '44px', display: 'inline-flex', alignItems: 'center' }}>
              Books
            </Link>
            <span aria-hidden="true">/</span>
          </li>
          <li><span>{memberName}{"\u2019"}s Book Shelf</span></li>
        </ol>
      </nav>
    }>
      <MemberBreadcrumbInner memberName={memberName} />
    </Suspense>
  )
}

// Shelf sections shown in the grouped list (currently_reading is featured separately)
const GROUPED_STATE_ORDER: ShelfState[] = [
  'want_to_read',
  'on_pause',
  'read',
  'left_behind',
]

const COLLAPSE_THRESHOLD = 6
const COLLAPSIBLE_STATES = new Set<ShelfState>(['read', 'left_behind'])

interface MemberShelfViewProps {
  member: Member
  shelf: ShelfEntry[]
  clubStatuses?: Record<string, ClubStatus>
  hosted?: Meeting[]
  suggested?: Book[]
}

export default function MemberShelfView({
  member,
  shelf,
  clubStatuses = {},
  hosted = [],
  suggested = [],
}: MemberShelfViewProps) {
  const { memberId, isLoadingAuth } = useMember()
  const router = useRouter()
  const [expanded, setExpanded] = useState<Partial<Record<ShelfState, boolean>>>({})

  useEffect(() => {
    if (!isLoadingAuth && memberId === member.id) {
      router.replace('/books')
    }
  }, [isLoadingAuth, memberId, member.id, router])

  if (isLoadingAuth || memberId === member.id) {
    return (
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Loading…
      </p>
    )
  }

  if (!memberId) {
    return <SignInPrompt action={`view ${member.name}'s shelf`} />
  }

  // ── Derived data ─────────────────────────────────────────────────────────────

  const currentlyReading = shelf.filter(e => e.state === 'currently_reading' && e.book)

  const lovedBooks = shelf
    .filter(e => e.book && e.rating_tier !== null && (e.rating_tier ?? 0) >= 4)
    .sort((a, b) => {
      const ratingDiff = (b.rating_tier ?? 0) - (a.rating_tier ?? 0)
      if (ratingDiff !== 0) return ratingDiff
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    })
    .slice(0, 4)

  const byState = Object.fromEntries(
    GROUPED_STATE_ORDER.map(s => [s, shelf.filter(e => e.state === s && e.book)])
  ) as Record<ShelfState, ShelfEntry[]>

  // ── Stats line ───────────────────────────────────────────────────────────────

  const readCount = shelf.filter(e => e.state === 'read').length
  const stats: string[] = []
  if (readCount > 0) stats.push(`Read ${readCount} book${readCount === 1 ? '' : 's'}`)
  if (hosted.length > 0) stats.push(`Hosted ${hosted.length} meeting${hosted.length === 1 ? '' : 's'}`)
  if (suggested.length > 0) stats.push(`Suggested ${suggested.length} for the club`)

  const hasAnyContent = shelf.length > 0 || suggested.length > 0

  return (
    <div className="space-y-8">

      {/* Breadcrumb */}
      <MemberBreadcrumb memberName={member.name} />

      {/* Heading + stats */}
      <div>
        <h1 className="text-3xl font-bold" style={{ color: 'var(--accent)' }}>
          {member.name}{"'"}s Book Shelf
        </h1>
        {stats.length > 0 && (
          <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
            {stats.join(' · ')}
          </p>
        )}
      </div>

      {/* Empty state */}
      {!hasAnyContent && (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {member.name} hasn{"'"}t shared any books yet.
        </p>
      )}

      {/* Currently Reading — featured */}
      {currentlyReading.length > 0 && (
        <section aria-label="Currently reading">
          <h2 className="text-xs uppercase tracking-widest mb-3" style={{ color: 'var(--muted)' }}>
            Currently Reading
          </h2>
          <div className="space-y-3">
            {currentlyReading.map(entry => (
              <BookPreview
                key={entry.id}
                book={entry.book!}
                clubStatus={clubStatuses[entry.book_id]}
                href={`/books/${entry.book!.id}?from=books`}
              />
            ))}
          </div>
        </section>
      )}

      {/* What [Name] loves */}
      {lovedBooks.length > 0 && (
        <section aria-label={`What ${member.name} loves`}>
          <h2 className="text-xs uppercase tracking-widest mb-3" style={{ color: 'var(--muted)' }}>
            What {member.name} loves
          </h2>
          <ul className="flex gap-3 flex-wrap" role="list">
            {lovedBooks.map(entry => (
              <li key={entry.id}>
                <Link
                  href={`/books/${entry.book!.id}?from=books`}
                  aria-label={`${entry.book!.title} by ${entry.book!.author}`}
                  style={{ display: 'block', minHeight: '44px' }}
                >
                  {entry.book!.cover_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={entry.book!.cover_url}
                      alt=""
                      width={56}
                      height={84}
                      className="rounded shadow"
                      style={{ width: 56, height: 84, objectFit: 'cover' }}
                    />
                  ) : (
                    <div
                      className="rounded"
                      style={{ width: 56, height: 84, backgroundColor: 'var(--border)' }}
                    />
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Grouped shelf sections */}
      {GROUPED_STATE_ORDER.map(state => {
        const entries = byState[state]
        if (entries.length === 0) return null

        const isCollapsible = COLLAPSIBLE_STATES.has(state)
        const isExpanded = expanded[state] ?? false
        const showAll = !isCollapsible || isExpanded || entries.length <= COLLAPSE_THRESHOLD
        const displayed = showAll ? entries : entries.slice(0, COLLAPSE_THRESHOLD)
        const hiddenCount = entries.length - COLLAPSE_THRESHOLD

        return (
          <section key={state} aria-label={SHELF_STATE_LABELS[state]}>
            <h2
              className="text-xs uppercase tracking-widest mb-3"
              style={{ color: 'var(--muted)' }}
            >
              {SHELF_STATE_LABELS[state]}
            </h2>
            <div className="space-y-3">
              {displayed.map(entry => {
                const publicTags = (entry.tags ?? []).filter(t => t.is_public)
                const meta = (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="text-xs px-2 py-0.5 rounded-full"
                        style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', color: 'var(--muted)' }}
                      >
                        {SHELF_STATE_LABELS[entry.state]}
                      </span>
                      {entry.rating_tier && (
                        <span className="text-xs" style={{ color: 'var(--muted)' }}>
                          · {RATING_TIER_LABELS[entry.rating_tier]}
                        </span>
                      )}
                    </div>
                    {publicTags.length > 0 && (
                      <ul className="flex flex-wrap gap-1" aria-label="Tags">
                        {publicTags.map(tag => (
                          <li
                            key={tag.id}
                            className="text-xs px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', color: 'var(--muted)' }}
                          >
                            {tag.name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
                return (
                  <BookPreview
                    key={entry.id}
                    book={entry.book!}
                    clubStatus={clubStatuses[entry.book_id]}
                    meta={meta}
                    href={`/books/${entry.book!.id}?from=books`}
                  />
                )
              })}
            </div>
            {isCollapsible && !isExpanded && entries.length > COLLAPSE_THRESHOLD && (
              <button
                onClick={() => setExpanded(prev => ({ ...prev, [state]: true }))}
                className="mt-3 text-sm"
                style={{ color: 'var(--accent)', minHeight: '44px' }}
              >
                Show all {entries.length} books
                <span className="sr-only"> in {SHELF_STATE_LABELS[state]}</span>
              </button>
            )}
            {isCollapsible && isExpanded && hiddenCount > 0 && (
              <button
                onClick={() => setExpanded(prev => ({ ...prev, [state]: false }))}
                className="mt-3 text-sm"
                style={{ color: 'var(--muted)', minHeight: '44px' }}
              >
                Show fewer
              </button>
            )}
          </section>
        )
      })}

      {/* Suggested for the club */}
      {suggested.length > 0 && (
        <section aria-label="Suggested for the club">
          <h2
            className="text-xs uppercase tracking-widest mb-3"
            style={{ color: 'var(--muted)' }}
          >
            Suggested for the club
          </h2>
          <div className="space-y-3">
            {suggested.map(book => (
              <BookPreviewCompact
                key={book.id}
                book={book}
                clubStatus={clubStatuses[book.id]}
              />
            ))}
          </div>
        </section>
      )}

    </div>
  )
}
