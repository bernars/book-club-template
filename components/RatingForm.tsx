'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { upsertRating, markAsRead } from '@/lib/data'
import { useMember } from '@/lib/MemberContext'
import SignInPrompt from './SignInPrompt'
import type { MeetingRating } from '@/lib/types'

export default function RatingForm({
  meetingId,
  bookId,
  existingRatings,
}: {
  meetingId: string
  bookId?: string
  existingRatings: MeetingRating[]
}) {
  const { memberId } = useMember()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [stars, setStars] = useState(0)
  const [reaction, setReaction] = useState('')
  const [isPrivate, setIsPrivate] = useState(false)
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  async function handleSubmit() {
    if (!memberId || !stars) return
    setLoading(true)
    setSubmitError(null)
    const { error: ratingError } = await upsertRating(meetingId, memberId, stars, reaction.trim() || null, isPrivate)
    if (ratingError) {
      setLoading(false)
      setSubmitError('Something went wrong — your rating wasn\'t saved. Please try again.')
      return
    }
    if (bookId) {
      const { error: readError } = await markAsRead(bookId, memberId)
      if (readError) {
        setLoading(false)
        setSubmitError('Something went wrong — your rating wasn\'t saved. Please try again.')
        return
      }
    }
    setLoading(false)
    setDone(true)
    router.refresh()
  }

  if (done) {
    return (
      <p className="text-sm" style={{ color: '#16a34a' }}>
        ✓ Rating saved
      </p>
    )
  }

  const alreadyRated = memberId
    ? existingRatings.some(r => r.member_id === memberId)
    : false

  if (!open) {
    if (!memberId) return <SignInPrompt action="add your rating" />
    if (alreadyRated) {
      return (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          ✓ You&apos;ve already rated this book.
        </p>
      )
    }
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-sm px-2 py-1.5"
        style={{ color: 'var(--muted)', minHeight: '44px' }}
      >
        + Add your rating
      </button>
    )
  }

  return (
    <div className="space-y-3 pt-1">
      <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
        Add your rating
      </p>

      {/* Star picker */}
      <fieldset>
        <legend className="sr-only">Star rating</legend>
        <div className="flex gap-1" role="group">
          {[1, 2, 3, 4, 5].map(n => (
            <button
              key={n}
              type="button"
              onClick={() => setStars(n)}
              aria-label={`${n} star${n !== 1 ? 's' : ''}`}
              aria-pressed={stars === n}
              className="text-2xl transition-transform hover:scale-110"
              style={{
                color: n <= stars ? '#f59e0b' : '#d1d5db',
                minWidth: '44px',
                minHeight: '44px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <span aria-hidden="true">★</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor={`reaction-${meetingId}`} className="sr-only">One-line reaction (optional)</label>
        <input
          id={`reaction-${meetingId}`}
          type="text"
          placeholder="One-line reaction (optional)"
          value={reaction}
          onChange={e => setReaction(e.target.value)}
          maxLength={200}
          className="w-full rounded-lg px-3 py-2 text-sm"
          style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)' }}
        />
      </div>

      {reaction.trim() && (
        <label
          htmlFor={`private-${meetingId}`}
          className="flex items-center gap-2 text-sm cursor-pointer"
          style={{ color: 'var(--muted)' }}
        >
          <input
            id={`private-${meetingId}`}
            type="checkbox"
            checked={isPrivate}
            onChange={e => setIsPrivate(e.target.checked)}
            className="w-4 h-4 rounded"
          />
          Keep my reaction private
        </label>
      )}

      {submitError && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{submitError}</p>
      )}
      <button
        onClick={handleSubmit}
        disabled={!stars || loading}
        className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
      >
        {loading ? 'Saving…' : 'Save rating'}
      </button>
    </div>
  )
}
