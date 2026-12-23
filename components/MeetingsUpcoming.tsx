'use client'

import { useState } from 'react'
import { formatShortDate, formatWeekday } from '@/lib/utils'
import type { Meeting, Member, Book } from '@/lib/types'
import MeetingDetail from './MeetingDetail'
import { NewMeetingForm } from './AdminDashboard'

/** Local date as YYYY-MM-DD, for lexical comparison against meeting.date. */
function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Days from today to a YYYY-MM-DD date, using local midnight. */
function daysAway(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const target = new Date(y, m - 1, d)
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  return Math.round((target.getTime() - now.getTime()) / 86_400_000)
}

type Tiers = {
  next: Meeting | null
  comingUp: Meeting[]
  later: Meeting[]
}

/** Splits upcoming meetings into the tiers the list renders.
 *
 * Only future meetings appear here: past-dated meetings are handled on the Past
 * tab, since completion is automatic once the date passes (#181). Cancelled
 * meetings whose date hasn't passed are shown alongside the real ones (flagged,
 * by date) so the admin sees them the way members do, but they're never "next".
 * Past-dated cancelled meetings drop off. */
export function classifyUpcoming(meetings: Meeting[], today: string): Tiers {
  const future = meetings
    .filter(m => m.status === 'upcoming' && m.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))

  const cancelledFuture = meetings
    .filter(m => m.status === 'cancelled' && m.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))

  const [next, ...rest] = future

  // Merge cancelled meetings into the by-date buckets so they appear in place,
  // flagged, but they're never "next".
  const byDate = (a: Meeting, b: Meeting) => a.date.localeCompare(b.date)
  const comingUp = [...rest, ...cancelledFuture].filter(m => daysAway(m.date) <= 92).sort(byDate)
  const later = [...rest, ...cancelledFuture].filter(m => daysAway(m.date) > 92).sort(byDate)

  return { next: next ?? null, comingUp, later }
}

function rowTitle(m: Meeting): string {
  const time = m.start_time ? ` · ${m.start_time.slice(0, 5)}` : ''
  return `${formatWeekday(m.date)}, ${formatShortDate(m.date)}${time}`
}

function metaLine(m: Meeting): string {
  const book = m.book ? m.book.title : 'No book yet'
  const host = m.host ? `Hosted by ${m.host.name}` : 'No host yet'
  return `${book} · ${host}`
}

const card = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: '0.75rem',
}

function MeetingRow({
  meeting,
  onOpen,
  accent,
  meta,
}: {
  meeting: Meeting
  onOpen: () => void
  accent?: boolean
  meta?: string
}) {
  const isCancelled = meeting.status === 'cancelled'
  return (
    <button
      onClick={onOpen}
      aria-label={`Manage the ${rowTitle(meeting)} meeting`}
      className="w-full text-left p-4 flex items-center gap-3"
      style={{ ...card, borderColor: accent ? '#fcd34d' : 'var(--border)', minHeight: '44px' }}
    >
      <span className="flex-1 min-w-0 space-y-1">
        {isCancelled && (
          <span
            className="inline-block text-xs font-semibold uppercase tracking-widest px-2 py-0.5 rounded-full"
            style={{ backgroundColor: '#fef2f2', border: '1px solid #fca5a5', color: '#b91c1c' }}
          >
            Cancelled
          </span>
        )}
        <span className="font-semibold block">{rowTitle(meeting)}</span>
        <span className="text-sm block" style={{ color: 'var(--muted)' }}>
          {meta ?? metaLine(meeting)}
        </span>
      </span>
      <span className="text-sm shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true">
        Manage ›
      </span>
    </button>
  )
}

export default function MeetingsUpcoming({
  meetings,
  members,
  books,
  onMeetingChanged,
  onMeetingCreated,
  onMeetingDeleted,
}: {
  meetings: Meeting[]
  members: Member[]
  books: Book[]
  onMeetingChanged: (m: Meeting) => void
  onMeetingCreated: (m: Meeting) => void
  onMeetingDeleted: (id: string) => void
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [showLater, setShowLater] = useState(false)

  const openMeeting = openId ? meetings.find(m => m.id === openId) ?? null : null

  if (openMeeting) {
    return (
      <MeetingDetail
        meeting={openMeeting}
        members={members}
        books={books}
        onBack={() => setOpenId(null)}
        onChanged={onMeetingChanged}
        onDeleted={id => {
          onMeetingDeleted(id)
          setOpenId(null)
        }}
      />
    )
  }

  if (creating) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => setCreating(false)}
          className="text-sm"
          style={{ color: 'var(--muted)', minHeight: '44px' }}
        >
          ← All meetings
        </button>
        <NewMeetingForm
          members={members}
          books={books}
          onCreated={m => {
            onMeetingCreated(m)
            setCreating(false)
          }}
        />
      </div>
    )
  }

  const { next, comingUp, later } = classifyUpcoming(meetings, todayStr())

  return (
    <div className="space-y-6">
      <section aria-label="Next meeting" className="space-y-2">
        <h2 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
          Next meeting
        </h2>
        {next ? (
          <MeetingRow meeting={next} onOpen={() => setOpenId(next.id)} />
        ) : (
          <p className="text-sm" style={{ color: 'var(--muted)' }}>No upcoming meeting.</p>
        )}
      </section>

      {comingUp.length > 0 && (
        <section aria-label="Coming up" className="space-y-2">
          <h2 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
            Coming up
          </h2>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Start the book vote early — members need time to get a copy.
          </p>
          {comingUp.map(m => (
            <MeetingRow key={m.id} meeting={m} onOpen={() => setOpenId(m.id)} />
          ))}
        </section>
      )}

      {later.length > 0 && (
        <section aria-label="Scheduled further out" className="space-y-2">
          <button
            onClick={() => setShowLater(v => !v)}
            aria-expanded={showLater}
            className="text-sm w-full text-left"
            style={{ color: 'var(--muted)', minHeight: '44px' }}
          >
            {showLater ? '▾' : '▸'} {later.length} more scheduled through {formatShortDate(later[later.length - 1].date)}
          </button>
          {showLater && (
            <div className="flex flex-wrap gap-2">
              {later.map(m => (
                <button
                  key={m.id}
                  onClick={() => setOpenId(m.id)}
                  aria-label={`Manage the ${rowTitle(m)} meeting`}
                  className="text-sm px-3 rounded-lg"
                  style={{ ...card, minHeight: '44px' }}
                >
                  {formatShortDate(m.date)}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="flex justify-end">
        <button
          onClick={() => setCreating(true)}
          className="text-sm px-3 py-2 rounded-lg"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)', minHeight: '44px' }}
        >
          New meeting
        </button>
      </div>
    </div>
  )
}
