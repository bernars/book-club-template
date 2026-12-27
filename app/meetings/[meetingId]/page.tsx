import { notFound } from 'next/navigation'
import Link from 'next/link'
import {
  getClubToday,
  getMeetingServer,
  getOpenSchedulePollServer,
  getMemberOptionsServer,
  getLastHostServer,
  getFutureMeetingsServer,
} from '@/lib/data-server'
import { getHostNotesForVisitor } from '@/lib/host-notes'
import { formatDate, formatMeetingTime, staleRsvps, daysUntil, isCloseMeeting, renderStars, averageStars, isPastMeeting } from '@/lib/utils'
import { format, parseISO } from 'date-fns'
import BookPreviewCompact from '@/components/BookPreviewCompact'
import HostSignUp from '@/components/HostSignUp'
import HostRemoveButton from '@/components/HostRemoveButton'
import HostTakeoverButton from '@/components/HostTakeoverButton'
import HostNotesForm from '@/components/HostNotesForm'
import RSVPWidget from '@/components/RSVPWidget'
import SchedulePollResponse from '@/components/SchedulePollResponse'
import DiscussionQuestions from '@/components/DiscussionQuestions'
import RatingForm from '@/components/RatingForm'
import ShelfButton from '@/components/ShelfButton'
import UpcomingBookNudge from '@/components/UpcomingBookNudge'
import MeetingScheduleControl from '@/components/MeetingScheduleControl'

export default async function MeetingDetailPage({
  params,
}: {
  params: Promise<{ meetingId: string }>
}) {
  const { meetingId } = await params
  const [meeting, today] = await Promise.all([getMeetingServer(meetingId), getClubToday()])
  if (!meeting) notFound()

  // Past-ness is derived from the date, not a completion flag: a meeting whose
  // date has passed, that has a book and wasn't cancelled, is past and opens
  // ratings on its own (#181).
  if (isPastMeeting(meeting, today)) {
    return <PastMeetingDetail meetingId={meetingId} />
  }

  return <UpcomingMeetingDetail meetingId={meetingId} />
}

// ── Upcoming ──────────────────────────────────────────────────────────────────

