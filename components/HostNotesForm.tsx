'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMember } from '@/lib/MemberContext'
import { ERROR_CODES, MEETING_DELETED, failureMessage } from '@/lib/shared-messages'

/**
 * Displays the host's optional food notes for an upcoming meeting.
 * - Signed-in members see the notes (so guests can plan what to bring).
 * - Only the host can add or edit them.
 * - `hidden` means the server withheld them (lib/host-notes.ts).
 */
export default function HostNotesForm({
  meetingId,
  hostId,
  existingNotes,
  hidden = false,
}: {
  meetingId: string
  hostId: string
  existingNotes: string | null
  hidden?: boolean
}) {
  const { memberId } = useMember()
  const router = useRouter()
  const isHost = memberId === hostId

  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState(existingNotes ?? '')
  const [loading, setLoading] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Someone can sign in from another tab while this page is open. Load the page's
  // data again to get the notes, rather than offer the host an empty box that
  // would erase what they wrote before.
  useEffect(() => {
    if (hidden && memberId) router.refresh()
  }, [hidden, memberId, router])

  // After saving, show the local value; otherwise show what came from the server
  const displayNotes = saved ? notes.trim() : (existingNotes?.trim() ?? '')

  if (hidden) return null

  // Non-hosts: show notes if present, otherwise nothing
  if (!isHost) {
    if (!displayNotes) return null
    return (
      <p className="text-sm mt-3 leading-relaxed" style={{ color: 'var(--foreground)' }}>
        {displayNotes}
      </p>
    )
  }

  async function handleSave() {
    if (!memberId) return
    setLoading(true)
    setError(null)

    const res = await fetch(`/api/meetings/${meetingId}/host-notes`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes }),
    })

    setLoading(false)

    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      setError(
        failureMessage(data, 'Your notes weren\'t saved. What you typed is still there, so select Save again.', {
          [ERROR_CODES.notHost]: 'You\'re no longer this meeting\'s host, so your notes weren\'t saved. Refresh the page to see who\'s hosting.',
          [ERROR_CODES.meetingNotFound]: MEETING_DELETED,
        }),
      )
      return
    }

    setSaved(true)
    setOpen(false)
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-sm px-2 py-2 mt-1 block"
        style={{ color: 'var(--muted)', minHeight: '44px' }}
      >
        {displayNotes ? '✎ Edit food notes' : '+ Add food notes'}
      </button>
    )
  }

  return (
    <div className="space-y-3 pt-3">
      <label
        htmlFor={`host-notes-${meetingId}`}
        className="text-xs uppercase tracking-widest"
        style={{ color: 'var(--muted)', display: 'block' }}
      >
        Food notes
      </label>
      <textarea
        id={`host-notes-${meetingId}`}
        value={notes}
        onChange={e => setNotes(e.target.value)}
        rows={3}
        placeholder="e.g. I'll make dinner — bring a drink to share"
        className="w-full rounded-lg px-3 py-2 text-sm leading-relaxed"
        style={{
          border: '1px solid var(--border)',
          backgroundColor: 'var(--background)',
          resize: 'vertical',
        }}
      />
      {error && (
        <p className="text-xs" role="alert" style={{ color: '#dc2626' }}>
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          onClick={handleSave}
          disabled={loading}
          className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
        >
          {loading ? 'Saving…' : 'Save'}
        </button>
        <button
          onClick={() => { setOpen(false); setError(null) }}
          className="text-sm px-4 py-2.5 rounded-lg"
          style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}
