import { describe, it, expect } from 'vitest'
import { runRCV } from './rcv'
import type { RankedVote, VoteRoundNomination } from './types'

function makeVote(overrides: Partial<RankedVote>): RankedVote {
  return {
    id: crypto.randomUUID(),
    round_id: 'round-1',
    member_id: crypto.randomUUID(),
    rank_1_book_id: null,
    rank_2_book_id: null,
    rank_3_book_id: null,
    submitted_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  }
}

function makeNomination(bookId: string, interestCount = 1): VoteRoundNomination {
  return { id: crypto.randomUUID(), round_id: 'round-1', book_id: bookId, interest_count_snapshot: interestCount }
}

const A = 'book-a'
const B = 'book-b'
const C = 'book-c'
const D = 'book-d'

describe('runRCV', () => {
  it('returns null with no votes', () => {
    const nominations = [makeNomination(A), makeNomination(B)]
    const result = runRCV([], nominations)
    expect(result.winner).toBeNull()
    expect(result.trace).toBeNull()
  })

  it('returns null with no nominations', () => {
    const votes = [makeVote({ rank_1_book_id: A })]
    const result = runRCV(votes, [])
    expect(result.winner).toBeNull()
    expect(result.trace).toBeNull()
  })

  it('returns the majority winner immediately', () => {
    const nominations = [makeNomination(A), makeNomination(B), makeNomination(C)]
    const votes = [
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: C }),
    ]
    expect(runRCV(votes, nominations).winner).toBe(A)
  })

  it('eliminates last-place and transfers votes', () => {
    // Round 1: A=2, B=2, C=1 → C eliminated
    // C voters had B as 2nd choice → B=3, A=2 → B wins
    const nominations = [makeNomination(A), makeNomination(B), makeNomination(C)]
    const votes = [
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: C, rank_2_book_id: B }),
    ]
    expect(runRCV(votes, nominations).winner).toBe(B)
  })

  it('uses interest count to break elimination ties', () => {
    // A=1, B=1, C=3 — A and B tied for last; B has higher interest → A eliminated
    const nominations = [makeNomination(A, 1), makeNomination(B, 5), makeNomination(C, 2)]
    const votes = [
      makeVote({ rank_1_book_id: A, rank_2_book_id: C }),
      makeVote({ rank_1_book_id: B, rank_2_book_id: C }),
      makeVote({ rank_1_book_id: C }),
      makeVote({ rank_1_book_id: C }),
      makeVote({ rank_1_book_id: C }),
    ]
    // A eliminated (lower interest), A's vote transfers to C → C wins with 4 votes
    expect(runRCV(votes, nominations).winner).toBe(C)
  })

  it('handles exhausted ballots (no transferable vote)', () => {
    // Voter only ranked A; A is eliminated; vote is exhausted
    const nominations = [makeNomination(A), makeNomination(B), makeNomination(C)]
    const votes = [
      makeVote({ rank_1_book_id: A }), // exhausted when A eliminated
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: C }),
    ]
    // A eliminated; B=2, C=1 → B wins
    expect(runRCV(votes, nominations).winner).toBe(B)
  })

  it('handles a single candidate', () => {
    const nominations = [makeNomination(A)]
    const votes = [makeVote({ rank_1_book_id: A })]
    expect(runRCV(votes, nominations).winner).toBe(A)
  })

  it('handles votes ranking books not in nominations (ignores them)', () => {
    const nominations = [makeNomination(A), makeNomination(B)]
    const votes = [
      makeVote({ rank_1_book_id: D, rank_2_book_id: A }), // D not nominated
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: B }),
    ]
    // D ignored; effective: A=2, B=1 → A wins
    expect(runRCV(votes, nominations).winner).toBe(A)
  })

  it('runs multiple elimination rounds correctly', () => {
    // 4 candidates, need 3 rounds
    const nominations = [makeNomination(A), makeNomination(B), makeNomination(C), makeNomination(D)]
    const votes = [
      makeVote({ rank_1_book_id: A, rank_2_book_id: B }),
      makeVote({ rank_1_book_id: A, rank_2_book_id: B }),
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: C, rank_2_book_id: B }),
      makeVote({ rank_1_book_id: D, rank_2_book_id: B }),
    ]
    // Round 1: A=2, B=1, C=1, D=1 — B/C/D tied; tiebreak by interest (all=1), random
    // This test just confirms a winner emerges — exact result depends on tiebreak
    const { winner } = runRCV(votes, nominations)
    expect(winner).not.toBeNull()
    expect([A, B, C, D]).toContain(winner)
  })
})

