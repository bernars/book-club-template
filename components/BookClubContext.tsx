'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { useClubToday } from '@/lib/ClubSettingsContext'
import { averageStars, renderStars, isQuestionsClosed } from '@/lib/utils'
import { getDiscussionQuestions, getMemberRankedVote } from '@/lib/data'
import type { Book, Meeting, DiscussionQuestion, ClubStatus } from '@/lib/types'
import { ERROR_CODES, MEETING_DELETED, failureBody, failureMessage } from '@/lib/shared-messages'
import BookInterestButton from './BookInterestButton'

const cardStyle = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
} as const

const QUESTION_CAP = 3

// ── Main component ───────────────────────────────────────────────────────────

export default function BookClubContext({
  book,
  memberId,
  clubStatus,
  upcomingMeeting,
  pastMeeting,
  activeVoteRoundId,
}: {
  book: Book
  memberId: string | null | undefined
  clubStatus: ClubStatus | undefined
  upcomingMeeting: Meeting | null
  pastMeeting: Meeting | null
  activeVoteRoundId: string | null
}) {
  const suggestedBy = book.suggested_by_member
  const wrap = (card: React.ReactNode) => <section aria-label="Club context">{card}</section>

  const type = clubStatus?.type

  if (type === 'up-for-vote') {
    return wrap(
      <UpForVoteCard activeVoteRoundId={activeVoteRoundId} memberId={memberId} suggestedBy={suggestedBy} />
    )
  }

  // The current pick, and a later upcoming selection, share a card (date, host,
  // discussion questions) — only the label differs.
  if (type === 'current-pick' && upcomingMeeting) {
    return wrap(
      <UpcomingPickCard meeting={upcomingMeeting} memberId={memberId} suggestedBy={suggestedBy} isCurrentPick />
    )
  }

  if (type === 'club-selection') {
    // Past meeting held → show the verdict and discussion. A later upcoming one →
    // the upcoming card. A cancelled-only selection → a bare label from the date.
    if (pastMeeting) return wrap(<ClubSelectionPastCard meeting={pastMeeting} suggestedBy={suggestedBy} />)
    if (upcomingMeeting) {
      return wrap(
        <UpcomingPickCard meeting={upcomingMeeting} memberId={memberId} suggestedBy={suggestedBy} isCurrentPick={false} />
      )
    }
    return wrap(<BareSelectionCard date={clubStatus!.date} suggestedBy={suggestedBy} />)
  }

  if (type === 'in-pool') {
    return wrap(<InPoolCard book={book} suggestedBy={suggestedBy} />)
  }

  // No club association at all — offer to suggest the book.
  if (!memberId) return null
  return wrap(<SuggestForClubCard bookId={book.id} />)
}

// ── Shared bits ──────────────────────────────────────────────────────────────

function SuggestedBy({ member }: { member: { id: string; name: string } }) {
  return (
    <p className="text-xs" style={{ color: 'var(--muted)' }}>
      Suggested by{' '}
      <Link
        href={`/members/${member.id}`}
        className="hover:underline"
        style={{ color: 'inherit' }}
      >
        {member.name}
      </Link>
    </p>
  )
}

function QuietLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="text-xs hover:underline inline-block"
      style={{ color: 'var(--muted)', minHeight: '44px', lineHeight: '44px' }}
    >
      {children}
    </Link>
  )
}

// ── In the suggestion pool ───────────────────────────────────────────────────

function InPoolCard({
  book,
  suggestedBy,
}: {
  book: Book
  suggestedBy?: { id: string; name: string }
}) {
  return (
    <div className="rounded-xl px-4 py-4 space-y-2.5" style={cardStyle}>
      <p className="text-sm font-medium" style={{ color: 'var(--foreground)' }}>
        In the suggestion pool
      </p>
      {suggestedBy && <SuggestedBy member={suggestedBy} />}
      <BookInterestButton bookId={book.id} initialInterests={book.interests ?? []} />
      <QuietLink href="/books?tab=club">See all suggestions →</QuietLink>
    </div>
  )
}

// ── Current pick / upcoming selection ────────────────────────────────────────

