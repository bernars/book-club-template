'use client'

import { useState, useEffect, Suspense, Fragment } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { libraryUrl, libraryAuthorUrl } from '@/lib/utils'
import { useClubSettings } from '@/lib/ClubSettingsContext'
import {
  SHELF_STATE_LABELS,
  RATING_TIER_LABELS,
} from '@/lib/types'
import type { Book, Meeting, ShelfEntry, ShelfState, RatingTier, ClubStatus } from '@/lib/types'
import { useMember } from '@/lib/MemberContext'
import { getShelfForMember } from '@/lib/data'
import SignInPrompt from './SignInPrompt'
import ShelfAddSheet from './ShelfAddSheet'
import ReadStatus from './ReadStatus'
import TagInput from './TagInput'
import BookClubContext from './BookClubContext'
import ShelfEntryFields from './ShelfEntryFields'

// ── Types ──────────────────────────────────────────────────────────────────────

type FinishingStep = 'rating' | 'note' | 'suggest' | 'done'

const STATES: ShelfState[] = [
  'currently_reading',
  'want_to_read',
  'on_pause',
  'read',
  'left_behind',
]
const RATING_TIERS: RatingTier[] = [1, 2, 3, 4, 5]

// ── Props ──────────────────────────────────────────────────────────────────────

