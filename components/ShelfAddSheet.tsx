'use client'

import { useState } from 'react'
import { useClubToday } from '@/lib/ClubSettingsContext'
import { SHELF_STATE_LABELS, RATING_TIER_LABELS } from '@/lib/types'
import type { ShelfEntry, ShelfState, RatingTier, Tag } from '@/lib/types'
import type { BookCandidate } from '@/app/api/books/lookup/route'
import TagInput from './TagInput'
import { ERROR_CODES, failureBody, failureMessage } from '@/lib/shared-messages'

const STATES: ShelfState[] = ['currently_reading', 'want_to_read', 'on_pause', 'read', 'left_behind']
const RATING_TIERS: RatingTier[] = [1, 2, 3, 4, 5]

/** Used when adding a new book from search results. */
interface NewBookTarget {
  bookData: BookCandidate
}

/** Used when editing an existing shelf entry. */
export interface ExistingEntryTarget {
  initialEntry: ShelfEntry
}

type Props =
  | (NewBookTarget & { memberId: string; onSaved: (entry: ShelfEntry) => void; onCancel: () => void })
  | (ExistingEntryTarget & { onSaved: (entry: ShelfEntry) => void; onCancel: () => void })

function isEditing(props: Props): props is ExistingEntryTarget & { onSaved: (entry: ShelfEntry) => void; onCancel: () => void } {
  return 'initialEntry' in props
}

