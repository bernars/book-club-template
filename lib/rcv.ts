import type { RankedVote, VoteRoundNomination } from './types'

/**
 * A single vote transfer: when a book is eliminated, each ballot counting for it
 * moves to that ballot's next choice still in the running. `to_book_id` is null
 * when the ballot has no remaining ranked choice (it is exhausted and drops out).
 */
export interface RcvTransfer {
  to_book_id: string | null
  count: number
}

/** How a tie for the fewest votes was settled. See breakTie for the steps. */
export interface RcvTieBreak {
  tied_book_ids: string[]
  /** The books still level when the deciding step was reached. */
  compared_book_ids: string[]
  decided_by: 'ranked' | 'ranked_first' | 'interest' | 'random'
}

/**
 * One round of the count. `tallies` are the first-active-choice counts among the
 * books still in the running at the start of the round (books at 0 are included).
 * A round eliminates one book (with the resulting `transfers`), drops every book
 * with no votes, or produces a winner (`winner_book_id` + `win_reason`).
 * Rounds saved before ties were recorded have neither optional field.
 */
export interface RcvRoundTrace {
  round: number
  tallies: { book_id: string; votes: number }[]
  eliminated_book_id: string | null
  no_vote_book_ids?: string[]
  tie_break?: RcvTieBreak
  transfers: RcvTransfer[]
  winner_book_id: string | null
  win_reason: 'majority' | 'last_standing' | null
}

/**
 * The full round-by-round record of a ranked-choice count, persisted when a vote
 * round closes so the winner email reports what actually happened rather than
 * recomputing a story that could differ if the algorithm ever changes.
 */
export interface RcvTrace {
  total_votes: number
  /** Votes needed to win: floor(total/2) + 1. */
  majority_threshold: number
  rounds: RcvRoundTrace[]
}

export interface RcvResult {
  winner: string | null
  trace: RcvTrace | null
}

/**
 * Runs instant-runoff (ranked choice) voting.
 *
 * Returns the winning book_id (or null if there are no votes) plus a
 * round-by-round trace of tallies, eliminations, and transfers.
 * Ties for the fewest votes are settled by breakTie.
 */
