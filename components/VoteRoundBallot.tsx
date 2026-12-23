'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMember } from '@/lib/MemberContext'
import { formatShortDate } from '@/lib/utils'
import SignInPrompt from './SignInPrompt'
import BookPreview from './BookPreview'
import type { VoteRoundNomination, RankedVote } from '@/lib/types'
import { ERROR_CODES, failureBody, failureMessage } from '@/lib/shared-messages'

type Props = {
  roundId: string
  nominations: VoteRoundNomination[]
  voteCloseDate: string
  voteCount: number
  totalMembers: number
  existingVote: RankedVote | null
}

export default function VoteRoundBallot({
  roundId,
  nominations,
  voteCloseDate,
  voteCount,
  totalMembers,
  existingVote,
}: Props) {
  const { memberId } = useMember()
  const router = useRouter()

  const [picks, setPicks] = useState<Record<1 | 2 | 3, string | null>>({
    1: existingVote?.rank_1_book_id ?? null,
    2: existingVote?.rank_2_book_id ?? null,
    3: existingVote?.rank_3_book_id ?? null,
  })

  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(!!existingVote)
  const [error, setError] = useState<string | null>(null)

  function assignRank(rank: 1 | 2 | 3, bookId: string) {
    setPicks(prev => {
      const next = { ...prev }
      for (const r of [1, 2, 3] as const) {
        if (next[r] === bookId) next[r] = null
      }
      next[rank] = bookId
      return next
    })
    setSubmitted(false)
  }

  function clearRank(rank: 1 | 2 | 3) {
    setPicks(prev => ({ ...prev, [rank]: null }))
    setSubmitted(false)
  }

  async function handleSubmit() {
    if (!memberId) return
    if (!picks[1]) {
      setError('Please pick at least a 1st choice.')
      return
    }
    setError(null)
    setLoading(true)

    const res = await fetch(`/api/vote-rounds/${roundId}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rank1: picks[1],
        rank2: picks[2],
        rank3: picks[3],
      }),
    })

    setLoading(false)

    if (!res.ok) {
      // The cost differs: a first vote isn't counted, a changed vote keeps the
      // earlier picks (#247). A closed round may still reopen if it's extended,
      // so nothing here promises a result.
      const body = await failureBody(res)
      setError(
        existingVote
          ? failureMessage(body, 'Your changes weren\'t saved, so your earlier picks still count. Select Update my picks again.', {
              [ERROR_CODES.votingClosed]: 'Voting has closed, so your changes weren\'t saved. Your earlier picks still count.',
              [ERROR_CODES.voteRoundNotFound]: 'This vote round no longer exists. Refresh the page to see if another vote is open.',
            })
          : failureMessage(body, 'Your picks weren\'t saved, so you haven\'t voted yet. Select Submit my picks again.', {
              [ERROR_CODES.votingClosed]: 'Voting has closed, so your picks weren\'t counted.',
              [ERROR_CODES.voteRoundNotFound]: 'This vote round no longer exists. Refresh the page to see if another vote is open.',
            }),
      )
      return
    }

    setSubmitted(true)
    router.refresh()
  }

  const rankLabels: Record<1 | 2 | 3, string> = { 1: '1st', 2: '2nd', 3: '3rd' }
  const rankColors: Record<1 | 2 | 3, string> = {
    1: '#16a34a',
    2: 'var(--accent)',
    3: '#ca8a04',
  }

  if (!memberId) {
    return (
      <div className="space-y-4">
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {voteCount} of {totalMembers} member{totalMembers !== 1 ? 's' : ''} have voted
          {' · '}results revealed when voting closes
        </p>
        <SignInPrompt action="vote" />
      </div>
    )
  }

  return (
    <div className="space-y-6">

      {/* Vote count — blind (no results) */}
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        {voteCount} of {totalMembers} member{totalMembers !== 1 ? 's' : ''} have voted
        {' · '}results revealed when voting closes
      </p>

      {/* Nominations */}
      <div className="space-y-3">
        {nominations.map(nom => {
          const book = nom.book!
          const currentRank = ([1, 2, 3] as const).find(r => picks[r] === book.id) ?? null

          const metaNode = (
            <>
              {currentRank && (
                <span className="sr-only">Ranked {rankLabels[currentRank]} choice. </span>
              )}
              {book.suggestion_note && (
                <p className="text-xs italic mt-0.5" style={{ color: 'var(--muted)' }}>
                  &ldquo;{book.suggestion_note}&rdquo;
                </p>
              )}
            </>
          )

          const actionsNode = (
            <div className="flex gap-1.5 flex-wrap">
              {([1, 2, 3] as const).map(rank => {
                const isAssigned = picks[rank] === book.id
                const takenByOther = picks[rank] !== null && picks[rank] !== book.id
                return (
                  <button
                    key={rank}
                    onClick={() => isAssigned ? clearRank(rank) : assignRank(rank, book.id)}
                    disabled={!isAssigned && takenByOther}
                    aria-label={`${isAssigned ? 'Remove' : 'Set as'} ${rankLabels[rank]} choice: ${book.title}`}
                    aria-pressed={isAssigned}
                    className="text-xs px-2.5 py-1.5 rounded-full font-medium transition-colors disabled:opacity-30"
                    style={{
                      backgroundColor: isAssigned ? rankColors[rank] : 'transparent',
                      color: isAssigned ? '#fff' : rankColors[rank],
                      border: `1.5px solid ${rankColors[rank]}`,
                      minHeight: '44px',
                      minWidth: '44px',
                    }}
                  >
                    {rankLabels[rank]}
                  </button>
                )
              })}
            </div>
          )

          return (
            <BookPreview
              key={nom.id}
              book={book}
              meta={metaNode}
              actions={actionsNode}
              border={currentRank ? `2px solid ${rankColors[currentRank]}` : undefined}
            />
          )
        })}
      </div>

      {/* Current picks summary */}
      {(picks[1] || picks[2] || picks[3]) && (
        <div className="rounded-xl px-4 py-3 space-y-1" style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}>
          <p className="text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--muted)' }}>Your picks</p>
          {([1, 2, 3] as const).map(rank => {
            const book = nominations.find(n => n.book_id === picks[rank])?.book
            if (!book) return null
            return (
              <p key={rank} className="text-sm">
                <span className="font-semibold" style={{ color: rankColors[rank] }}>{rankLabels[rank]}</span>
                {' — '}{book.title}
              </p>
            )
          })}
        </div>
      )}

      {error && (
        <p id="ballot-error" className="text-sm" role="alert" style={{ color: '#dc2626' }}>{error}</p>
      )}

      {submitted ? (
        <div role="status" aria-live="polite" aria-atomic="true">
          <p className="text-sm font-medium" style={{ color: '#16a34a' }}>
            <span aria-hidden="true">✓ </span>Your picks are saved.
          </p>
          <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
            You can update them any time before voting closes on {formatShortDate(voteCloseDate)}.
          </p>
        </div>
      ) : (
        <button
          onClick={handleSubmit}
          disabled={!picks[1] || loading}
          aria-describedby={error ? 'ballot-error' : undefined}
          className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
        >
          {loading ? 'Saving…' : existingVote ? 'Update my picks' : 'Submit my picks'}
        </button>
      )}
    </div>
  )
}