export default function ShelfAddSheet(props: Props) {
  const editing = isEditing(props)
  const initial = editing ? props.initialEntry : null

  const [state, setState] = useState<ShelfState>(initial?.state ?? 'want_to_read')
  const [ratingTier, setRatingTier] = useState<RatingTier | null>(initial?.rating_tier ?? null)
  const today = useClubToday()
  const [finishedDate, setFinishedDate] = useState(initial?.finished_date ?? today)
  const [personalNote, setPersonalNote] = useState(initial?.personal_note ?? '')
  const [isVisibleToClub, setIsVisibleToClub] = useState(initial?.is_visible_to_club ?? true)
  const [tags, setTags] = useState<Tag[]>(initial?.tags ?? [])
  const [savedEntry, setSavedEntry] = useState<ShelfEntry | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Clear rating when switching away from ratable states
  const showRating = state === 'read' || state === 'left_behind'

  function handleStateChange(s: ShelfState) {
    setState(s)
    if (s !== 'read' && s !== 'left_behind') {
      setRatingTier(null)
    }
  }

  async function handleSave() {
    setSaving(true)
    setError(null)

    try {
      let res: Response

      if (editing) {
        res = await fetch(`/api/shelf/entries/${props.initialEntry.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            state,
            rating_tier: showRating ? ratingTier : null,
            personal_note: personalNote.trim() || null,
            is_visible_to_club: isVisibleToClub,
            ...(state === 'read' && finishedDate ? { finished_date: finishedDate } : {}),
          }),
        })
      } else {
        res = await fetch('/api/shelf/entries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookData: (props as NewBookTarget).bookData,
            state,
            rating_tier: showRating ? ratingTier : null,
            personal_note: personalNote.trim() || null,
            is_visible_to_club: isVisibleToClub,
            ...(state === 'read' && finishedDate ? { finished_date: finishedDate } : {}),
          }),
        })
      }

      if (!res.ok) {
        const body = await failureBody(res)
        setError(
          editing
            ? failureMessage(body, 'Your changes weren\'t saved. They\'re still filled in, so select Save changes again.', {
                [ERROR_CODES.shelfEntryNotFound]: 'This book isn\'t on your shelf anymore, so your changes weren\'t saved.',
              })
            : failureMessage(body, 'The book wasn\'t added to your shelf. Your choices are still filled in, so select Add to shelf again.'),
        )
        setSaving(false)
        return
      }

      const json = await res.json()
      const entry = json.entry as ShelfEntry
      if (editing) {
        props.onSaved({ ...entry, tags })
      } else {
        // Keep form open for tagging step
        setSavedEntry(entry)
        setSaving(false)
      }
    } catch {
      setError(
        editing
          ? 'Your changes weren\'t saved. They\'re still filled in, so select Save changes again.'
          : 'The book wasn\'t added to your shelf. Your choices are still filled in, so select Add to shelf again.',
      )
      setSaving(false)
    }
  }

  // After adding a new book: show tagging step before closing
  if (savedEntry) {
    const memberId = (props as NewBookTarget & { memberId: string }).memberId
    return (
      <div className="space-y-4">
        <p className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>
          Added to your shelf. Want to add any tags?
        </p>
        <TagInput
          shelfEntryId={savedEntry.id}
          memberId={memberId}
          initialTags={[]}
          onChange={updated => setSavedEntry(e => e ? { ...e, tags: updated } : e)}
        />
        <button
          onClick={() => props.onSaved({ ...savedEntry, tags: savedEntry.tags ?? [] })}
          className="text-sm px-4 py-2 rounded-lg"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
        >
          Done
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* State picker */}
      <div>
        <p className="text-xs mb-2" style={{ color: 'var(--muted)' }}>
          Where is this on your shelf?
        </p>
        <div className="flex flex-wrap gap-2">
          {STATES.map(s => (
            <button
              key={s}
              onClick={() => handleStateChange(s)}
              className="text-xs px-3 py-1.5 rounded-lg transition-colors"
              style={{
                backgroundColor: state === s ? 'var(--accent)' : 'transparent',
                color: state === s ? '#fff' : 'var(--muted)',
                border: state === s ? 'none' : '1px solid var(--border)',
                minHeight: '44px',
              }}
              aria-pressed={state === s}
            >
              {SHELF_STATE_LABELS[s]}
            </button>
          ))}
        </div>
      </div>

      {/* Behavior-tier rating — only for Read or Left Behind */}
      {showRating && (
        <div>
          <p className="text-xs mb-2" style={{ color: 'var(--muted)' }}>
            How did it land? (optional)
          </p>
          <div className="flex flex-col gap-1">
            {RATING_TIERS.map(tier => (
              <button
                key={tier}
                onClick={() => setRatingTier(ratingTier === tier ? null : tier)}
                className="text-xs px-3 py-2 rounded-lg text-left transition-colors"
                style={{
                  backgroundColor: ratingTier === tier ? 'var(--accent)' : 'transparent',
                  color: ratingTier === tier ? '#fff' : 'var(--muted)',
                  border: ratingTier === tier ? 'none' : '1px solid var(--border)',
                  minHeight: '44px',
                }}
                aria-pressed={ratingTier === tier}
              >
                {RATING_TIER_LABELS[tier]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Finished date — only for Read */}
      {state === 'read' && (
        <div>
          <label
            htmlFor="shelf-finished-date"
            className="block text-xs mb-1"
            style={{ color: 'var(--muted)' }}
          >
            Finished date (optional)
          </label>
          <input
            id="shelf-finished-date"
            type="date"
            value={finishedDate}
            onChange={e => setFinishedDate(e.target.value)}
            className="w-full text-xs rounded-lg p-2"
            style={{
              border: '1px solid var(--border)',
              backgroundColor: 'var(--background)',
              color: 'inherit',
              minHeight: '44px',
            }}
          />
        </div>
      )}

      {/* Personal note */}
      <div>
        <label
          htmlFor="shelf-personal-note"
          className="block text-xs mb-1"
          style={{ color: 'var(--muted)' }}
        >
          Note (optional)
        </label>
        <textarea
          id="shelf-personal-note"
          value={personalNote}
          onChange={e => setPersonalNote(e.target.value)}
          placeholder="Your thoughts, a quote you loved, why you picked it up…"
          rows={3}
          className="w-full text-xs rounded-lg p-2 resize-none"
          style={{
            border: '1px solid var(--border)',
            backgroundColor: 'var(--background)',
            color: 'inherit',
          }}
        />
      </div>

      {/* Tags — edit mode only (add mode shows tags after save) */}
      {editing && initial?.id && (
        <div>
          <p className="text-xs mb-2" style={{ color: 'var(--muted)' }}>Tags</p>
          <TagInput
            shelfEntryId={initial.id}
            memberId={initial.member_id}
            initialTags={tags}
            onChange={setTags}
          />
        </div>
      )}

      {/* Visibility toggle */}
      <div>
        <label className="flex items-center gap-3 cursor-pointer" style={{ minHeight: '44px' }}>
          <input
            type="checkbox"
            checked={isVisibleToClub}
            onChange={e => setIsVisibleToClub(e.target.checked)}
            className="rounded"
            aria-label="Visible to the club"
          />
          <span className="text-sm" style={{ color: 'var(--muted)' }}>
            {isVisibleToClub ? 'Visible to the club' : 'Just me'}
          </span>
        </label>
        {!editing && (
          <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
            Books you add are visible to the club unless you keep them to yourself.
          </p>
        )}
      </div>

      {error && (
        <p className="text-xs" role="alert" style={{ color: '#b91c1c' }}>
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button
          onClick={handleSave}
          disabled={saving}
          className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
        >
          {saving ? 'Saving…' : editing ? 'Save changes' : 'Add to shelf'}
        </button>
        <button
          onClick={props.onCancel}
          className="text-sm px-4 py-2 rounded-lg"
          style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}
