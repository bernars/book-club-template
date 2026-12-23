'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { CheckCircle } from 'lucide-react'
import { formatShortDate } from '@/lib/utils'
import { getMemberRankedVote } from '@/lib/data'
import { useMember } from '@/lib/MemberContext'
import type { VoteRound } from '@/lib/types'

export default function VoteRoundBanner({
  round,
  hideButton = false,
  clubTab = false,
}: {
  round: VoteRound
  hideButton?: boolean
  clubTab?: boolean
}) {
  const { memberId } = useMember()
  const [hasDone, setHasDone] = useState(false)

  const isSuggesting = round.status === 'suggesting'
  const closeDate = round.status === 'extended'
    ? round.extended_closes_at!
    : isSuggesting
      ? round.suggestion_closes_at!
      : round.vote_closes_at

  useEffect(() => {
    if (!memberId || isSuggesting) return
    getMemberRankedVote(round.id, memberId).then(vote => setHasDone(!!vote))
  }, [memberId, round.id, isSuggesting])

  // Quiet inline state — shown on Club tab after member has voted (not during suggestion window)
  if (memberId && hasDone && clubTab && !isSuggesting) {
    const doneText = isSuggesting ? 'You\'ve weighed in' : 'You\'ve voted'
    const changeText = isSuggesting ? 'Change your picks' : 'Change your vote'
    const href = isSuggesting ? '/books?tab=club' : '/vote'

    return (
      <p className="text-xs" style={{ color: 'var(--muted)' }}>
        {doneText} ·{' '}
        <Link
          href={href}
          className="hover:underline"
          style={{ color: 'var(--muted)', minHeight: '44px', display: 'inline-flex', alignItems: 'center' }}
        >
          {changeText}
        </Link>
      </p>
    )
  }

  // Dimmed / collapsed state — shown after member has voted (not during suggestion window)
  if (memberId && hasDone && !isSuggesting) {
    const doneText = isSuggesting ? 'You\'ve weighed in' : 'You\'ve voted'
    const changeText = isSuggesting ? 'Change your picks →' : 'Change your vote →'
    const href = isSuggesting ? '/books?tab=club' : '/vote'

    return (
      <div
        className="rounded-xl px-4 flex items-center gap-3"
        style={{ backgroundColor: '#fffbeb', minHeight: '44px' }}
        role="region"
        aria-label={isSuggesting ? 'Book suggestion window open' : 'Book vote open'}
      >
        <CheckCircle size={15} style={{ color: '#b45309', flexShrink: 0 }} aria-hidden />
        <p className="text-sm flex-1" style={{ color: '#b45309' }}>
          {doneText}
        </p>
        <Link
          href={href}
          className="text-sm hover:underline shrink-0"
          style={{ color: '#b45309', minHeight: '44px', display: 'inline-flex', alignItems: 'center' }}
        >
          {changeText}
        </Link>
      </div>
    )
  }

  // Full banner — shown when member hasn't participated yet (or isn't signed in)
  if (isSuggesting) {
    return (
      <div
        className="rounded-xl px-4 py-4 flex items-center justify-between gap-4"
        style={{ backgroundColor: '#fffbeb', border: '1px solid #fcd34d' }}
        role="region"
        aria-label="Book suggestion window open"
      >
        <div>
          <p className="text-sm font-semibold" style={{ color: '#92400e' }}>
            <span aria-hidden="true">📖 </span>Help us pick our next book!
          </p>
          <p className="text-xs mt-0.5" style={{ color: '#b45309' }}>
            Mark what you&apos;d read and add new titles by {formatShortDate(closeDate)} — top 7 go to a vote.
          </p>
        </div>
        {!hideButton && (
          <Link
            href="/books?tab=club"
            className="shrink-0 text-sm px-3 py-2 rounded-lg font-medium"
            style={{ backgroundColor: '#d97706', color: '#fff', minHeight: '44px', display: 'flex', alignItems: 'center' }}
          >
            Browse books →
          </Link>
        )}
      </div>
    )
  }

  return (
    <div
      className="rounded-xl px-4 py-4 flex items-center justify-between gap-4"
      style={{ backgroundColor: '#fffbeb', border: '1px solid #fcd34d' }}
      role="region"
      aria-label="Book vote open"
    >
      <div>
        <p className="text-sm font-semibold" style={{ color: '#92400e' }}>
          <span aria-hidden="true">🗳️ </span>Time to vote on our next book!
        </p>
        <p className="text-xs mt-0.5" style={{ color: '#b45309' }}>
          Voting closes {formatShortDate(closeDate)}.
          {round.status === 'extended' && ' (extended)'}
        </p>
      </div>
      <Link
        href="/vote"
        className="shrink-0 text-sm px-3 py-2 rounded-lg font-medium"
        style={{ backgroundColor: '#d97706', color: '#fff', minHeight: '44px', display: 'flex', alignItems: 'center' }}
      >
        Vote now →
      </Link>
    </div>
  )
}
