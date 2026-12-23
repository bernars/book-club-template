'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMember } from '@/lib/MemberContext'

/**
 * Lets any signed-in member take over hosting from the current host (#149).
 *
 * Deliberately does *not* require the current host's agreement. The case this
 * exists for is a host who can't act — unreachable, unwell — and any rule
 * requiring their consent fails exactly then. Protection comes from friction and
 * visibility instead: the confirmation names the person being replaced, hosting
 * is shown publicly, and it's reversible in one click.
 *
 * You can only claim hosting for yourself, never assign it to someone else, so
 * nobody gets volunteered without agreeing.
 */
export default function HostTakeoverButton({
  meetingId,
  hostId,
  hostName,
}: {
  meetingId: string
  hostId: string
  hostName: string
}) {
  const { memberId } = useMember()
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The current host uses "Remove me" instead; signed-out visitors see nothing.
  if (!memberId || memberId === hostId) return null

  async function handleTakeover() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/host`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ takeover: true }),
      })
      if (!res.ok) throw new Error()
      router.refresh()
    } catch {
      setError('Couldn\'t change the host. Try again.')
      setLoading(false)
    }
  }

  if (confirming) {
    return (
      <div className="basis-full w-full space-y-2">
        <p className="text-sm">{hostName} is hosting this meeting. Take over as host?</p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleTakeover}
            disabled={loading}
            className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
          >
            {loading ? 'Taking over…' : 'Take over'}
          </button>
          <button
            onClick={() => { setConfirming(false); setError(null) }}
            disabled={loading}
            className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
            style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
          >
            Cancel
          </button>
        </div>
        {error && (
          <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{error}</p>
        )}
      </div>
    )
  }

  return (
    <button
      onClick={() => setConfirming(true)}
      aria-label={`Take over hosting from ${hostName}`}
      className="text-xs px-2.5 py-1 rounded-full"
      style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
    >
      Take over hosting
    </button>
  )
}
