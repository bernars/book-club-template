'use client'

import { useState, useEffect } from 'react'
import { useMember } from '@/lib/MemberContext'
import { getShelfForMember } from '@/lib/data'
import type { MeetingRating, RatingTier } from '@/lib/types'

/**
 * Compact shelf affordance shown inside Past Read cards.
 * Lets the current member add a past club book to their shelf as Read,
 * pre-populated with their club star rating. Hidden when not signed in.
 */
export default function ShelfButton({
  bookId,
  clubRatings = [],
}: {
  bookId: string
  clubRatings?: MeetingRating[]
}) {
  const { memberId } = useMember()
  const [entryId, setEntryId] = useState<string | null | undefined>(undefined) // undefined = loading
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    if (!memberId) return
    getShelfForMember(memberId, { bookId }).then(entries => {
      setEntryId(entries[0]?.id ?? null)
    })
  }, [bookId, memberId])

  if (!memberId || entryId === undefined) return null

  const isOnShelf = entryId !== null

  async function handleMark() {
    if (!memberId) return
    setSaving(true)
    setSaveError(null)

    const myRating = clubRatings.find(r => r.member_id === memberId)
    const ratingTier = (myRating?.stars ?? null) as RatingTier | null

    const res = await fetch('/api/shelf/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookId,
        state: 'read',
        rating_tier: ratingTier,
        is_visible_to_club: true,
      }),
    })

    if (res.ok) {
      const { entry } = await res.json()
      setEntryId(entry.id)
    } else {
      setSaveError('Something went wrong — please try again.')
    }
    setSaving(false)
  }

  async function handleUnmark() {
    if (!memberId || !entryId) return
    setSaving(true)
    setSaveError(null)

    const res = await fetch(`/api/shelf/entries/${entryId}`, {
      method: 'DELETE',
    })

    if (res.ok) {
      setEntryId(null)
    } else {
      setSaveError('Something went wrong — please try again.')
    }
    setSaving(false)
  }

  if (isOnShelf) {
    return (
      <>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          ✓ On your shelf{' '}
          <button
            onClick={handleUnmark}
            disabled={saving}
            className="underline underline-offset-2 disabled:opacity-50"
            style={{ color: 'var(--muted)', minHeight: '44px' }}
          >
            Undo
          </button>
        </p>
        {saveError && (
          <p role="alert" className="text-xs mt-1" style={{ color: '#dc2626' }}>{saveError}</p>
        )}
      </>
    )
  }

  return (
    <>
      <button
        onClick={handleMark}
        disabled={saving}
        className="text-sm disabled:opacity-50"
        style={{ color: 'var(--muted)', minHeight: '44px' }}
      >
        {saving ? 'Saving…' : '+ Add to my shelf'}
      </button>
      {saveError && (
        <p role="alert" className="text-xs mt-1" style={{ color: '#dc2626' }}>{saveError}</p>
      )}
    </>
  )
}