interface Props {
  book: Book
  upcomingMeeting: Meeting | null
  pastMeeting: Meeting | null
  isUpForVote: boolean
  activeVoteRoundId?: string | null
  isInSuggestionPool: boolean
  clubStatus?: ClubStatus
  clubEntries: ShelfEntry[]
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function BookPageView({
  book,
  upcomingMeeting,
  pastMeeting,
  isUpForVote,
  activeVoteRoundId = null,
  isInSuggestionPool,
  clubStatus,
  clubEntries,
}: Props) {
  const { memberId, isLoadingAuth } = useMember()

  // Shelf entry state
  const [entry, setEntry] = useState<ShelfEntry | null>(null)
  const [loadingEntry, setLoadingEntry] = useState(true)

  // Finishing moment
  const [finishingStep, setFinishingStep] = useState<FinishingStep | null>(null)
  const [pendingRating, setPendingRating] = useState<RatingTier | null>(null)
  const [pendingNote, setPendingNote] = useState('')

  // Saving state changes
  const [savingState, setSavingState] = useState(false)
  const [savingFinish, setSavingFinish] = useState(false)

  const isClubBook = !!(upcomingMeeting || pastMeeting || isUpForVote)

  useEffect(() => {
    if (isLoadingAuth || !memberId) {
      setLoadingEntry(false)
      return
    }
    getShelfForMember(memberId, { bookId: book.id }).then(entries => {
      setEntry(entries[0] ?? null)
      setLoadingEntry(false)
    })
  }, [memberId, isLoadingAuth, book.id])

  // ── State change handler ─────────────────────────────────────────────────────

  async function handleStateChange(newState: ShelfState) {
    if (!memberId || !entry) return
    if (newState === entry.state) return

    const wasFinishable = entry.state === 'read' || entry.state === 'left_behind'
    const isFinishable = newState === 'read' || newState === 'left_behind'

    setSavingState(true)
    const res = await fetch(`/api/shelf/entries/${entry.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: newState,
        ...(!isFinishable && wasFinishable ? { rating_tier: null } : {}),
      }),
    })
    setSavingState(false)

    if (!res.ok) return
    const json = await res.json()
    const updated = json.entry as ShelfEntry
    setEntry(updated)

    if (isFinishable && !wasFinishable) {
      setPendingRating(null)
      setPendingNote('')
      setFinishingStep('rating')
    } else {
      setFinishingStep(null)
    }
  }

  // ── Finishing moment navigation ──────────────────────────────────────────────

  function advanceFromRating() {
    setFinishingStep('note')
  }

  function advanceFromNote() {
    setFinishingStep(isClubBook ? 'done' : 'suggest')
  }

  async function finishMoment() {
    if (!entry || !memberId) {
      setFinishingStep('done')
      return
    }
    if (!pendingRating && !pendingNote.trim()) {
      setFinishingStep('done')
      return
    }
    setSavingFinish(true)
    const res = await fetch(`/api/shelf/entries/${entry.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rating_tier: pendingRating ?? null,
        personal_note: pendingNote.trim() || null,
      }),
    })
    setSavingFinish(false)
    if (res.ok) {
      const json = await res.json()
      setEntry(json.entry as ShelfEntry)
    }
    setFinishingStep('done')
  }

  // ── Loading state ─────────────────────────────────────────────────────────────

  if (isLoadingAuth || loadingEntry) {
    return (
      <div className="max-w-lg mx-auto px-4 py-8">
        <p className="text-sm" style={{ color: 'var(--muted)' }}>Loading…</p>
      </div>
    )
  }

  // ── Other members' visible entries for this book, grouped by state ─────────

  const otherMembersEntries = clubEntries.filter(e => e.member_id !== memberId)

  function membersForState(state: ShelfState) {
    return otherMembersEntries
      .filter(e => e.state === state && e.member)
      .map(e => ({ id: e.member!.id, name: e.member!.name }))
  }

  const readMembers = membersForState('read')
  const readingMembers = membersForState('currently_reading')
  const wantToReadMembers = membersForState('want_to_read')

  const showFinishingMoment = finishingStep !== null && finishingStep !== 'done'

  return (
    <div className="max-w-lg mx-auto px-4 py-8 space-y-6">
      {/* Breadcrumb */}
      <Suspense fallback={<div style={{ minHeight: '24px' }} />}>
        <BookBreadcrumb
          bookTitle={book.title}
          upcomingMeeting={upcomingMeeting}
          pastMeeting={pastMeeting}
          isUpForVote={isUpForVote}
          isInSuggestionPool={isInSuggestionPool}
        />
      </Suspense>

      {/* Book header */}
      <BookHeader book={book} />

      {/* Description */}
      {book.description && (
        <p className="text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>
          {book.description}
        </p>
      )}

      {/* ── Shelf section ────────────────────────────────────────────────────── */}
      {!memberId ? (
        <SignInPrompt action="manage your shelf" />
      ) : !entry ? (
        <AddToShelfSection
          book={book}
          memberId={memberId}
          onAdded={e => setEntry(e)}
        />
      ) : (
        <section aria-label="Your shelf">
          {/* State selector */}
          <div className="space-y-3">
            <p className="text-xs" style={{ color: 'var(--muted)' }}>
              Where is this on your shelf?
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Shelf state">
              {STATES.map(s => (
                <button
                  key={s}
                  onClick={() => handleStateChange(s)}
                  disabled={savingState}
                  className="text-xs px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                  style={{
                    backgroundColor: entry.state === s ? 'var(--accent)' : 'transparent',
                    color: entry.state === s ? '#fff' : 'var(--muted)',
                    border: entry.state === s ? 'none' : '1px solid var(--border)',
                    minHeight: '44px',
                  }}
                  aria-pressed={entry.state === s}
                >
                  {SHELF_STATE_LABELS[s]}
                </button>
              ))}
            </div>
          </div>

          {/* Finishing moment */}
          {showFinishingMoment && (
            <FinishingMoment
              step={finishingStep!}
              pendingRating={pendingRating}
              pendingNote={pendingNote}
              saving={savingFinish}
              onSelectRating={setPendingRating}
              onChangeNote={setPendingNote}
              onAdvanceFromRating={advanceFromRating}
              onAdvanceFromNote={advanceFromNote}
              onFinish={finishMoment}
              isClubBook={isClubBook}
            />
          )}

          {/* Entry fields, each editable in place */}
          {!showFinishingMoment && (
            <ShelfEntryFields
              entry={entry}
              bookTitle={book.title}
              onChange={setEntry}
            />
          )}

          {/* Tags */}
          {!showFinishingMoment && (
            <div className="mt-4 pt-4" style={{ borderTop: '1px solid var(--border)' }}>
              <p className="text-xs font-medium mb-2" style={{ color: 'var(--muted)' }}>Tags</p>
              <TagInput
                shelfEntryId={entry.id}
                memberId={memberId}
                initialTags={entry.tags ?? []}
                onChange={tags => setEntry(e => e ? { ...e, tags } : e)}
              />
            </div>
          )}

          {/* Remove */}
          {!showFinishingMoment && (
            <div className="mt-4">
              <RemoveButton
                entryId={entry.id}
                bookTitle={book.title}
                onRemoved={() => setEntry(null)}
              />
            </div>
          )}
        </section>
      )}

      {/* ── Club context ─────────────────────────────────────────────────────── */}
      <BookClubContext
        book={book}
        memberId={memberId}
        clubStatus={clubStatus}
        upcomingMeeting={upcomingMeeting}
        pastMeeting={pastMeeting}
        activeVoteRoundId={activeVoteRoundId}
      />

      {/* ── On members' shelves ───────────────────────────────────────────────── */}
      {(readMembers.length > 0 || readingMembers.length > 0 || wantToReadMembers.length > 0) && (
        <section aria-label="On members' shelves">
          <h2
            className="text-xs uppercase tracking-widest mb-3"
            style={{ color: 'var(--muted)' }}
          >
            On members&rsquo; shelves
          </h2>
          <div
            className="rounded-xl px-4 py-3 space-y-1"
            style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
          >
            <ReadStatus members={readMembers} singular="has read this" plural="have read this" />
            <ReadStatus members={readingMembers} singular="is reading this" plural="are reading this" />
            <ReadStatus members={wantToReadMembers} singular="wants to read this" plural="want to read this" />
          </div>
        </section>
      )}
    </div>
  )
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function BookBreadcrumb({
  bookTitle,
  upcomingMeeting,
  pastMeeting,
  isUpForVote,
  isInSuggestionPool,
}: {
  bookTitle: string
  upcomingMeeting: Meeting | null
  pastMeeting: Meeting | null
  isUpForVote: boolean
  isInSuggestionPool: boolean
}) {
  const searchParams = useSearchParams()
  const from = searchParams.get('from')

  let crumbs: { label: string; href: string }[]
  if (from === 'meetings') {
    crumbs = [{ label: 'Meetings', href: '/meetings' }]
  } else if (from === 'club') {
    // Came from the Club Books tab — return there regardless of the book's
    // status, so the tab the user was on stays in focus. Preserve the Club
    // filter params (threaded onto the link that brought us here) so the
    // filtered view is restored, not reset to defaults.
    const clubParams = new URLSearchParams({ tab: 'club' })
    for (const key of ['within', 'fiction', 'unweighed'] as const) {
      const val = searchParams.get(key)
      if (val) clubParams.set(key, val)
    }
    const clubHref = `/books?${clubParams.toString()}`
    crumbs = [
      { label: 'Books', href: clubHref },
      { label: 'Club Books', href: clubHref },
    ]
  } else if (from === 'books') {
    // Came from My Book Shelf — return there regardless of the book's status,
    // the same way `from=club` works. Without this, a club book opened from the
    // shelf falls through to status inference and strands you on Meetings.
    // Shelf is the default tab, so no `tab` param. Preserve the shelf filters
    // threaded onto the link that brought us here.
    const shelfParams = new URLSearchParams()
    for (const key of ['states', 'fiction', 'ratings', 'sort'] as const) {
      const val = searchParams.get(key)
      if (val) shelfParams.set(key, val)
    }
    const query = shelfParams.toString()
    const shelfHref = `/books${query ? `?${query}` : ''}`
    crumbs = [
      { label: 'Books', href: shelfHref },
      { label: 'My Book Shelf', href: shelfHref },
    ]
  } else if (isUpForVote || isInSuggestionPool) {
    crumbs = [
      { label: 'Books', href: '/books' },
      { label: 'Club Suggestions', href: '/books' },
    ]
  } else if (upcomingMeeting) {
    crumbs = [
      { label: 'Books', href: '/books' },
      { label: 'Coming Up', href: '/meetings' },
    ]
  } else if (pastMeeting) {
    crumbs = [{ label: 'Meetings', href: '/meetings' }]
  } else {
    crumbs = [
      { label: 'Books', href: '/books' },
      { label: 'My Book Shelf', href: '/books' },
    ]
  }

  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex items-center gap-2 text-sm flex-wrap" style={{ color: 'var(--muted)' }}>
        {crumbs.map((crumb, i) => (
          <Fragment key={i}>
            <li>
              <Link
                href={crumb.href}
                className="hover:underline"
                style={{ color: 'inherit' }}
              >
                {crumb.label}
              </Link>
            </li>
            <li aria-hidden="true">›</li>
          </Fragment>
        ))}
        <li aria-current="page" style={{ color: 'var(--foreground)' }}>
          {bookTitle}
        </li>
      </ol>
    </nav>
  )
}