function UpcomingPickCard({
  meeting,
  memberId,
  suggestedBy,
  isCurrentPick,
}: {
  meeting: Meeting
  memberId: string | null | undefined
  suggestedBy?: { id: string; name: string }
  isCurrentPick: boolean
}) {
  return (
    <div className="rounded-xl px-4 py-4 space-y-3" style={cardStyle}>
      <div className="space-y-0.5">
        {isCurrentPick ? (
          <>
            <p className="text-sm font-medium" style={{ color: 'var(--accent)' }}>
              Current club pick
            </p>
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              Meeting{' '}
              <span style={{ color: 'var(--foreground)' }}>
                {format(parseISO(meeting.date), 'MMMM d')}
              </span>
              {meeting.host && (
                <>
                  {' '}· hosted by{' '}
                  <Link href={`/members/${meeting.host.id}`} className="hover:underline" style={{ color: 'inherit' }}>
                    {meeting.host.name}
                  </Link>
                </>
              )}
            </p>
          </>
        ) : (
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Club selection ·{' '}
            <span style={{ color: 'var(--foreground)' }}>
              {format(parseISO(meeting.date), 'MMMM yyyy')}
            </span>
            {meeting.host && (
              <>
                {' '}· hosted by{' '}
                <Link href={`/members/${meeting.host.id}`} className="hover:underline" style={{ color: 'inherit' }}>
                  {meeting.host.name}
                </Link>
              </>
            )}
          </p>
        )}
        {suggestedBy && <SuggestedBy member={suggestedBy} />}
      </div>

      <DiscussionQuestionsSection meeting={meeting} memberId={memberId} />

      <QuietLink href={`/meetings/${meeting.id}`}>See meeting details →</QuietLink>
    </div>
  )
}

// ── Cancelled or later selection with no held meeting to detail ──────────────

function BareSelectionCard({
  date,
  suggestedBy,
}: {
  date: string
  suggestedBy?: { id: string; name: string }
}) {
  return (
    <div className="rounded-xl px-4 py-3 space-y-1" style={cardStyle}>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Club selection ·{' '}
        <span style={{ color: 'var(--foreground)' }}>
          {format(parseISO(date), 'MMMM yyyy')}
        </span>
      </p>
      {suggestedBy && <SuggestedBy member={suggestedBy} />}
    </div>
  )
}

function DiscussionQuestionsSection({
  meeting,
  memberId,
}: {
  meeting: Meeting
  memberId: string | null | undefined
}) {
  const [questions, setQuestions] = useState<DiscussionQuestion[]>([])
  const closed = isQuestionsClosed(meeting.date, useClubToday())

  async function load() {
    const data = await getDiscussionQuestions(meeting.id, memberId ?? null)
    setQuestions(data)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meeting.id, memberId])

  const shown = questions.slice(0, QUESTION_CAP)
  const overflow = questions.length - shown.length

  return (
    <div className="pt-3 space-y-2" style={{ borderTop: '1px solid var(--border)' }}>
      <h3
        className="text-xs uppercase tracking-widest"
        style={{ color: 'var(--muted)' }}
      >
        Discussion questions ({questions.length})
      </h3>

      {shown.length > 0 && (
        <ul className="space-y-1.5">
          {shown.map(q => (
            <li key={q.id} className="text-sm" style={{ color: 'var(--foreground)' }}>
              &ldquo;{q.question_text}&rdquo;{' '}
              <span className="text-xs" style={{ color: 'var(--muted)' }}>
                — {q.asker_name}
              </span>
            </li>
          ))}
        </ul>
      )}

      {overflow > 0 && (
        <QuietLink href={`/meetings/${meeting.id}`}>
          +{overflow} more on the meeting page →
        </QuietLink>
      )}

      {!closed && memberId && (
        <AddQuestion
          meetingId={meeting.id}
          bookTitle={meeting.book?.title}
          onAdded={load}
        />
      )}
    </div>
  )
}

