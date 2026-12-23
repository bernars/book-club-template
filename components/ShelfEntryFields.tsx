'use client'

import { useState } from 'react'
import { formatFinishedDate } from '@/lib/utils'
import { RATING_TIER_LABELS } from '@/lib/types'
import type { ShelfEntry, RatingTier } from '@/lib/types'

const RATING_TIERS: RatingTier[] = [1, 2, 3, 4, 5]

const SAVE_ERROR = 'Something went wrong — please try again.'

/** The fields a single inline editor can save. */
type SaveFields = {
  rating_tier?: RatingTier | null
  personal_note?: string | null
  is_visible_to_club?: boolean
  finished_date?: string | null
}

type SaveField = (fields: SaveFields) => Promise<{ error: string | null }>

// ── Main component ───────────────────────────────────────────────────────────

/**
 * The shelf entry's fields as marginalia: each one a calm text line with a
 * quiet action word that expands an editor in place. Every editor saves
 * independently and surfaces its own failure inline.
 *
 * Note and privacy show in every shelf state. Rating is limited to read /
 * left_behind and the finished date to read, matching ShelfAddSheet.
 */
export default function ShelfEntryFields({
  entry,
  bookTitle,
  onChange,
}: {
  entry: ShelfEntry
  bookTitle: string
  onChange: (entry: ShelfEntry) => void
}) {
  const saveField: SaveField = async fields => {
    const res = await fetch(`/api/shelf/entries/${entry.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
    })
    if (!res.ok) return { error: SAVE_ERROR }
    const json = await res.json()
    onChange(json.entry as ShelfEntry)
    return { error: null }
  }

  const isFinishable = entry.state === 'read' || entry.state === 'left_behind'

  return (
    <div className="mt-4 space-y-2">
      {entry.state === 'read' && entry.finished_date && (
        <FinishedDateField entry={entry} bookTitle={bookTitle} onSave={saveField} />
      )}
      {isFinishable && (
        <RatingField entry={entry} bookTitle={bookTitle} onSave={saveField} />
      )}
      <NoteField entry={entry} bookTitle={bookTitle} onSave={saveField} />
      <PrivacyField entry={entry} bookTitle={bookTitle} onSave={saveField} />
    </div>
  )
}

// ── Shared bits ──────────────────────────────────────────────────────────────

/** The quiet underlined word that opens an editor. Small text, 44px hit area. */
function ActionWord({
  children,
  onClick,
  ariaLabel,
  accent,
}: {
  children: React.ReactNode
  onClick: () => void
  ariaLabel: string
  accent?: boolean
}) {
  return (
    <button
      onClick={onClick}
      aria-label={ariaLabel}
      className="text-xs underline underline-offset-2 ml-1.5 inline-block"
      style={{
        color: accent ? 'var(--accent)' : 'var(--muted)',
        minHeight: '44px',
        lineHeight: '44px',
      }}
    >
      {children}
    </button>
  )
}

/** The accent "+ Add a …" line shown when a field is empty. */
function AddLine({
  children,
  onClick,
  ariaLabel,
}: {
  children: React.ReactNode
  onClick: () => void
  ariaLabel: string
}) {
  return (
    <button
      onClick={onClick}
      aria-label={ariaLabel}
      className="text-sm block text-left"
      style={{ color: 'var(--accent)', minHeight: '44px' }}
    >
      {children}
    </button>
  )
}

function FieldError({ message }: { message: string }) {
  return (
    <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>
      {message}
    </p>
  )
}

function EditorButtons({
  saveLabel,
  savingLabel,
  saving,
  disabled,
  onCancel,
}: {
  saveLabel: string
  savingLabel: string
  saving: boolean
  disabled: boolean
  onCancel: () => void
}) {
  return (
    <div className="flex gap-3">
      <button
        type="submit"
        disabled={disabled || saving}
        className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
      >
        {saving ? savingLabel : saveLabel}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="text-sm"
        style={{ color: 'var(--muted)', minHeight: '44px' }}
      >
        Cancel
      </button>
    </div>
  )
}

const inputStyle = {
  backgroundColor: 'var(--background)',
  border: '1px solid var(--border)',
  color: 'var(--foreground)',
} as const

// ── Finished date (read only) ────────────────────────────────────────────────

function FinishedDateField({
  entry,
  bookTitle,
  onSave,
}: {
  entry: ShelfEntry
  bookTitle: string
  onSave: SaveField
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(entry.finished_date ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function openEditor() {
    setValue(entry.finished_date ?? '')
    setError(null)
    setOpen(true)
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!value) return
    setSaving(true)
    setError(null)
    const { error: saveError } = await onSave({ finished_date: value })
    setSaving(false)
    if (saveError) {
      setError(saveError)
      return
    }
    setOpen(false)
  }

  if (!open) {
    return (
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Finished {formatFinishedDate(entry.finished_date!)}
        <ActionWord
          onClick={openEditor}
          ariaLabel={`Change the date you finished ${bookTitle}`}
        >
          change
        </ActionWord>
      </p>
    )
  }

  return (
    <form onSubmit={handleSave} className="space-y-2">
      <label
        htmlFor={`finished-date-${entry.id}`}
        className="block text-xs"
        style={{ color: 'var(--muted)' }}
      >
        Finished date
      </label>
      <input
        id={`finished-date-${entry.id}`}
        type="date"
        value={value}
        onChange={e => setValue(e.target.value)}
        className="w-full rounded-lg px-3 py-2 text-sm"
        style={{ ...inputStyle, minHeight: '44px' }}
      />
      {error && <FieldError message={error} />}
      <EditorButtons
        saveLabel="Save date"
        savingLabel="Saving…"
        saving={saving}
        disabled={!value}
        onCancel={() => setOpen(false)}
      />
    </form>
  )
}

// ── Rating (read / left_behind) ──────────────────────────────────────────────

function RatingField({
  entry,
  bookTitle,
  onSave,
}: {
  entry: ShelfEntry
  bookTitle: string
  onSave: SaveField
}) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function openEditor() {
    setError(null)
    setOpen(true)
  }

  // A rating is a single choice — tapping a tier saves it and closes, rather
  // than making the user confirm a one-tap decision.
  async function choose(tier: RatingTier) {
    setSaving(true)
    setError(null)
    const { error: saveError } = await onSave({ rating_tier: tier })
    setSaving(false)
    if (saveError) {
      setError(saveError)
      return
    }
    setOpen(false)
  }

  if (!open) {
    if (!entry.rating_tier) {
      return (
        <AddLine onClick={openEditor} ariaLabel={`Add a rating for ${bookTitle}`}>
          + Add a rating
        </AddLine>
      )
    }
    return (
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        {RATING_TIER_LABELS[entry.rating_tier]}
        <ActionWord onClick={openEditor} ariaLabel={`Change your rating for ${bookTitle}`}>
          change
        </ActionWord>
      </p>
    )
  }

  return (
    <div className="space-y-2">
      <div
        className="flex flex-col gap-1"
        role="group"
        aria-label={`Your rating for ${bookTitle}`}
      >
        {RATING_TIERS.map(tier => (
          <button
            key={tier}
            onClick={() => choose(tier)}
            disabled={saving}
            aria-pressed={entry.rating_tier === tier}
            className="text-xs px-3 py-2 rounded-lg text-left transition-colors disabled:opacity-50"
            style={{
              backgroundColor: entry.rating_tier === tier ? 'var(--accent)' : 'transparent',
              color: entry.rating_tier === tier ? '#fff' : 'var(--muted)',
              border: entry.rating_tier === tier ? 'none' : '1px solid var(--border)',
              minHeight: '44px',
            }}
          >
            {RATING_TIER_LABELS[tier]}
          </button>
        ))}
      </div>
      {error && <FieldError message={error} />}
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="text-sm"
        style={{ color: 'var(--muted)', minHeight: '44px' }}
      >
        Cancel
      </button>
    </div>
  )
}

// ── Note (every state) ───────────────────────────────────────────────────────

function NoteField({
  entry,
  bookTitle,
  onSave,
}: {
  entry: ShelfEntry
  bookTitle: string
  onSave: SaveField
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(entry.personal_note ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function openEditor() {
    setValue(entry.personal_note ?? '')
    setError(null)
    setOpen(true)
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const { error: saveError } = await onSave({ personal_note: value })
    setSaving(false)
    if (saveError) {
      setError(saveError)
      return
    }
    setOpen(false)
  }

  if (!open) {
    if (!entry.personal_note) {
      return (
        <AddLine onClick={openEditor} ariaLabel={`Add a note for ${bookTitle}`}>
          + Add a note
        </AddLine>
      )
    }
    return (
      <p className="text-sm italic" style={{ color: 'var(--muted)' }}>
        &ldquo;{entry.personal_note}&rdquo;
        <ActionWord onClick={openEditor} ariaLabel={`Edit your note for ${bookTitle}`}>
          edit
        </ActionWord>
      </p>
    )
  }

  return (
    <form onSubmit={handleSave} className="space-y-2">
      <label htmlFor={`note-${entry.id}`} className="sr-only">
        Your note about {bookTitle}
      </label>
      <textarea
        id={`note-${entry.id}`}
        value={value}
        onChange={e => setValue(e.target.value)}
        placeholder="A note to yourself about this book…"
        rows={2}
        autoFocus
        className="w-full rounded-lg px-3 py-2 text-sm resize-none"
        style={inputStyle}
      />
      {error && <FieldError message={error} />}
      <EditorButtons
        saveLabel="Save note"
        savingLabel="Saving…"
        saving={saving}
        disabled={false}
        onCancel={() => setOpen(false)}
      />
    </form>
  )
}

// ── Privacy (every state) ────────────────────────────────────────────────────

function PrivacyField({
  entry,
  bookTitle,
  onSave,
}: {
  entry: ShelfEntry
  bookTitle: string
  onSave: SaveField
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const shared = entry.is_visible_to_club

  async function toggle() {
    setSaving(true)
    setError(null)
    const { error: saveError } = await onSave({ is_visible_to_club: !shared })
    setSaving(false)
    if (saveError) setError(saveError)
  }

  return (
    <div>
      <p className="text-xs" style={{ color: 'var(--muted)' }}>
        {shared ? 'On your shelf for clubmates to see' : 'Hidden from your clubmates'}
        <button
          onClick={toggle}
          disabled={saving}
          aria-label={
            shared
              ? `Make your ${bookTitle} shelf entry private`
              : `Share your ${bookTitle} shelf entry with your clubmates`
          }
          className="text-xs underline underline-offset-2 ml-1.5 inline-block disabled:opacity-50"
          style={{ color: 'var(--accent)', minHeight: '44px', lineHeight: '44px' }}
        >
          {saving ? 'Saving…' : shared ? 'make it private' : 'share it'}
        </button>
      </p>
      {error && <FieldError message={error} />}
    </div>
  )
}
