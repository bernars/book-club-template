'use client'

import Link from 'next/link'
import { useState, useEffect } from 'react'
import { useMember } from '@/lib/MemberContext'
import { getMemberRankedVote } from '@/lib/data'
import type { Meeting, VoteRound } from '@/lib/types'
import BookPreview from './BookPreview'

/**
 * Renders the "We're reading" content for a meeting card.
 *
 * States (in priority order):
 * 1. Book assigned → show book
 * 2. Active suggesting round for this meeting → amber "Suggest books" CTA
 * 3. Active voting/extended round for this meeting → teal "Vote" CTA
 * 4. Completed round for this meeting + member voted → quiet "Thanks for voting!" line
 * 5. Everything else → "Book TBD" placeholder
 *
 * variant="home" uses the larger home-page book layout (64×96 cover, description).
 * variant="meetings" uses the compact meetings-page layout (40×60 cover, non-fiction badge).
 */
export default function MeetingBookSection({
  meeting,
  activeVoteRound,
  completedVoteRound,
  variant = 'home',
}: {
  meeting: Meeting
  activeVoteRound: VoteRound | null
  completedVoteRound: VoteRound | null
  variant?: 'home' | 'meetings'
}) {
  const { memberId } = useMember()
  const [hasVoted, setHasVoted] = useState<boolean | null>(null)

  const book = meeting.book

  const roundForThisMeeting =
    activeVoteRound?.target_meeting_id === meeting.id ? activeVoteRound : null

  const completedRoundForThisMeeting =
    completedVoteRound?.target_meeting_id === meeting.id ? completedVoteRound : null

  // Re-check only when the round itself changes, not whenever its object is rebuilt.
  const completedRoundId = completedRoundForThisMeeting?.id

  useEffect(() => {
    if (!completedRoundId || !memberId) return
    getMemberRankedVote(completedRoundId, memberId).then(vote =>
      setHasVoted(vote !== null)
    )
  }, [completedRoundId, memberId])

  // ── Book assigned ────────────────────────────────────────────────────────────

  if (book) {
    return (
      <BookPreview
        book={book}
        clubStatus={{ type: 'current-pick' }}
        noShell
        featured={variant === 'home'}
      />
    )
  }

  // ── No book yet — show CTA based on vote round state ─────────────────────────

  if (roundForThisMeeting?.status === 'suggesting') {
    return (
      <Link
        href="/books"
        className="inline-flex items-center text-sm font-medium px-4 py-2.5 rounded-lg"
        style={{
          backgroundColor: '#fffbeb',
          border: '1px solid #fcd34d',
          color: '#92400e',
          minHeight: '44px',
        }}
      >
        Suggest books for this meeting →
      </Link>
    )
  }

  if (
    roundForThisMeeting?.status === 'voting' ||
    roundForThisMeeting?.status === 'extended'
  ) {
    return (
      <Link
        href="/vote"
        className="inline-flex items-center text-sm font-medium px-4 py-2.5 rounded-lg"
        style={{
          backgroundColor: 'var(--accent)',
          color: '#fff',
          minHeight: '44px',
        }}
      >
        Vote on the book for this meeting →
      </Link>
    )
  }

  if (completedRoundForThisMeeting && hasVoted === true) {
    return (
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        <span aria-hidden="true">✓ </span>Thanks for voting! The chosen book will appear here soon.
      </p>
    )
  }

  return (
    <p className="text-sm italic" style={{ color: 'var(--muted)' }}>
      Book TBD
    </p>
  )
}