function AddQuestion({
  meetingId,
  bookTitle,
  onAdded,
}: {
  meetingId: string
  bookTitle?: string
  onAdded: () => Promise<void> | void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    setSubmitting(true)
    setError(null)
    const res = await fetch(`/api/meetings/${meetingId}/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionText: text }),
    })
    setSubmitting(false)
    if (!res.ok) {
      // Same control and wording as DiscussionQuestions' Add question (#247).
      setError(
        failureMessage(await failureBody(res), 'Your question wasn\'t added. What you typed is still there, so select Add question again.', {
          [ERROR_CODES.questionWindowClosed]: 'Questions for this meeting have closed, so yours wasn\'t added.',
          [ERROR_CODES.meetingNotFound]: MEETING_DELETED,
        }),
      )
      return
    }
    setText('')
    setOpen(false)
    await onAdded()
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-sm"
        style={{ color: 'var(--accent)', minHeight: '44px' }}
        aria-label={
          bookTitle
            ? `Add a discussion question for ${bookTitle}`
            : 'Add a discussion question'
        }
      >
        + Add a discussion question
      </button>
    )
  }

  return (
    <form onSubmit={handleAdd} className="space-y-2">
      <label htmlFor={`add-question-${meetingId}`} className="sr-only">
        Your discussion question
      </label>
      <textarea
        id={`add-question-${meetingId}`}
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="Your question…"
        rows={2}
        autoFocus
        className="w-full rounded-lg px-3 py-2 text-sm resize-none"
        style={{
          backgroundColor: 'var(--background)',
          border: '1px solid var(--border)',
          color: 'var(--foreground)',
        }}
      />
      {error && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={!text.trim() || submitting}
          className="text-sm px-4 py-2 rounded-lg disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
        >
          {submitting ? 'Adding…' : 'Add question'}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            setText('')
            setError(null)
          }}
          className="text-sm"
          style={{ color: 'var(--muted)', minHeight: '44px' }}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

// ── Up for a vote ────────────────────────────────────────────────────────────

function UpForVoteCard({
  activeVoteRoundId,
  memberId,
  suggestedBy,
}: {
  activeVoteRoundId: string | null
  memberId: string | null | undefined
  suggestedBy?: { id: string; name: string }
}) {
  const [hasVoted, setHasVoted] = useState<boolean | null>(null)

  useEffect(() => {
    if (!activeVoteRoundId || !memberId) {
      setHasVoted(null)
      return
    }
    getMemberRankedVote(activeVoteRoundId, memberId).then(vote =>
      setHasVoted(vote !== null)
    )
  }, [activeVoteRoundId, memberId])

  return (
    <div
      className="club-vote-pulse rounded-xl px-4 py-3 flex items-center gap-2"
      style={{ backgroundColor: 'var(--card)', border: '1px solid var(--accent)' }}
    >
      <span aria-hidden>📖</span>
      <div className="space-y-0.5">
        <p className="text-sm font-medium" style={{ color: 'var(--accent)' }}>
          Up for a vote right now
        </p>
        {suggestedBy && <SuggestedBy member={suggestedBy} />}
        {hasVoted !== null && (
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            {hasVoted ? 'You’ve ranked your picks ✓' : 'You haven’t ranked yet'}
          </p>
        )}
        <Link
          href="/vote"
          className="text-xs hover:underline inline-block"
          style={{ color: 'var(--accent)', minHeight: '44px', lineHeight: '44px' }}
        >
          Rank your picks →
        </Link>
      </div>
    </div>
  )
}

// ── Club selection (past, held) ──────────────────────────────────────────────

function ClubSelectionPastCard({
  meeting,
  suggestedBy,
}: {
  meeting: Meeting
  suggestedBy?: { id: string; name: string }
}) {
  const ratings = meeting.ratings ?? []
  const avg = averageStars(ratings)

  return (
    <div className="rounded-xl px-4 py-3 space-y-1" style={cardStyle}>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        Club selection ·{' '}
        <span style={{ color: 'var(--foreground)' }}>
          {format(parseISO(meeting.date), 'MMMM yyyy')}
        </span>
      </p>
      {suggestedBy && <SuggestedBy member={suggestedBy} />}
      {avg !== null && (
        <p
          className="text-sm"
          role="img"
          aria-label={`Club verdict: average ${avg.toFixed(1)} out of 5 stars from ${ratings.length} rating${ratings.length !== 1 ? 's' : ''}`}
        >
          <span aria-hidden="true" style={{ color: '#f59e0b' }}>
            {renderStars(avg)}
          </span>
          <span className="ml-1 text-xs" aria-hidden="true" style={{ color: 'var(--muted)' }}>
            {avg.toFixed(1)}/5 · {ratings.length} rating{ratings.length !== 1 ? 's' : ''}
          </span>
        </p>
      )}
      <QuietLink href={`/meetings/${meeting.id}`}>See the discussion →</QuietLink>
    </div>
  )
}

// ── Suggest for club (no association) ────────────────────────────────────────

function SuggestForClubCard({ bookId }: { bookId: string }) {
  const router = useRouter()
  const [suggesting, setSuggesting] = useState(false)
  const [suggestError, setSuggestError] = useState<string | null>(null)

  async function handleSuggest() {
    setSuggesting(true)
    setSuggestError(null)
    const res = await fetch(`/api/books/${bookId}/suggest`, {
      method: 'POST',
    })
    if (!res.ok) {
      // Same control and wording as the shelf card's Suggest for book club (#247).
      setSuggestError(
        failureMessage(await failureBody(res), 'The book wasn\'t suggested, so nothing has changed. Select Suggest for book club again.', {
          [ERROR_CODES.suggestedWithoutInterest]: 'The book is now suggested to the club, but your interest in it wasn\'t recorded. Select Suggest for book club again to record it.',
        }),
      )
      setSuggesting(false)
      return
    }
    setSuggesting(false)
    router.refresh()
  }

  return (
    <div className="rounded-xl px-4 py-3 space-y-2" style={cardStyle}>
      <button
        onClick={handleSuggest}
        disabled={suggesting}
        className="text-sm disabled:opacity-50"
        style={{ color: 'var(--accent)', minHeight: '44px' }}
        aria-label="Suggest this book for book club"
      >
        {suggesting ? 'Suggesting…' : '+ Suggest for book club'}
      </button>
      {suggestError && (
        <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>
          {suggestError}
        </p>
      )}
    </div>
  )
}
