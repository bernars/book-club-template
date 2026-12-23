'use client'

import AdminMessage from '@/components/AdminMessage'
import { useState } from 'react'
import type { Meeting } from '@/lib/types'
import { ERROR_CODES, MEETING_DELETED, failureMessage } from '@/lib/shared-messages'

const dangerCard = {
  backgroundColor: 'var(--card)',
  border: '1px solid #fca5a5',
  borderRadius: '0.75rem',
}
const plainCard = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: '0.75rem',
}

/**
 * Deleting a meeting. Two shapes:
 *
 * - An auto-generated slot nobody has touched (no book, no host, no RSVPs) is
 *   housekeeping — "Remove from the calendar", one step. It regenerates unless
 *   the schedule changes, which the copy says.
 * - A real meeting is destructive: it takes RSVPs (and ratings, questions) with
 *   it, so it's a red two-step confirm that names the RSVP count.
 *
 * Cancelling (keeping the meeting, telling members) is deliberately not here —
 * it ships with #182. Delete is the only destructive action in this pass.
 */
export default function DeleteMeetingSection({
  meeting,
  onDeleted,
}: {
  meeting: Meeting
  onDeleted: (id: string) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rsvpCount = meeting.rsvps?.length ?? 0
  const isEmptySlot = !meeting.book_id && !meeting.host_id && rsvpCount === 0

  async function handleDelete() {
    setDeleting(true)
    setError(null)
    try {
      const res = await fetch(`/api/meetings/${meeting.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(
          failureMessage(data, 'The meeting wasn\'t deleted, so nothing has changed.', {
            [ERROR_CODES.meetingInPast]: 'This meeting has already happened and is part of the club\'s record, so it can\'t be deleted.',
            [ERROR_CODES.meetingNotFound]: MEETING_DELETED,
          }),
        )
        setDeleting(false)
        return
      }
      onDeleted(meeting.id)
    } catch {
      setError('The meeting wasn\'t deleted, so nothing has changed.')
      setDeleting(false)
    }
  }

  const rsvpPhrase =
    rsvpCount === 0
      ? 'its RSVPs'
      : `its ${rsvpCount} ${rsvpCount === 1 ? 'RSVP' : 'RSVPs'}`

  if (isEmptySlot) {
    return (
      <section aria-label="Remove from the calendar" className="p-4 space-y-3" style={plainCard}>
        <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
          Remove from the calendar
        </h3>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Nothing is assigned to this month and nobody has RSVP&apos;d, so removing it
          affects no one. It will come back next time the calendar is generated, unless
          you also change your schedule in Settings.
        </p>
        <button
          onClick={handleDelete}
          disabled={deleting}
          className="text-sm px-3 py-2 rounded-lg"
          style={{ backgroundColor: 'var(--card)', color: 'var(--foreground)', border: '1px solid var(--border)', minHeight: '44px', opacity: deleting ? 0.6 : 1 }}
        >
          {deleting ? 'Removing…' : 'Remove this month'}
        </button>
        {error && (
          <p role="alert" className="text-sm" style={{ color: '#dc2626' }}><AdminMessage>{error}</AdminMessage></p>
        )}
      </section>
    )
  }

  return (
    <section aria-label="Delete this meeting" className="p-4 space-y-3" style={dangerCard}>
      <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: '#b91c1c' }}>
        Delete this meeting
      </h3>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Removes the meeting and {rsvpPhrase}, as though it was never scheduled. Nobody
        is told. This can&apos;t be undone. If the club knew about this meeting and
        it&apos;s simply not happening, cancel it instead.
      </p>

      {confirming ? (
        <div className="flex gap-2 flex-wrap items-center">
          <button
            onClick={handleDelete}
            disabled={deleting}
            aria-label={`Permanently delete the ${meeting.date} meeting`}
            className="text-sm px-3 py-2 rounded-lg"
            style={{ backgroundColor: 'transparent', color: '#b91c1c', border: '1px solid #fca5a5', minHeight: '44px', opacity: deleting ? 0.6 : 1 }}
          >
            {deleting ? 'Deleting…' : 'Yes, delete it permanently'}
          </button>
          <button
            onClick={() => setConfirming(false)}
            disabled={deleting}
            className="text-sm px-3 py-2 rounded-lg"
            style={{ backgroundColor: 'var(--card)', color: 'var(--foreground)', border: '1px solid var(--border)', minHeight: '44px' }}
          >
            Keep it
          </button>
        </div>
      ) : (
        <button
          onClick={() => setConfirming(true)}
          className="text-sm px-3 py-2 rounded-lg"
          style={{ backgroundColor: 'transparent', color: '#b91c1c', border: '1px solid #fca5a5', minHeight: '44px' }}
        >
          Delete this meeting
        </button>
      )}

      {error && (
        <p role="alert" className="text-sm" style={{ color: '#dc2626' }}><AdminMessage>{error}</AdminMessage></p>
      )}
    </section>
  )
}
