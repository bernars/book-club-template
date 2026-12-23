'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { upsertRsvp } from '@/lib/data'
import { useMember } from '@/lib/MemberContext'
import { formatShortDate } from '@/lib/utils'
import SignInPrompt from './SignInPrompt'
import type { MeetingRsvp } from '@/lib/types'

/** A response is "changed" if updated_at is more than 5 minutes after created_at. */
function hasChanged(rsvp: MeetingRsvp): boolean {
  return (
    new Date(rsvp.updated_at).getTime() - new Date(rsvp.created_at).getTime() >
    5 * 60 * 1000
  )
}

export default function RSVPWidget({
  meetingId,
  initialRsvps,
  allMembers,
  hasHost,
  dateChangedAt = null,
  meetingDate,
}: {
  meetingId: string
  initialRsvps: MeetingRsvp[]
  allMembers: { id: string; name: string }[]
  hasHost: boolean
  /** When the meeting's date last changed; null if it never has. */
  dateChangedAt?: string | null
  meetingDate: string
}) {
  const { memberId } = useMember()
  const router = useRouter()
  const [rsvps, setRsvps] = useState<MeetingRsvp[]>(initialRsvps)
  const [open, setOpen] = useState(false)
  const [selectedStatus, setSelectedStatus] = useState<'yes' | 'no' | null>(null)
  const [loading, setLoading] = useState(false)
  const [rsvpError, setRsvpError] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<string | null>(null)

  const yesRsvps = rsvps.filter(r => r.status === 'yes')
  const noRsvps = rsvps.filter(r => r.status === 'no')
  const notRespondedCount = allMembers.length - rsvps.length

  const myRsvp = rsvps.find(r => r.member_id === memberId)
  const myRsvpIsStale =
    !!dateChangedAt && !!myRsvp && new Date(myRsvp.updated_at) < new Date(dateChangedAt)

  async function handleConfirm(status: 'yes' | 'no') {
    if (!memberId) return
    setLoading(true)
    setRsvpError(null)

    // Captured before the optimistic update, which clears the stale flag
    const wasReconfirming = myRsvpIsStale

    const existing = rsvps.find(r => r.member_id === memberId)
    const isChange = existing !== undefined
    const now = new Date().toISOString()
    const memberInfo = allMembers.find(m => m.id === memberId)
    const previousRsvps = rsvps

    if (existing) {
      setRsvps(prev =>
        prev.map(r =>
          r.member_id === memberId
            ? { ...r, status, updated_at: now }
            : r
        )
      )
    } else {
      setRsvps(prev => [
        ...prev,
        {
          id: `temp-${Date.now()}`,
          meeting_id: meetingId,
          member_id: memberId,
          status,
          created_at: now,
          updated_at: now,
          member: memberInfo
            ? { id: memberInfo.id, name: memberInfo.name, email: '', is_active: true, is_admin: false, auth_user_id: null, created_at: '' }
            : undefined,
        },
      ])
    }

    setOpen(false)
    setSelectedStatus(null)

    const { error } = await upsertRsvp(meetingId, memberId, status)
    setLoading(false)

    if (error) {
      setRsvps(previousRsvps)
      setRsvpError('Your RSVP couldn\'t be saved. Please try again.')
      router.refresh()
      return
    }

    if (wasReconfirming) {
      setConfirmation(
        status === 'yes'
          ? `Thanks, you're down for ${formatShortDate(meetingDate)}.`
          : 'Thanks for letting us know.'
      )
    }

    if (hasHost) {
      fetch('/api/notify-host-rsvp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, isChange }),
      }).catch(() => { /* silent — notification is best-effort */ })
    }
  }

  return (
    <div className="space-y-2">
      {/* Summary line */}
      {rsvps.length > 0 && (
        <div className="text-sm flex flex-wrap gap-x-3 gap-y-1" style={{ color: 'var(--foreground)' }}>
          {yesRsvps.length > 0 && (
            <span>
              ✓{' '}
              {yesRsvps.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ', '}
                  {r.member?.name ?? 'Unknown'}
                  {hasChanged(r) && (
                    <span className="ml-0.5 text-xs" style={{ color: 'var(--muted)' }} title="Changed response">↻</span>
                  )}
                </span>
              ))}
            </span>
          )}
          {noRsvps.length > 0 && (
            <span>
              ✗{' '}
              {noRsvps.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ', '}
                  {r.member?.name ?? 'Unknown'}
                  {hasChanged(r) && (
                    <span className="ml-0.5 text-xs" style={{ color: 'var(--muted)' }} title="Changed response">↻</span>
                  )}
                </span>
              ))}
            </span>
          )}
          {notRespondedCount > 0 && (
            <span style={{ color: 'var(--muted)' }}>· {notRespondedCount} not responded</span>
          )}
        </div>
      )}

      {rsvps.length === 0 && (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>No responses yet</p>
      )}

      {/* RSVP action */}
      {!memberId ? (
        <SignInPrompt action="RSVP" />
      ) : confirmation ? (
        <p className="text-sm" style={{ color: '#16a34a' }}>✓ {confirmation}</p>
      ) : myRsvpIsStale && !open ? (
        // Their answer predates the date change — ask directly rather than
        // making them find the generic control. Answering updates updated_at,
        // which drops them off the host's staleness line.
        <div className="space-y-2">
          <p className="text-sm">
            The date moved to {formatShortDate(meetingDate)} since you replied. Does the new date work?
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => handleConfirm('yes')}
              disabled={loading}
              className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
            >
              The new date works!
            </button>
            <button
              onClick={() => handleConfirm('no')}
              disabled={loading}
              className="text-sm px-3 py-2 rounded-lg disabled:opacity-50"
              style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
            >
              I can&apos;t make it, have fun!
            </button>
          </div>
        </div>
      ) : !open ? (
        <button
          onClick={() => setOpen(true)}
          className="text-xs px-2.5 py-1.5 rounded transition-colors"
          style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
        >
          + RSVP
        </button>
      ) : (
        <div className="flex flex-wrap gap-2 items-center">
          <button
            onClick={() => setSelectedStatus('yes')}
            className="text-xs px-2.5 py-1.5 rounded transition-colors"
            style={{
              backgroundColor: selectedStatus === 'yes' ? '#16a34a' : 'transparent',
              color: selectedStatus === 'yes' ? '#fff' : 'var(--foreground)',
              border: selectedStatus === 'yes' ? 'none' : '1px solid var(--border)',
              minHeight: '36px',
            }}
          >
            ✓ Yes
          </button>
          <button
            onClick={() => setSelectedStatus('no')}
            className="text-xs px-2.5 py-1.5 rounded transition-colors"
            style={{
              backgroundColor: selectedStatus === 'no' ? '#dc2626' : 'transparent',
              color: selectedStatus === 'no' ? '#fff' : 'var(--foreground)',
              border: selectedStatus === 'no' ? 'none' : '1px solid var(--border)',
              minHeight: '36px',
            }}
          >
            ✗ No
          </button>
          <button
            onClick={() => selectedStatus && handleConfirm(selectedStatus)}
            disabled={!selectedStatus || loading}
            className="text-xs px-2.5 py-1.5 rounded disabled:opacity-50 transition-colors"
            style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '36px' }}
          >
            {loading ? '…' : 'Confirm'}
          </button>
          <button
            onClick={() => { setOpen(false); setSelectedStatus(null) }}
            className="text-xs"
            style={{ color: 'var(--muted)' }}
          >
            Cancel
          </button>
        </div>
      )}
      {rsvpError && (
        <p className="text-xs mt-1" role="alert" style={{ color: '#dc2626' }}>
          {rsvpError}
        </p>
      )}
    </div>
  )
}
