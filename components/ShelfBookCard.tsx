'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { SHELF_STATE_LABELS, RATING_TIER_LABELS } from '@/lib/types'
import type { ShelfEntry, ClubStatus } from '@/lib/types'
import BookPreview from './BookPreview'
import { ERROR_CODES, failureBody, failureMessage } from '@/lib/shared-messages'
import ShelfAddSheet from './ShelfAddSheet'
import ReadStatus from './ReadStatus'
import type { ReadStatusMember } from './ReadStatus'

function formatSocialLine(
  reading: ReadStatusMember[],
  finished: ReadStatusMember[]
): string | null {
  const r = reading.length
  const f = finished.length
  if (r === 0 && f === 0) return null
  if (r === 1 && f === 1) return `${reading[0].name} is reading · ${finished[0].name} has read`
  if (r === 1 && f > 1) return `${reading[0].name} is reading · ${f} have read`
  if (r > 1 && f > 0) return `${r} reading · ${f} have read`
  if (r === 1) return `${reading[0].name} is reading`
  if (r > 1) return `${r} reading`
  if (f === 1) return `${finished[0].name} has read`
  return `${f} have read`
}

export default function ShelfBookCard({
  entry,
  clubStatus,
  clubReading,
  clubFinished,
  memberFrom,
  filterQuery = '',
  onUpdated,
  onRemoved,
}: {
  entry: ShelfEntry
  clubStatus?: ClubStatus
  clubReading?: ReadStatusMember[]
  clubFinished?: ReadStatusMember[]
  memberFrom?: string
  /** The shelf's active filter params, pre-encoded as `&key=value…`, threaded
   *  onto book links so the breadcrumb can restore the filtered view (#101). */
  filterQuery?: string
  onUpdated: (updated: ShelfEntry) => void
  onRemoved: (id: string) => void
}) {
  const router = useRouter()
  const book = entry.book
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [suggesting, setSuggesting] = useState(false)
  const [suggestError, setSuggestError] = useState<string | null>(null)

  async function handleSuggest() {
    setSuggesting(true)
    setSuggestError(null)
    const res = await fetch(`/api/books/${book!.id}/suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        alreadyRead: entry.state === 'read',
      }),
    })
    if (!res.ok) {
      setSuggestError(
        failureMessage(await failureBody(res), 'The book wasn\'t suggested, so nothing has changed. Select Suggest for book club again.', {
          // Retrying is safe: the book stays suggested and the interest upserts.
          [ERROR_CODES.suggestedWithoutInterest]: 'The book is now suggested to the club, but your interest in it wasn\'t recorded. Select Suggest for book club again to record it.',
        }),
      )
      setSuggesting(false)
      return
    }
    setSuggesting(false)
    router.refresh()
  }

  if (!book) return null

  async function handleRemove() {
    setRemoving(true)
    setRemoveError(null)
    const res = await fetch(`/api/shelf/entries/${entry.id}`, {
      method: 'DELETE',
    })
    if (res.ok) {
      onRemoved(entry.id)
    } else {
      setRemoveError(
        failureMessage(await failureBody(res), 'The book wasn\'t removed, so it\'s still on your shelf. Select Remove from shelf again.', {
          [ERROR_CODES.shelfEntryNotFound]: 'This book was already removed from your shelf.',
        }),
      )
      setRemoving(false)
    }
  }

  const metaNode = (
    <>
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
        {!entry.is_visible_to_club && (
          <span className="text-xs" style={{ color: 'var(--muted)' }} aria-label="Visible only to you">
            · 🔒 Just me
          </span>
        )}
      </div>
      {entry.personal_note && (
        <p className="text-xs mt-1.5 italic" style={{ color: 'var(--muted)' }}>
          &ldquo;{entry.personal_note}&rdquo;
        </p>
      )}
      {entry.tags && entry.tags.length > 0 && (
        <ul className="flex flex-wrap gap-1 mt-1.5" aria-label="Tags">
          {entry.tags.map(tag => (
            <li
              key={tag.id}
              className="text-xs px-2 py-0.5 rounded-full flex items-center gap-1"
              style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', color: 'var(--muted)' }}
            >
              {!tag.is_public && <span aria-label="Private" title="Private">🔒</span>}
              {tag.name}
            </li>
          ))}
        </ul>
      )}
      {clubFinished && clubFinished.length > 0 && (
        <ReadStatus
          members={clubFinished}
          singular="has read this"
          plural="have read this"
          bookHref={`/books/${book.id}?from=books${filterQuery}`}
          memberFrom={memberFrom}
        />
      )}
    </>
  )

  const actionsNode = (
    <div className="space-y-2">
      <div className="flex items-center gap-4">
        <button
          onClick={() => setEditing(true)}
          className="text-xs"
          style={{ color: 'var(--muted)', minHeight: '44px' }}
          aria-label={`Edit ${book.title} shelf entry`}
        >
          Edit
        </button>
        <button
          onClick={handleRemove}
          disabled={removing}
          className="text-xs disabled:opacity-50"
          style={{ color: 'var(--muted)', minHeight: '44px' }}
          aria-label={`Remove ${book.title} from shelf`}
        >
          {removing ? 'Removing…' : 'Remove from shelf'}
        </button>
        {!clubStatus && (
          <button
            onClick={handleSuggest}
            disabled={suggesting}
            className="text-xs disabled:opacity-50"
            style={{ color: 'var(--muted)', minHeight: '44px' }}
            aria-label={`Suggest ${book.title} for book club`}
          >
            {suggesting ? 'Suggesting…' : 'Suggest for book club'}
          </button>
        )}
      </div>
      {removeError && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{removeError}</p>
      )}
      {suggestError && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{suggestError}</p>
      )}
    </div>
  )

  const genre = book.is_nonfiction ? 'Non-fiction' : 'Fiction'
  const socialLine = formatSocialLine(clubReading ?? [], clubFinished ?? [])

  return (
    <>
      {/* ── Mobile compact card ─────────────────────────────────────────────── */}
      <Link
        href={`/books/${book.id}?from=books${filterQuery}`}
        className="sm:hidden flex items-center gap-3 rounded-xl p-3"
        style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        aria-label={`${book.title} by ${book.author}`}
      >
        {book.cover_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={book.cover_url}
            alt=""
            aria-hidden="true"
            className="rounded flex-shrink-0"
            style={{ width: 44, height: 60, objectFit: 'cover' }}
          />
        ) : (
          <div
            className="rounded flex-shrink-0"
            style={{ width: 44, height: 60, backgroundColor: 'var(--border)' }}
            aria-hidden="true"
          />
        )}
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-sm leading-snug truncate" style={{ color: 'var(--foreground)' }}>
            {book.title}
          </p>
          <p className="text-xs mb-1.5" style={{ color: 'var(--muted)' }}>
            {book.author} · {genre}
          </p>
          {socialLine && (
            <p className="text-xs" style={{ color: 'var(--muted)' }}>
              {socialLine}
            </p>
          )}
        </div>
      </Link>

      {/* ── Desktop full card ───────────────────────────────────────────────── */}
      <div className="hidden sm:block">
        <BookPreview
          book={book}
          clubStatus={clubStatus}
          meta={metaNode}
          actions={actionsNode}
          href={`/books/${book.id}?from=books${filterQuery}`}
        />
        {editing && (
          <div className="mt-4 pt-4" style={{ borderTop: '1px solid var(--border)' }}>
            <ShelfAddSheet
              initialEntry={entry}
              onSaved={updated => {
                onUpdated(updated)
                setEditing(false)
              }}
              onCancel={() => setEditing(false)}
            />
          </div>
        )}
      </div>
    </>
  )
}