function BookHeader({ book }: { book: Book }) {
  const settings = useClubSettings()
  return (
    <div className="flex items-start gap-4">
      {book.cover_url && (
        <Image
          src={book.cover_url}
          alt=""
          aria-hidden
          width={64}
          height={96}
          className="rounded shadow shrink-0"
          unoptimized
        />
      )}
      <div className="min-w-0">
        <h1 className="text-xl font-semibold leading-tight" style={{ color: 'var(--foreground)' }}>
          {book.title}
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--muted)' }}>
          by{' '}
          {libraryAuthorUrl(settings, book.author) ? (
            <a
              href={libraryAuthorUrl(settings, book.author) as string}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
              style={{ color: 'inherit' }}
            >
              {book.author}
            </a>
          ) : (
            book.author
          )}
        </p>
        {libraryUrl(settings, book.title, book.author) && (
          <a
            href={libraryUrl(settings, book.title, book.author) as string}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs hover:underline mt-1 inline-block"
            style={{ color: 'var(--muted)', minHeight: '44px', lineHeight: '44px' }}
          >
            Find at the library ↗
          </a>
        )}
      </div>
    </div>
  )
}

function AddToShelfSection({
  book,
  memberId,
  onAdded,
}: {
  book: Book
  memberId: string
  onAdded: (entry: ShelfEntry) => void
}) {
  const [adding, setAdding] = useState(false)

  if (!adding) {
    return (
      <button
        onClick={() => setAdding(true)}
        className="text-sm px-4 py-2 rounded-lg"
        style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
      >
        + Add to shelf
      </button>
    )
  }

  return (
    <div className="pt-2">
      <ShelfAddSheet
        memberId={memberId}
        bookData={{
          title: book.title,
          author: book.author,
          cover_url: book.cover_url ?? null,
          description: book.description ?? null,
          is_nonfiction: book.is_nonfiction,
        }}
        onSaved={entry => onAdded(entry)}
        onCancel={() => setAdding(false)}
      />
    </div>
  )
}