export function runRCV(
  votes: RankedVote[],
  nominations: VoteRoundNomination[]
): RcvResult {
  if (votes.length === 0 || nominations.length === 0) {
    return { winner: null, trace: null }
  }

  // Map book_id → interest_count_snapshot for tiebreaking
  const interestByBook = new Map<string, number>(
    nominations.map(n => [n.book_id, n.interest_count_snapshot])
  )

  const candidates = new Set(nominations.map(n => n.book_id))
  const totalVotes = votes.length
  const majorityThreshold = Math.floor(totalVotes / 2) + 1

  const rounds: RcvRoundTrace[] = []
  const finish = (): RcvResult => ({
    winner: rounds[rounds.length - 1]?.winner_book_id ?? null,
    trace: { total_votes: totalVotes, majority_threshold: majorityThreshold, rounds },
  })

  let roundNum = 0

  while (candidates.size > 0) {
    roundNum++

    // Count first-choice votes for each remaining candidate
    const counts = new Map<string, number>()
    for (const candidate of candidates) counts.set(candidate, 0)

    for (const vote of votes) {
      const choice = firstActiveChoice(vote, candidates)
      if (choice) counts.set(choice, (counts.get(choice) ?? 0) + 1)
    }

    const tallies = [...counts.entries()]
      .map(([book_id, votes]) => ({ book_id, votes }))
      .sort((a, b) => b.votes - a.votes)

    // Check for majority winner
    let majorityWinner: string | null = null
    for (const [bookId, count] of counts) {
      if (count > totalVotes / 2) {
        majorityWinner = bookId
        break
      }
    }
    if (majorityWinner) {
      rounds.push({
        round: roundNum,
        tallies,
        eliminated_book_id: null,
        transfers: [],
        winner_book_id: majorityWinner,
        win_reason: 'majority',
      })
      return finish()
    }

    if (candidates.size === 1) {
      const last = [...candidates][0]
      rounds.push({
        round: roundNum,
        tallies,
        eliminated_book_id: null,
        transfers: [],
        winner_book_id: last,
        win_reason: 'last_standing',
      })
      return finish()
    }

    // Books with no votes go together. Dropping them one at a time gives the same
    // result, since they have no votes to move, but would report a "tie" each time.
    const noVotes = tallies.filter(t => t.votes === 0).map(t => t.book_id)
    if (noVotes.length > 0 && noVotes.length < candidates.size) {
      rounds.push({
        round: roundNum,
        tallies,
        eliminated_book_id: null,
        no_vote_book_ids: noVotes,
        transfers: [],
        winner_book_id: null,
        win_reason: null,
      })
      for (const id of noVotes) candidates.delete(id)
      continue
    }

    // Eliminate the candidate with fewest votes
    const minVotes = Math.min(...counts.values())
    const atMin = [...counts.entries()]
      .filter(([, c]) => c === minVotes)
      .map(([id]) => id)
    const { eliminated: toEliminate, tieBreak } = breakTie(atMin, votes, interestByBook)

    // Record where the eliminated book's votes go: each ballot counting for it
    // moves to its next choice still in the running (or exhausts).
    const remaining = new Set(candidates)
    remaining.delete(toEliminate)
    const transferCounts = new Map<string | null, number>()
    for (const vote of votes) {
      if (firstActiveChoice(vote, candidates) !== toEliminate) continue
      const dest = firstActiveChoice(vote, remaining)
      transferCounts.set(dest, (transferCounts.get(dest) ?? 0) + 1)
    }
    const transfers: RcvTransfer[] = [...transferCounts.entries()].map(
      ([to_book_id, count]) => ({ to_book_id, count })
    )

    rounds.push({
      round: roundNum,
      tallies,
      eliminated_book_id: toEliminate,
      ...(tieBreak && { tie_break: tieBreak }),
      transfers,
      winner_book_id: null,
      win_reason: null,
    })

    candidates.delete(toEliminate)
  }

  return { winner: null, trace: null }
}

/**
 * Picks which of the books tied for the fewest votes is eliminated. Each step
 * keeps only the books that did worst on it, and the first step to leave one
 * book decides: ranked by fewest people, ranked 1st by fewest, marked as
 * interested by fewest, then at random. Rankings come first because they show
 * what people wanted in this vote. Small clubs tie often.
 */
function breakTie(
  tied: string[],
  votes: RankedVote[],
  interestByBook: Map<string, number>,
): { eliminated: string; tieBreak: RcvTieBreak | null } {
  if (tied.length === 1) return { eliminated: tied[0], tieBreak: null }

  const steps: { by: RcvTieBreak['decided_by']; score: (id: string) => number }[] = [
    {
      by: 'ranked',
      score: id => votes.filter(v => [v.rank_1_book_id, v.rank_2_book_id, v.rank_3_book_id].includes(id)).length,
    },
    { by: 'ranked_first', score: id => votes.filter(v => v.rank_1_book_id === id).length },
    { by: 'interest', score: id => interestByBook.get(id) ?? 0 },
  ]

  let left = tied
  for (const { by, score } of steps) {
    const lowest = Math.min(...left.map(score))
    const next = left.filter(id => score(id) === lowest)
    if (next.length === 1) {
      return { eliminated: next[0], tieBreak: { tied_book_ids: tied, compared_book_ids: left, decided_by: by } }
    }
    left = next
  }
  return {
    eliminated: left[Math.floor(Math.random() * left.length)],
    tieBreak: { tied_book_ids: tied, compared_book_ids: left, decided_by: 'random' },
  }
}

function firstActiveChoice(vote: RankedVote, candidates: Set<string>): string | null {
  for (const bookId of [vote.rank_1_book_id, vote.rank_2_book_id, vote.rank_3_book_id]) {
    if (bookId && candidates.has(bookId)) return bookId
  }
  return null
}