async function UpcomingMeetingDetail({ meetingId }: { meetingId: string }) {
  const [meeting, poll, allMembers, lastHost, futureMeetings, hostNotes, today] =
    await Promise.all([
      getMeetingServer(meetingId),
      getOpenSchedulePollServer(meetingId),
      getMemberOptionsServer(),
      getLastHostServer(),
      getFutureMeetingsServer(),
      getHostNotesForVisitor(meetingId),
      getClubToday(),
    ])

  if (!meeting) notFound()

  const book = meeting.book
  const rsvps = meeting.rsvps ?? []
  const days = daysUntil(meeting.date, today)

  // The book is the club's current pick only if this is the soonest upcoming
  // meeting that has a book; a later one is a plain club selection (#205).
  const nextBookedMeeting = futureMeetings.find(m => m.book_id)
  const isCurrentPick = nextBookedMeeting?.id === meeting.id

  // People who agreed to a date that has since moved
  const staleResponderNames = staleRsvps(rsvps, meeting.date_changed_at)
    .map(r => r.member?.name)
    .filter((name): name is string => !!name)

  const close = isCloseMeeting(days)

  const bookSection = (
    <section
      key="book"
      aria-label="Book"
      className="rounded-xl p-6 space-y-4"
      style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
    >
      <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
        We&apos;re reading
      </p>
      {book ? (
        <>
          <BookPreviewCompact
            book={book}
            clubStatus={isCurrentPick ? { type: 'current-pick' } : { type: 'club-selection', date: meeting.date }}
          />
          <UpcomingBookNudge book={book} meetingDate={meeting.date} />
        </>
      ) : (
        <p className="text-sm italic" style={{ color: 'var(--muted)' }}>
          Book not yet assigned
        </p>
      )}
    </section>
  )

  const hostSection = (
    <section
      key="host"
      aria-label="Host"
      className="rounded-xl p-6"
      style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
    >
      <p className="text-xs uppercase tracking-widest mb-3" style={{ color: 'var(--muted)' }}>
        Hosted by
      </p>
      {meeting.host ? (
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <Link
              href={`/members/${meeting.host.id}`}
              className="text-xl font-semibold hover:underline"
              style={{ color: 'inherit' }}
            >
              {meeting.host.name}
            </Link>
            <HostRemoveButton meetingId={meeting.id} hostId={meeting.host.id} />
            <HostTakeoverButton
              meetingId={meeting.id}
              hostId={meeting.host.id}
              hostName={meeting.host.name}
            />
          </div>
          <HostNotesForm
            key={hostNotes.visible ? 'shown' : 'hidden'}
            meetingId={meeting.id}
            hostId={meeting.host.id}
            existingNotes={hostNotes.notes}
            hidden={!hostNotes.visible}
          />
        </div>
      ) : (
        <>
          <HostSignUp meetingId={meeting.id} />
          {lastHost && (
            <p className="text-xs mt-3" style={{ color: 'var(--muted)' }}>
              Last hosted by{' '}
              <Link
                href={`/members/${lastHost.id}`}
                className="hover:underline"
                style={{ color: 'inherit' }}
              >
                {lastHost.name}
              </Link>{' '}
              ({format(parseISO(lastHost.date), 'MMM d, yyyy')})
            </p>
          )}
        </>
      )}
    </section>
  )

  const datePollSection = poll ? (
    <section
      key="date-poll"
      aria-label="Date poll"
      className="rounded-xl p-6 space-y-4"
      style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a' }}
    >
      <div>
        <p className="text-xs uppercase tracking-widest mb-1" style={{ color: '#b45309' }}>
          Date poll
        </p>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          The default date may not work for everyone — mark which dates work for you.
        </p>
      </div>
      <SchedulePollResponse poll={poll} />
      {poll.responses && poll.responses.length > 0 && (
        <div className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
          <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
            Responses so far ({poll.responses.length})
          </p>
          {poll.proposed_dates.map(date => {
            const available = poll.responses!.filter(r => r.available_dates.includes(date))
            return (
              <div key={date} className="flex items-center justify-between">
                <span className="text-sm">{format(parseISO(date), 'EEE, MMM d')}</span>
                <div className="flex items-center gap-2">
                  <div className="flex gap-1">
                    {available.map(r => (
                      <span
                        key={r.id}
                        className="text-xs px-2 py-0.5 rounded-full"
                        style={{ backgroundColor: '#dcfce7', color: '#16a34a' }}
                      >
                        {r.member?.name}
                      </span>
                    ))}
                  </div>
                  <span className="text-sm font-medium" style={{ color: 'var(--accent)' }}>
                    {available.length}
                    <span role="img" aria-label="available"> ✓</span>
                  </span>
                </div>
              </div>
            )
          })}
          {(() => {
            const cantMake = poll.responses!.filter(r => r.available_dates.length === 0)
            if (cantMake.length === 0) return null
            return (
              <div className="flex items-center justify-between pt-1" style={{ borderTop: '1px solid var(--border)' }}>
                <span className="text-sm" style={{ color: 'var(--muted)' }}>Can&apos;t make any date</span>
                <div className="flex gap-1">
                  {cantMake.map(r => (
                    <span
                      key={r.id}
                      className="text-xs px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: '#fee2e2', color: '#dc2626' }}
                    >
                      {r.member?.name}
                    </span>
                  ))}
                </div>
              </div>
            )
          })()}
        </div>
      )}
    </section>
  ) : null

  const rsvpSection = (
    <section
      key="rsvp"
      aria-label="RSVP"
      className="rounded-xl p-6"
      style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
    >
      <p className="text-xs uppercase tracking-widest mb-3" style={{ color: 'var(--muted)' }}>
        RSVP
      </p>
      {staleResponderNames.length > 0 && (
        <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
          The date has changed since{' '}
          {new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(staleResponderNames)}{' '}
          replied.
        </p>
      )}
      <RSVPWidget
        meetingId={meeting.id}
        initialRsvps={rsvps}
        allMembers={allMembers}
        hasHost={!!meeting.host_id}
        dateChangedAt={meeting.date_changed_at}
        meetingDate={meeting.date}
      />
    </section>
  )

  const questionsSection = (
    <section
      key="questions"
      id="discussion-questions"
      aria-label="Discussion questions"
      className="rounded-xl p-6"
      style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
    >
      <DiscussionQuestions meetingId={meeting.id} meetingDate={meeting.date} />
    </section>
  )

  // Close mode (≤10 days): surface attendance and host first, then book, then questions
  // Far mode (>10 days): lead with the book
  const sections = close
    ? [datePollSection, rsvpSection, hostSection, bookSection, questionsSection]
    : [datePollSection, bookSection, hostSection, rsvpSection, questionsSection]

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb">
        <ol className="flex items-center gap-2 text-sm" style={{ color: 'var(--muted)' }}>
          <li>
            <Link href="/meetings" className="hover:underline" style={{ color: 'inherit' }}>
              Meetings
            </Link>
          </li>
          <li aria-hidden="true">›</li>
          <li aria-current="page" style={{ color: 'var(--foreground)' }}>
            {formatDate(meeting.date)}
          </li>
        </ol>
      </nav>

      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--accent)' }}>
          {formatDate(meeting.date)}
        </h1>
        <div className="flex items-center gap-3 flex-wrap">
          <p
            className="text-sm"
            style={{ color: days <= 7 ? 'var(--accent)' : 'var(--muted)' }}
          >
            {meeting.start_time
              ? `${formatMeetingTime(meeting.start_time)} · `
              : ''}
            {days === 0 ? 'Today!' : days === 1 ? 'Tomorrow' : `In ${days} days`}
          </p>
          {!meeting.start_time && (
            <p className="text-sm" style={{ color: 'var(--muted)' }}>No time set</p>
          )}
          {meeting.status === 'upcoming' && (
            <MeetingScheduleControl
              meetingId={meeting.id}
              date={meeting.date}
              startTime={meeting.start_time}
              hostId={meeting.host_id}
              hasOpenPoll={!!poll}
            />
          )}
          <a
            href="#discussion-questions"
            className="sm:hidden inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border"
            style={{ borderColor: 'var(--border)', color: 'var(--muted)', backgroundColor: 'var(--card)' }}
          >
            <span aria-hidden="true">💬</span>
            <span>Discussion questions</span>
            <span aria-hidden="true">↓</span>
          </a>
        </div>
      </div>

      {sections}
    </div>
  )
}

