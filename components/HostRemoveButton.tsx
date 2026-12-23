'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMember } from '@/lib/MemberContext'
import { ERROR_CODES, MEETING_DELETED, failureMessage } from '@/lib/shared-messages'

/**
 * Shows a "Remove me" button only when the signed-in member is the current host.
 * Calls router.refresh() after successful removal so the server component re-fetches.
 */
export default function HostRemoveButton({
  meetingId,
  hostId,
}: {
  meetingId: string
  hostId: string
}) {
  const { memberId } = useMember()
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (memberId !== hostId) return null

  async function handleRemove() {
    if (!memberId) return
    setLoading(true)
    setError(null)

    // Identity comes from the session server-side; sending a member id would be
    // meaningless as authorization.
    const res = await fetch(`/api/meetings/${meetingId}/host`, {
      method: 'DELETE',
    })

    setLoading(false)

    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      setError(
        failureMessage(data, 'Your request to step down didn\'t go through, so you\'re still hosting this meeting. Select "Remove me" again.', {
          [ERROR_CODES.notHost]: 'You\'re no longer this meeting\'s host. Refresh the page to see who\'s hosting.',
          [ERROR_CODES.meetingNotFound]: MEETING_DELETED,
        }),
      )
      return
    }

    router.refresh()
  }

  return (
    <div className="space-y-1">
      <button
        onClick={handleRemove}
        disabled={loading}
        className="text-xs px-2.5 py-1 rounded-full transition-colors disabled:opacity-50"
        style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
      >
        {loading ? '…' : 'Remove me'}
      </button>
      {error && (
        <p className="text-xs" role="alert" style={{ color: '#dc2626' }}>
          {error}
        </p>
      )}
    </div>
  )
}
