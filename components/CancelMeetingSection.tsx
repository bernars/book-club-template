'use client'

import AdminMessage from '@/components/AdminMessage'
import { useState } from 'react'
import type { Meeting } from '@/lib/types'
import { ERROR_CODES, MEETING_DELETED, failureMessage } from '@/lib/shared-messages'

/**
 * Cancelling a meeting. Distinct from deleting: the meeting stays (flagged
 * Cancelled to members), its RSVPs are kept, and its ratings are untouched.
 *
 * Two modes:
 * - Upcoming (default): the whole club is emailed, so it's a two-step confirm
 *   that names that. Rescheduling is the usual alternative and lives in the Date
 *   section above, so this only points at it.
 * - Past (`past`): a record correction for a meeting that didn't actually
 *   happen. No one is emailed (the club already knows), so the copy says so.
 */
export default function CancelMeetingSection({
  meeting,
  onCancelled,
  past = false,
}: {
  meeting: Meeting
  onCancelled: (m: Meeting) => void
  past?: boolean
}) {
  const [confirming, setConfirming] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleCancel() {
    setWorking(true)
    setError(null)
    try {
      const res = await fetch(`/api/meetings/${meeting.id}/cancel`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(
          failureMessage(data, 'The meeting wasn\'t cancelled, so nothing has changed.', {
            [ERROR_CODES.meetingAlreadyCancelled]: 'This meeting was already cancelled, so nothing has changed.',
            [ERROR_CODES.meetingNotFound]: MEETING_DELETED,
          }),
        )
        setWorking(false)
        return
      }
      onCancelled(data.meeting as Meeting)
      // Not resetting `working`: the parent navigates away on success.
    } catch {
      setError('The meeting wasn\'t cancelled, so nothing has changed.')
      setWorking(false)
    }
  }

  return (
    <section
      aria-label="Cancel this meeting"
      className="p-4 space-y-3"
      style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', borderRadius: '0.75rem' }}
    >
      <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
        {past ? 'Didn’t happen?' : 'Not happening?'}
      </h3>
      {past ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          This meeting is in the past. If the club didn&apos;t actually meet, mark it
          cancelled. No one is notified.
        </p>
      ) : (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          If it&apos;s just moving, change the date above — that keeps the book, host, and
          RSVPs together. Cancelling marks the meeting off, keeps its RSVPs, and emails all
          active members that it&apos;s off.
        </p>
      )}

      {confirming ? (
        <div className="flex gap-2 flex-wrap items-center">
          <button
            onClick={handleCancel}
            disabled={working}
            className="text-sm px-3 py-2 rounded-lg"
            style={{ backgroundColor: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)', minHeight: '44px', opacity: working ? 0.6 : 1 }}
          >
            {working ? 'Cancelling…' : past ? 'Yes, mark it cancelled' : 'Yes, cancel and email the club'}
          </button>
          <button
            onClick={() => setConfirming(false)}
            disabled={working}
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
          style={{ backgroundColor: 'var(--card)', color: 'var(--foreground)', border: '1px solid var(--border)', minHeight: '44px' }}
        >
          {past ? 'Mark as cancelled' : 'Cancel this meeting'}
        </button>
      )}

      {error && (
        <p role="alert" className="text-sm" style={{ color: '#dc2626' }}><AdminMessage>{error}</AdminMessage></p>
      )}
    </section>
  )
}