// ── Past ──────────────────────────────────────────────────────────────────────

async function PastMeetingDetail({ meetingId }: { meetingId: string }) {
  const meeting = await getMeetingServer(meetingId)
  if (!meeting) notFound()

  const book = meeting.book
  const ratings = meeting.ratings ?? []
  const avg = averageStars(ratings)
  const monthYear = format(parseISO(meeting.date), 'MMMM yyyy')

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb">
        <ol className="flex items-center gap-2 text-sm" style={{ color: 'var(--muted)' }}>
          <li>
            <Link href="/meetings" className="hover:underline" style={{ color: 'inherit' }}>
              Meetings
            </Link>
          </li>
          <li aria-hidden="true">›</li>
          <li aria-current="page" style={{ color: 'var(--foreground)' }}>
            {monthYear}
          </li>
        </ol>
      </nav>

      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--accent)' }}>
          {monthYear}
        </h1>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {formatDate(meeting.date)}
          {meeting.host && (
            <>
              {' · Hosted by '}
              <Link
                href={`/members/${meeting.host.id}`}
                className="hover:underline"
                style={{ color: 'inherit' }}
              >
                {meeting.host.name}
              </Link>
            </>
          )}
        </p>
      </div>

      {/* Book */}
      {book && (
        <section
          aria-label="Book"
          className="rounded-xl p-6"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        >
          <BookPreviewCompact
            book={book}
            clubStatus={{ type: 'club-selection', date: meeting.date }}
            footer={
              avg !== null ? (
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
              ) : undefined
            }
          />
        </section>
      )}

      {/* What we thought — individual ratings */}
      {ratings.length > 0 && (
        <section
          aria-label="What we thought"
          className="rounded-xl p-6"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        >
          <p className="text-xs uppercase tracking-widest mb-4" style={{ color: 'var(--muted)' }}>
            What we thought
          </p>
          <div className="space-y-3">
            {ratings.map(r => (
              <div key={r.id} className="flex items-start gap-3">
                {r.member ? (
                  <Link
                    href={`/members/${r.member.id}`}
                    className="text-sm font-medium shrink-0 hover:underline"
                    style={{ minWidth: '6rem', color: 'inherit' }}
                  >
                    {r.member.name}
                  </Link>
                ) : (
                  <span className="text-sm font-medium shrink-0" style={{ minWidth: '6rem' }}>
                    Member
                  </span>
                )}
                <span
                  role="img"
                  aria-label={`${r.stars ?? 0} out of 5 stars`}
                  style={{ color: '#f59e0b', letterSpacing: '0.05em' }}
                >
                  {renderStars(r.stars ?? 0)}
                </span>
                {!r.reaction_is_private && r.reaction && (
                  <span className="text-sm" style={{ color: 'var(--muted)' }}>
                    {r.reaction}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Your rating */}
      {book && (
        <section
          aria-label="Your rating"
          className="rounded-xl p-6 space-y-4"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        >
          <p className="text-xs uppercase tracking-widest" style={{ color: 'var(--muted)' }}>
            Your rating
          </p>
          <ShelfButton bookId={book.id} clubRatings={ratings} />
          <RatingForm meetingId={meeting.id} bookId={book.id} existingRatings={ratings} />
        </section>
      )}

      {/* Discussion questions */}
      <section
        aria-label="Discussion questions"
        className="rounded-xl p-6"
        style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
      >
        <DiscussionQuestions meetingId={meeting.id} meetingDate={meeting.date} />
      </section>
    </div>
  )
}

// ── Nomination card (inline — only used on this page) ─────────────────────────

