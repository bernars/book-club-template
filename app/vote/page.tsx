import { getRequestMember } from '@/lib/member-auth'
import { loadActiveVoteRound, getVoteRoundVoteCountServer, getMembersServer, getMemberRankedVoteServer } from '@/lib/data-server'
import VoteRoundBallot from '@/components/VoteRoundBallot'
import { formatShortDate } from '@/lib/utils'
import Link from 'next/link'
import { VOTE_UNAVAILABLE } from '@/lib/shared-messages'

export default async function VotePage() {
  const { round, failed } = await loadActiveVoteRound()

  if (!round || round.status === 'suggesting') {
    return (
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-4">
        <h1 className="text-3xl font-bold" style={{ color: 'var(--accent)' }}>
          Book Vote
        </h1>
        <div
          className="rounded-xl p-8 text-center"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
        >
          <p className="text-lg mb-2" style={{ color: 'var(--muted)' }}>
            {failed
              ? VOTE_UNAVAILABLE
              : round?.status === 'suggesting'
                ? 'Voting opens soon — suggestions are still being collected.'
                : 'No vote is currently open.'}
          </p>
          {round?.status === 'suggesting' && round.vote_opens_at && (
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              Voting opens {formatShortDate(round.vote_opens_at)}.
            </p>
          )}
          {/* The suggestions come from the same unreachable database. */}
          {!failed && (
            <Link
              href="/books"
              className="inline-block mt-4 text-sm px-4 py-2.5 rounded-lg"
              style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
            >
              Browse suggestions →
            </Link>
          )}
        </div>
      </div>
    )
  }

  // Preload the signed-in member's own ballot. The member comes from the
  // session: an id from a cookie the browser supplies (the old `bbc_member`)
  // would let anyone read any member's ballot before voting closes (#232).
  let existingVoteMemberId: string | null = null
  try {
    existingVoteMemberId = (await getRequestMember())?.id ?? null
  } catch {
    // Can't reach the database: show the ballot without a preload.
  }

  const [voteCount, members, existingVote] = await Promise.all([
    getVoteRoundVoteCountServer(round.id),
    getMembersServer(),
    existingVoteMemberId
      ? getMemberRankedVoteServer(round.id, existingVoteMemberId)
      : Promise.resolve(null),
  ])

  const closeDate = round.status === 'extended'
    ? round.extended_closes_at!
    : round.vote_closes_at

  const nominations = round.nominations ?? []

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-1" style={{ color: 'var(--accent)' }}>
          Vote for our next book
        </h1>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Rank your top 3 choices below. Results are revealed when voting closes on{' '}
          <strong>{formatShortDate(closeDate)}</strong>.
          {round.status === 'extended' && ' (voting extended)'}
        </p>
      </div>

      {nominations.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          No books have been nominated yet.
        </p>
      ) : (
        <VoteRoundBallot
          roundId={round.id}
          nominations={nominations}
          voteCloseDate={closeDate}
          voteCount={voteCount}
          totalMembers={members.length}
          existingVote={existingVote}
        />
      )}
    </div>
  )
}
