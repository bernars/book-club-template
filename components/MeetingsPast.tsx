'use client'

import { useEffect, useState } from 'react'
import { formatShortDate } from '@/lib/utils'
import type { Meeting, Member, Book } from '@/lib/types'
import MeetingDetail from './MeetingDetail'

/**
 * The admin Past tab. Rows open the admin meeting detail (same component the
 * Upcoming tab uses), which is where a past meeting can be cancelled as a record
 * correction (#181). The member-facing page — with ratings, reactions, and
 * discussion questions — is linked from that detail.
 */
export default function MeetingsPast({ members, books }: { members: Member[]; books: Book[] }) {
  const [meetings, setMeetings] = useState<Meeting[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/meetings?when=past')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('load failed'))))
      .then((data: Meeting[]) => setMeetings(Array.isArray(data) ? data : []))
      .catch(() => setLoadError(true))
  }, [])

  const openMeeting = openId && meetings ? meetings.find(m => m.id === openId) ?? null : null

  if (openMeeting) {
    return (
      <MeetingDetail
        meeting={openMeeting}
        members={members}
        books={books}
        onBack={() => setOpenId(null)}
        onChanged={updated =>
          setMeetings(prev => {
            if (!prev) return prev
            // Cancelling a past meeting takes it out of Past (it didn't happen).
            if (updated.status === 'cancelled') return prev.filter(m => m.id !== updated.id)
            return prev.map(m => (m.id === updated.id ? updated : m))
          })
        }
        onDeleted={id => {
          setMeetings(prev => (prev ? prev.filter(m => m.id !== id) : prev))
          setOpenId(null)
        }}
      />
    )
  }

  if (loadError) {
    return (
      <p role="alert" className="text-sm" style={{ color: '#dc2626' }}>
        Couldn&apos;t load past meetings. Reload the page.
      </p>
    )
  }

  if (!meetings) {
    return <p className="text-sm" style={{ color: 'var(--muted)' }}>Loading…</p>
  }

  if (meetings.length === 0) {
    return <p className="text-sm" style={{ color: 'var(--muted)' }}>No past meetings yet.</p>
  }

  // Most recent first.
  const sorted = [...meetings].sort((a, b) => b.date.localeCompare(a.date))

  const card = {
    backgroundColor: 'var(--card)',
    border: '1px solid var(--border)',
    borderRadius: '0.75rem',
  }

  return (
    <div className="space-y-3">
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        A record of the club&apos;s past meetings.
      </p>
      {sorted.map(m => (
        <button
          key={m.id}
          onClick={() => setOpenId(m.id)}
          aria-label={`Manage the ${formatShortDate(m.date)} meeting`}
          className="w-full text-left p-4 flex items-center gap-3"
          style={{ ...card, minHeight: '44px' }}
        >
          <span className="flex-1 min-w-0">
            <span className="font-medium block truncate">{m.book?.title ?? 'No book recorded'}</span>
            <span className="text-sm block" style={{ color: 'var(--muted)' }}>
              {formatShortDate(m.date)}{m.host ? ` · ${m.host.name}` : ''}
            </span>
          </span>
          <span className="text-sm shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true">
            Manage ›
          </span>
        </button>
      ))}
    </div>
  )
}
