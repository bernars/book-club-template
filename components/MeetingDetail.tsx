'use client'

import Link from 'next/link'
import { useClubToday } from '@/lib/ClubSettingsContext'
import { formatShortDate, formatWeekday, isPastMeeting } from '@/lib/utils'
import type { Meeting, Member, Book } from '@/lib/types'
import { HostManager, MeetingBookControl, SchedulePollManager } from './AdminDashboard'
import MeetingScheduleControl from './MeetingScheduleControl'
import DeleteMeetingSection from './DeleteMeetingSection'
import CancelMeetingSection from './CancelMeetingSection'
import ReinstateMeetingSection from './ReinstateMeetingSection'

/**
 * The per-meeting admin view. Composes the existing single-meeting managers,
 * scoped to one meeting — which is also how this fixes #138 (Host/Complete/Poll
 * previously only ever acted on the soonest upcoming meeting).
 *
 * A cancelled meeting shows a banner and only Delete: its date/host/book aren't
 * being planned anymore. Reschedule lives in the Date section; cancel emails the
 * club (#182); delete is the destructive path (#136).
 */
export default function MeetingDetail({
  meeting,
  members,
  books,
  onBack,
  onChanged,
  onDeleted,
}: {
  meeting: Meeting
  members: Member[]
  books: Book[]
  onBack: () => void
  onChanged: (m: Meeting) => void
  onDeleted: (id: string) => void
}) {
  const isPast = isPastMeeting(meeting, useClubToday())
  const time = meeting.start_time ? ` · ${meeting.start_time.slice(0, 5)}` : ''

  const sectionStyle = {
    backgroundColor: 'var(--card)',
    border: '1px solid var(--border)',
    borderRadius: '0.75rem',
  }

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="text-sm" style={{ color: 'var(--muted)', minHeight: '44px' }}>
        ← All meetings
      </button>

      <h2 className="text-2xl font-bold">
        {formatWeekday(meeting.date)}, {formatShortDate(meeting.date)}{time}
      </h2>

      {isPast && (
        <Link
          href={`/meetings/${meeting.id}`}
          className="text-sm inline-block"
          style={{ color: 'var(--accent)', minHeight: '44px' }}
        >
          View the discussion →
        </Link>
      )}

      {meeting.status === 'cancelled' ? (
        <>
          <section
            aria-label="Cancelled"
            className="p-4 space-y-1"
            style={{ backgroundColor: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '0.75rem' }}
          >
            <p className="text-sm font-semibold" style={{ color: '#b91c1c' }}>
              This meeting is cancelled.
            </p>
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              Its book, host, RSVPs, and any ratings are kept. Reinstate it below to bring
              it back, or delete to remove this record entirely.
            </p>
          </section>
          <ReinstateMeetingSection
            meeting={meeting}
            onReinstated={updated => {
              onChanged(updated)
              onBack()
            }}
          />
          <DeleteMeetingSection meeting={meeting} onDeleted={onDeleted} />
        </>
      ) : (
        <>
      <section aria-label="Date" className="p-4 space-y-3" style={sectionStyle}>
        <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
          Date
        </h3>
        {/* Reused as-is; it refreshes via router.refresh(), so the dashboard's
            in-memory copy can lag until reload — see PR note. */}
        <MeetingScheduleControl
          meetingId={meeting.id}
          date={meeting.date}
          startTime={meeting.start_time}
          hostId={meeting.host_id}
          hasOpenPoll={false}
          onSaved={({ date, startTime }) =>
            onChanged({ ...meeting, date, start_time: startTime })
          }
        />
        <SchedulePollManager
          meetings={[meeting]}
          onResolved={(_id, date) => onChanged({ ...meeting, date })}
        />
      </section>

      <section aria-label="Host" className="p-4 space-y-3" style={sectionStyle}>
        <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
          Host
        </h3>
        <HostManager meeting={meeting} members={members} onUpdated={onChanged} />
      </section>

      <section aria-label="Book" className="p-4 space-y-3" style={sectionStyle}>
        <h3 className="text-xs uppercase tracking-widest font-semibold" style={{ color: 'var(--muted)' }}>
          Book
        </h3>
        <MeetingBookControl meeting={meeting} books={books} onUpdated={onChanged} />
      </section>

      {/* Reschedule lives in the Date section above. For an upcoming meeting,
          cancel emails the club and delete removes the record. Once a meeting has
          happened it's the club's record: delete is gone (it would erase the
          ratings), but cancel stays as an after-the-fact correction for a meeting
          that didn't actually happen — quietly, no email (#181). */}
      {isPast ? (
        <CancelMeetingSection
          meeting={meeting}
          past
          onCancelled={updated => {
            onChanged(updated)
            onBack()
          }}
        />
      ) : (
        <>
          <CancelMeetingSection
            meeting={meeting}
            onCancelled={updated => {
              onChanged(updated)
              onBack()
            }}
          />
          <DeleteMeetingSection meeting={meeting} onDeleted={onDeleted} />
        </>
      )}
        </>
      )}
    </div>
  )
}