describe('runRCV ties', () => {
  const last = (r: ReturnType<typeof runRCV>) => r.trace!.rounds.find(x => x.tie_break)!

  // A and B are level at 2-2. Each case is settled by the next step down.
  it('keeps the book more people ranked, even when the other had more interest', () => {
    const result = runRCV(
      [
        makeVote({ rank_1_book_id: A }),
        makeVote({ rank_1_book_id: A }),
        makeVote({ rank_1_book_id: B }),
        makeVote({ rank_1_book_id: B, rank_2_book_id: A }),
      ],
      [makeNomination(A, 0), makeNomination(B, 9)],
    )
    expect(result.winner).toBe(A)
    expect(last(result).tie_break).toEqual({ tied_book_ids: [A, B], compared_book_ids: [A, B], decided_by: 'ranked' })
  })

  it('then keeps the book more people ranked 1st', () => {
    // C goes first (1 vote) and its vote moves to B: A=2, B=2. Three people
    // ranked each, but A was 1st twice and B once.
    const result = runRCV(
      [
        makeVote({ rank_1_book_id: A }),
        makeVote({ rank_1_book_id: A, rank_2_book_id: B }),
        makeVote({ rank_1_book_id: B, rank_2_book_id: A }),
        makeVote({ rank_1_book_id: C, rank_2_book_id: B }),
      ],
      [makeNomination(A, 0), makeNomination(B, 9), makeNomination(C, 0)],
    )
    expect(result.winner).toBe(A)
    expect(result.trace!.rounds.at(-2)!.tie_break).toEqual({ tied_book_ids: [A, B], compared_book_ids: [A, B], decided_by: 'ranked_first' })
  })

  it('then uses interest, then chance', () => {
    const votes = [makeVote({ rank_1_book_id: A }), makeVote({ rank_1_book_id: B })]
    const byInterest = runRCV(votes, [makeNomination(A, 1), makeNomination(B, 5)])
    expect(byInterest.winner).toBe(B)
    expect(last(byInterest).tie_break!.decided_by).toBe('interest')

    const byChance = runRCV(votes, [makeNomination(A, 1), makeNomination(B, 1)])
    expect([A, B]).toContain(byChance.winner)
    expect(last(byChance).tie_break!.decided_by).toBe('random')
  })

  it('drops every book with no votes together, without calling it a tie', () => {
    const result = runRCV(
      [
        makeVote({ rank_1_book_id: A }),
        makeVote({ rank_1_book_id: A }),
        makeVote({ rank_1_book_id: B, rank_2_book_id: A }),
        makeVote({ rank_1_book_id: B }),
      ],
      [makeNomination(A), makeNomination(B), makeNomination(C), makeNomination(D)],
    )
    const [first] = result.trace!.rounds
    expect(first).toMatchObject({ no_vote_book_ids: [C, D], eliminated_book_id: null, transfers: [] })
    expect(first.tie_break).toBeUndefined()
    expect(result.winner).toBe(A)
  })
})

describe('runRCV trace', () => {
  it('records a single round with a majority winner', () => {
    const nominations = [makeNomination(A), makeNomination(B), makeNomination(C)]
    const votes = [
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: C }),
    ]
    const { trace } = runRCV(votes, nominations)
    expect(trace).not.toBeNull()
    expect(trace!.total_votes).toBe(5)
    expect(trace!.majority_threshold).toBe(3) // floor(5/2)+1
    expect(trace!.rounds).toHaveLength(1)

    const round = trace!.rounds[0]
    expect(round.tallies).toEqual([
      { book_id: A, votes: 3 },
      { book_id: B, votes: 1 },
      { book_id: C, votes: 1 },
    ])
    expect(round.eliminated_book_id).toBeNull()
    expect(round.transfers).toEqual([])
    expect(round.winner_book_id).toBe(A)
    expect(round.win_reason).toBe('majority')
  })

  it('records eliminations and where the votes transferred', () => {
    // Round 1: A=2, B=2, C=1 → C eliminated; C's 2nd choice is B → B wins round 2
    const nominations = [makeNomination(A), makeNomination(B), makeNomination(C)]
    const votes = [
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: A }),
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: C, rank_2_book_id: B }),
    ]
    const { trace } = runRCV(votes, nominations)
    expect(trace!.rounds).toHaveLength(2)

    const [round1, round2] = trace!.rounds
    expect(round1.eliminated_book_id).toBe(C)
    expect(round1.transfers).toEqual([{ to_book_id: B, count: 1 }])
    expect(round2.winner_book_id).toBe(B)
    expect(round2.win_reason).toBe('majority')
    expect(round2.tallies).toEqual([
      { book_id: B, votes: 3 },
      { book_id: A, votes: 2 },
    ])
  })

  it('records exhausted transfers and a last-standing win', () => {
    // Interests force deterministic elimination order: A then C, both exhaust.
    // B never reaches the 3-vote majority, so it wins as the last book standing.
    const nominations = [makeNomination(A, 1), makeNomination(B, 10), makeNomination(C, 5)]
    const votes = [
      makeVote({ rank_1_book_id: A }), // exhausts when A eliminated
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: B }),
      makeVote({ rank_1_book_id: C }), // exhausts when C eliminated
    ]
    const { winner, trace } = runRCV(votes, nominations)
    expect(winner).toBe(B)
    expect(trace!.rounds).toHaveLength(3)

    expect(trace!.rounds[0].eliminated_book_id).toBe(A)
    expect(trace!.rounds[0].transfers).toEqual([{ to_book_id: null, count: 1 }])
    expect(trace!.rounds[1].eliminated_book_id).toBe(C)
    expect(trace!.rounds[1].transfers).toEqual([{ to_book_id: null, count: 1 }])

    const final = trace!.rounds[2]
    expect(final.winner_book_id).toBe(B)
    expect(final.win_reason).toBe('last_standing')
  })
})
