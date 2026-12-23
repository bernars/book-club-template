'use client'

import AdminMessage from '@/components/AdminMessage'
import { useState } from 'react'
import type { Meeting } from '@/lib/types'
import { ERROR_CODES, MEETING_DELETED, failureMessage } from '@/lib/shared-messages'

/**
 * Un-cancel a meeting. Only reachable for a cancelled *future* meeting (a past
 * cancelled meeting isn't surfaced anywhere in the admin, by design — #195). It's
 * a quiet status flip: no email. If plans actually scattered, the admin re-rallies
 * by changing the date, which emails the club and re-confirms RSVPs.
 */
export default function ReinstateMeetingSection({
  meeting,
  onReinstated,
}: {
  meeting: Meeting
  onReinstated: (m: Meeting) => void
}) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleReinstate() {
    setWorking(true)
    setError(null)
    try {
      const res = await fetch(`/api/meetings/${meeting.id}/reinstate`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(
          failureMessage(data, 'The meeting wasn\'t reinstated, so nothing has changed.', {
            [ERROR_CODES.meetingNotCancelled]: 'This meeting isn\'t cancelled anymore, so there\'s nothing to reinstate.',
            [ERROR_CODES.meetingNotFound]: MEETING_DELETED,
          }),
        )
        setWorking(false)
        return
      }
      onReinstated(data.meeting as Meeting)
      // Not resetting `working`: the parent navigates away on success.
    } catch {
      setError('The meeting wasn\'t reinstated, so nothing has changed.')
      setWorking(false)
    }
  }

  return (
    <section
      aria-label="Reinstate this meeting"
      className="p-4 space-y-3"
      style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', borderRadius: '0.75rem' }}
    >
      <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
        Meeting back on?
      </h3>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Reinstate this meeting with the same book, host, and RSVPs attached.
      </p>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        The club isn&apos;t emailed. If plans changed, change the date to re-confirm everyone.
      </p>
      <button
        onClick={handleReinstate}
        disabled={working}
        className="text-sm px-3 py-2 rounded-lg"
        style={{ backgroundColor: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)', minHeight: '44px', opacity: working ? 0.6 : 1 }}
      >
        {working ? 'Reinstating…' : 'Reinstate meeting'}
      </button>
      {error && (
        <p role="alert" className="text-sm" style={{ color: '#dc2626' }}><AdminMessage>{error}</AdminMessage></p>
      )}
    </section>
  )
}