function RemoveButton({
  entryId,
  bookTitle,
  onRemoved,
}: {
  entryId: string
  bookTitle: string
  onRemoved: () => void
}) {
  const [removing, setRemoving] = useState(false)

  async function handleRemove() {
    setRemoving(true)
    const res = await fetch(`/api/shelf/entries/${entryId}`, {
      method: 'DELETE',
    })
    if (res.ok) {
      onRemoved()
    } else {
      setRemoving(false)
    }
  }

  return (
    <button
      onClick={handleRemove}
      disabled={removing}
      className="text-sm disabled:opacity-50"
      style={{ color: 'var(--muted)', minHeight: '44px' }}
      aria-label={`Remove ${bookTitle} from shelf`}
    >
      {removing ? 'Removing…' : 'Remove from shelf'}
    </button>
  )
}

function FinishingMoment({
  step,
  pendingRating,
  pendingNote,
  saving,
  onSelectRating,
  onChangeNote,
  onAdvanceFromRating,
  onAdvanceFromNote,
  onFinish,
  isClubBook,
}: {
  step: FinishingStep
  pendingRating: RatingTier | null
  pendingNote: string
  saving: boolean
  onSelectRating: (t: RatingTier | null) => void
  onChangeNote: (n: string) => void
  onAdvanceFromRating: () => void
  onAdvanceFromNote: () => void
  onFinish: () => void
  isClubBook: boolean
}) {
  return (
    <div
      className="mt-4 rounded-xl p-4 space-y-4"
      style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
    >
      {step === 'rating' && (
        <div className="space-y-3">
          <p className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>
            How did it land?
          </p>
          <div className="flex flex-col gap-1">
            {RATING_TIERS.map(tier => (
              <button
                key={tier}
                onClick={() => onSelectRating(pendingRating === tier ? null : tier)}
                className="text-xs px-3 py-2 rounded-lg text-left transition-colors"
                style={{
                  backgroundColor: pendingRating === tier ? 'var(--accent)' : 'transparent',
                  color: pendingRating === tier ? '#fff' : 'var(--muted)',
                  border: pendingRating === tier ? 'none' : '1px solid var(--border)',
                  minHeight: '44px',
                }}
                aria-pressed={pendingRating === tier}
              >
                {RATING_TIER_LABELS[tier]}
              </button>
            ))}
          </div>
          <div className="flex gap-3">
            {pendingRating && (
              <button
                onClick={onAdvanceFromRating}
                className="text-sm px-4 py-2 rounded-lg"
                style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
              >
                Next
              </button>
            )}
            <button
              onClick={onAdvanceFromRating}
              className="text-sm"
              style={{ color: 'var(--muted)', minHeight: '44px' }}
            >
              Skip
            </button>
          </div>
        </div>
      )}

      {step === 'note' && (
        <div className="space-y-3">
          <p className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>
            Say more…
          </p>
          <textarea
            value={pendingNote}
            onChange={e => onChangeNote(e.target.value)}
            placeholder="Your thoughts, a quote you loved, why you picked it up…"
            rows={3}
            className="w-full text-xs rounded-lg p-2 resize-none"
            style={{
              border: '1px solid var(--border)',
              backgroundColor: 'var(--background)',
              color: 'inherit',
            }}
            aria-label="Book note"
          />
          <div className="flex gap-3">
            {pendingNote.trim() && (
              <button
                onClick={onAdvanceFromNote}
                className="text-sm px-4 py-2 rounded-lg"
                style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
              >
                Next
              </button>
            )}
            <button
              onClick={onAdvanceFromNote}
              className="text-sm"
              style={{ color: 'var(--muted)', minHeight: '44px' }}
            >
              Skip
            </button>
          </div>
        </div>
      )}

      {step === 'suggest' && !isClubBook && (
        <div className="space-y-3">
          <p className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>
            Want to suggest this to the club?
          </p>
          <div className="flex gap-3 flex-wrap">
            <Link
              href="/books"
              onClick={onFinish}
              className="text-sm px-4 py-2 rounded-lg inline-block"
              style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px', lineHeight: '28px' }}
            >
              Take me there
            </Link>
            <button
              onClick={onFinish}
              disabled={saving}
              className="text-sm disabled:opacity-50"
              style={{ color: 'var(--muted)', minHeight: '44px' }}
            >
              {saving ? 'Saving…' : 'Skip'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

