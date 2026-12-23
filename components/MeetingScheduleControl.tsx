'use client'

import AdminMessage from '@/components/AdminMessage'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useMember } from '@/lib/MemberContext'

/**
 * Lets the meeting's host (or the admin) change the date and set a start time.
 *
 * Rendered in the meeting header row. Invisible to everyone else — the pill
 * only appears for the host or admin, so members see nothing.
 *
 * When a date poll is open, saving also closes it: the direct change supersedes
 * the poll. The date is written first, since that's the intent; if the poll
 * close then fails, the host keeps the date change and gets a retry rather than
 * being stranded with a stale poll.
 */
export default function MeetingScheduleControl({
  meetingId,
  date,
  startTime,
  hostId,
  hasOpenPoll,
  onSaved,
}: {
  meetingId: string
  date: string
  startTime: string | null
  hostId: string | null
  hasOpenPoll: boolean
  /** Fired after the date/time change lands, so a caller holding meetings in
   *  client state (the admin dashboard) can update its copy. Server-rendered
   *  callers rely on router.refresh() instead and can omit this. */
  onSaved?: (patch: { date: string; startTime: string | null }) => void
}) {
  const { memberId } = useMember()
  const router = useRouter()

  const [isAdmin, setIsAdmin] = useState(false)
  const [open, setOpen] = useState(false)
  const [newDate, setNewDate] = useState(date)
  // <input type="time"> wants HH:MM; start_time comes back as HH:MM:SS
  const [newTime, setNewTime] = useState(startTime ? startTime.slice(0, 5) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pollCloseFailed, setPollCloseFailed] = useState(false)
  const [emailFailed, setEmailFailed] = useState(false)
  const [closingPoll, setClosingPoll] = useState(false)

  useEffect(() => {
    fetch('/api/admin/check')
      .then(r => r.json())
      .then(({ isAdmin }) => { if (isAdmin) setIsAdmin(true) })
      .catch(() => { /* not admin — the host check still applies */ })
  }, [])

  const canEdit = isAdmin || (!!memberId && memberId === hostId)
  if (!canEdit) return null

  async function closePoll(): Promise<boolean> {
    const res = await fetch(`/api/meetings/${meetingId}/schedule-poll`, { method: 'PATCH' })
    return res.ok
  }

  async function handleSave() {
    if (!newDate) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/meetings/${meetingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: newDate, startTime: newTime || null }),
      })
      if (!res.ok) throw new Error()

      // The change landed either way; the club just may not have been told.
      const { emailSent } = await res.json().catch(() => ({ emailSent: true }))
      setEmailFailed(emailSent === false)

      // Report the landed change so client-state callers stay in sync.
      onSaved?.({ date: newDate, startTime: newTime || null })

      if (hasOpenPoll && !(await closePoll())) {
        // The date landed; only the poll close failed. Keep the panel open so
        // the host can retry rather than losing track of the stale poll.
        setPollCloseFailed(true)
        setSaving(false)
        router.refresh()
        return
      }

      if (emailSent === false) {
        setSaving(false)
        router.refresh()
        return
      }

      setOpen(false)
      router.refresh()
    } catch {
      setError('Couldn\'t change the date. Try again.')
    }
    setSaving(false)
  }

  async function handleRetryClosePoll() {
    setClosingPoll(true)
    if (await closePoll()) {
      setPollCloseFailed(false)
      setOpen(false)
      router.refresh()
    }
    setClosingPoll(false)
  }

  if (emailFailed && !pollCloseFailed) {
    return (
      <div className="basis-full w-full mt-2 space-y-2">
        <p role="alert" className="text-xs" style={{ color: '#b45309' }}>
          Date changed, but the club wasn&apos;t emailed. You may want to tell them.
        </p>
        <button
          onClick={() => { setEmailFailed(false); setOpen(false) }}
          className="text-xs px-3 py-1.5 rounded-full"
          style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
        >
          Got it
        </button>
      </div>
    )
  }

  if (pollCloseFailed) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-xs" style={{ color: '#b45309' }}>
          Date changed, but the poll didn&apos;t close.
        </p>
        <button
          onClick={handleRetryClosePoll}
          disabled={closingPoll}
          className="text-xs px-3 py-1.5 rounded-full disabled:opacity-50"
          style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
        >
          {closingPoll ? 'Closing…' : 'Close the poll'}
        </button>
      </div>
    )
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center text-xs px-3 py-1.5 rounded-full border"
        style={{ borderColor: 'var(--border)', color: 'var(--muted)', backgroundColor: 'var(--card)', minHeight: '44px' }}
      >
        Change date or time
      </button>
    )
  }

  return (
    // The outer div is full-width with no max-width so it forces a wrap in the
    // header's flex row; the inner div keeps the fields narrow. (max-w on the
    // flex item itself would let it sit beside the date and crowd the heading.)
    <div className="basis-full w-full mt-2">
    <div className="space-y-2 max-w-xs">
      <div>
        <label htmlFor="meeting-new-date" className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>
          New date
        </label>
        <input
          id="meeting-new-date"
          type="date"
          value={newDate}
          onChange={e => setNewDate(e.target.value)}
          className="w-full rounded-lg px-3 py-2 text-sm"
          style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)', minHeight: '44px' }}
        />
      </div>
      <div>
        <label htmlFor="meeting-new-time" className="text-xs uppercase tracking-widest block mb-1" style={{ color: 'var(--muted)' }}>
          Start time (optional)
        </label>
        <input
          id="meeting-new-time"
          type="time"
          value={newTime}
          onChange={e => setNewTime(e.target.value)}
          className="w-full rounded-lg px-3 py-2 text-sm"
          style={{ border: '1px solid var(--border)', backgroundColor: 'var(--background)', minHeight: '44px' }}
        />
      </div>

      {hasOpenPoll && (
        <p className="text-xs" style={{ color: 'var(--muted)' }}>
          This will also close the open date poll.
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}><AdminMessage>{error}</AdminMessage></p>
      )}

      <div className="flex gap-2">
        <button
          onClick={handleSave}
          disabled={!newDate || saving}
          className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button
          onClick={() => { setOpen(false); setError(null) }}
          disabled={saving}
          className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
          style={{ border: '1px solid var(--border)', color: 'var(--muted)', minHeight: '44px' }}
        >
          Cancel
        </button>
      </div>
    </div>
    </div>
  )
}
