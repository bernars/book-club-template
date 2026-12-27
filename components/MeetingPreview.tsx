import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import type { Meeting, MeetingRsvp } from '@/lib/types'
import { formatDate, daysUntil, averageStars, renderStars, isCloseMeeting } from '@/lib/utils'

interface MeetingPreviewProps {
  meeting: Meeting
  /** Today's date where the club is, as YYYY-MM-DD */
  today: string
  /** Highlights this card as the next upcoming meeting */
  isNext?: boolean
}

export default function MeetingPreview({ meeting, today, isNext = false }: MeetingPreviewProps) {
  const book = meeting.book
  const isCancelled = meeting.status === 'cancelled'
  // Past-ness is the date, not a completion flag (#181). The card only picks a
  // layout; the list queries already decide which meetings appear where.
  const isPast = !isCancelled && meeting.date < today
  const ratings = meeting.ratings ?? []
  const avg = isPast ? averageStars(ratings) : null
  const monthYear = isPast
    ? format(parseISO(meeting.date), 'MMM yyyy').toUpperCase()
    : null
  const days = isPast ? null : daysUntil(meeting.date, today)
  const isClose = isNext && days !== null && isCloseMeeting(days)

  return (
    <Link
      href={`/meetings/${meeting.id}`}
      className="block rounded-xl overflow-hidden transition-opacity hover:opacity-90"
      style={{
        backgroundColor: 'var(--card)',
        border: isNext ? '2px solid var(--accent)' : '1px solid var(--border)',
        textDecoration: 'none',
        color: 'inherit',
      }}
    >
      {isNext && (
        <div
          className="px-5 py-2 text-xs font-bold uppercase tracking-widest"
          style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
        >
          Next Meeting
        </div>
      )}

      <div className="flex items-start gap-4 p-4">
        {/* Book cover */}
        {book?.cover_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={book.cover_url}
            alt=""
            aria-hidden="true"
            width={48}
            height={72}
            className="rounded shadow shrink-0 mt-0.5"
            style={{ width: 48, height: 72, objectFit: 'cover' }}
          />
        ) : (
          <div
            className="rounded shrink-0 mt-0.5"
            style={{ width: 48, height: 72, backgroundColor: 'var(--border)' }}
            aria-hidden="true"
          />
        )}

        {/* Details */}
        <div className="flex-1 min-w-0">
          {/* Cancelled pill — the word carries the state, so it isn't colour-only. */}
          {isCancelled && (
            <span
              className="inline-block text-xs font-semibold uppercase tracking-widest px-2 py-0.5 rounded-full mb-1"
              style={{ backgroundColor: '#fef2f2', border: '1px solid #fca5a5', color: '#b91c1c' }}
            >
              Cancelled
            </span>
          )}
          {/* Date line */}
          <div className="flex items-baseline gap-2 flex-wrap">
            <p className="font-semibold leading-tight">
              {isPast ? monthYear : formatDate(meeting.date)}
            </p>
            {!isPast && !isCancelled && days !== null && (
              <p
                className="text-sm"
                style={{ color: (isClose || days <= 7) ? 'var(--accent)' : 'var(--muted)' }}
              >
                {days === 0 ? 'Today!' : days === 1 ? 'Tomorrow' : `In ${days} days`}
              </p>
            )}
          </div>

          {isClose ? (
            <>
              {/* Host (close mode: normal text weight, not muted) */}
              {meeting.host ? (
                <p className="text-sm mt-1">Hosted by {meeting.host.name}</p>
              ) : (
                <span
                  className="inline-block text-xs px-2 py-0.5 rounded-full mt-1"
                  style={{ backgroundColor: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}
                >
                  No host yet
                </span>
              )}

              {/* RSVPs (close mode: normal text weight, not muted) */}
              <MeetingRsvpLine rsvps={meeting.rsvps ?? []} isNext={isNext} isClose />

              {/* Book (de-emphasized: muted, separated by a thin rule) */}
              {book && (
                <div className="mt-2 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
                  <p className="text-sm leading-snug" style={{ color: 'var(--muted)' }}>{book.title}</p>
                  <p className="text-xs" style={{ color: 'var(--muted)' }}>by {book.author}</p>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Book title + author */}
              {book ? (
                <>
                  <p className="font-medium leading-snug mt-1">{book.title}</p>
                  <p className="text-sm" style={{ color: 'var(--muted)' }}>
                    by {book.author}
                  </p>
                </>
              ) : (
                <p className="text-sm mt-1 italic" style={{ color: 'var(--muted)' }}>
                  Book not yet assigned
                </p>
              )}

              {/* Host */}
              {meeting.host ? (
                <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
                  Hosted by {meeting.host.name}
                </p>
              ) : isNext ? (
                <span
                  className="inline-block text-xs px-2 py-0.5 rounded-full mt-1"
                  style={{ backgroundColor: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}
                >
                  No host yet
                </span>
              ) : !isPast ? (
                <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
                  No host yet
                </p>
              ) : null}

              {/* RSVPs (upcoming only) */}
              {!isPast && <MeetingRsvpLine rsvps={meeting.rsvps ?? []} isNext={isNext} isClose={false} />}
            </>
          )}

          {/* Discussion question count (past only) */}
          {isPast && (meeting.discussion_questions?.length ?? 0) > 0 && (
            <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
              {meeting.discussion_questions!.length} discussion question{meeting.discussion_questions!.length !== 1 ? 's' : ''}
            </p>
          )}

          {/* Rating (past only) */}
          {isPast && avg !== null && (
            <p
              className="text-sm mt-1"
              role="img"
              aria-label={`Average ${avg.toFixed(1)} out of 5 stars`}
            >
              <span aria-hidden="true" style={{ color: '#f59e0b' }}>
                {renderStars(avg)}
              </span>
              <span className="ml-1 text-xs" aria-hidden="true" style={{ color: 'var(--muted)' }}>
                {avg.toFixed(1)}/5 · {ratings.length} rating{ratings.length !== 1 ? 's' : ''}
              </span>
            </p>
          )}
        </div>

      </div>

      <div
        className="px-4 pb-4 text-sm"
        style={{ color: 'var(--accent)' }}
        aria-hidden="true"
      >
        See meeting details →
      </div>
    </Link>
  )
}

function MeetingRsvpLine({ rsvps, isNext, isClose }: { rsvps: MeetingRsvp[]; isNext: boolean; isClose: boolean }) {
  const yes = rsvps.filter(r => r.status === 'yes' && r.member)
  const no = rsvps.filter(r => r.status === 'no' && r.member)

  if (yes.length === 0 && no.length === 0) {
    if (isNext) {
      return (
        <span
          className="inline-block text-xs px-2 py-0.5 rounded-full mt-1"
          style={{ backgroundColor: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}
        >
          No one&apos;s RSVPd yet
        </span>
      )
    }
    return (
      <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
        No one&apos;s RSVPd yet
      </p>
    )
  }

  return (
    <p className="text-sm mt-1" style={{ color: isClose ? 'inherit' : 'var(--muted)' }}>
      {yes.length > 0 && <>{yes.map(r => r.member!.name).join(', ')} coming</>}
      {yes.length > 0 && no.length > 0 && ' · '}
      {no.length > 0 && <>{no.map(r => r.member!.name).join(', ')} can&apos;t make it</>}
    </p>
  )
}
