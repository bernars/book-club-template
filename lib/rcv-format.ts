import type { RcvTrace, RcvRoundTrace, RcvTransfer } from './rcv'

/**
 * Renders the "How the {monthYear} vote went" section of the winner email as
 * HTML: one line of prose per round (what moved and what happened) followed by
 * that round's tallies. Pure and shared by the live email (lib/data-server.ts)
 * and the admin preview (components/EmailDiagnostics.tsx) so the two can't drift.
 *
 * `titleOf` resolves a book_id to its title; every id in the trace is a
 * nomination, so callers build the map from the round's nominations. Titles are
 * italicised wherever they appear. `introHtml`, when given, is inserted directly
 * under the heading (used for the "New to ranked choice voting?" link).
 */
export function formatRcvSectionHtml(
  trace: RcvTrace,
  monthYear: string,
  titleOf: (bookId: string) => string,
  introHtml = ''
): string {
  // Book titles render italic everywhere they appear.
  const em = (bookId: string) => `<em>${titleOf(bookId)}</em>`

  const rounds = trace.rounds
  const blocks = rounds
    .map((round, i) => {
      const prose = roundProse(round, rounds[i - 1] ?? null, trace, em)
      const bullets = round.tallies
        .map(t => `<li style="margin-bottom:2px">${em(t.book_id)} ${t.votes}</li>`)
        .join('')
      return `
      <p style="margin-bottom:4px"><strong>Round ${round.round}:</strong> ${prose}</p>
      <ul style="margin-top:0">${bullets}</ul>`
    })
    .join('')

  return `
    <p><strong>How the ${monthYear} vote went</strong></p>
    ${introHtml}
    ${blocks}`
}

/**
 * Builds the prose for one round: an opening clause describing the transfer that
 * arrived from the previous round's elimination (when there was one), followed by
 * this round's outcome (an elimination or the win). `title` renders a book title
 * (already italicised).
 */
function roundProse(
  round: RcvRoundTrace,
  prev: RcvRoundTrace | null,
  trace: RcvTrace,
  title: (bookId: string) => string
): string {
  const transferClause =
    prev && prev.eliminated_book_id && prev.transfers.length > 0
      ? transferSentence(prev, title)
      : null

  // Win rounds
  if (round.winner_book_id) {
    const winnerTitle = title(round.winner_book_id)

    if (!transferClause && prev) {
      return `${winnerTitle} was the only book still in the running, so it won.`
    }
    if (!transferClause) {
      // First-round win (immediate majority, or a single-book ballot).
      return round.win_reason === 'majority'
        ? `${winnerTitle} had a majority of first-choice votes and won.`
        : `${winnerTitle} was the only book in the running and won.`
    }

    if (round.win_reason === 'majority' && isSingleDestinationWin(prev!, round.winner_book_id)) {
      // Votes flowed to the winner and pushed it over the line — merge into one sentence.
      return `${transferClause}, which reached a majority and won.`
    }
    if (round.win_reason === 'majority') {
      return `${transferClause}. ${winnerTitle} reached a majority and won.`
    }
    // last_standing
    return `${transferClause}, leaving ${winnerTitle} as the only book still in the running, so it won.`
  }

  // Elimination rounds
  const noMajority = prev ? 'Still no majority' : `No book reached the ${trace.majority_threshold} votes needed for a majority`
  const opening = transferClause ? `${transferClause}. ${noMajority}` : noMajority

  if (round.no_vote_book_ids?.length) {
    const ids = round.no_vote_book_ids
    return `${opening}. ${listTitles(ids, title)} had no first-choice votes, so ${ids.length === 1 ? 'it was' : 'they were'} eliminated.`
  }
  if (round.tie_break) return `${opening}. ${tieSentences(round, title)}`

  const elimTitle = title(round.eliminated_book_id!)
  return transferClause
    ? `${opening}, so ${elimTitle} was eliminated.`
    : `${opening}, so ${elimTitle}, with the fewest, was eliminated.`
}

/** Which books tied, and what settled it: "A and B were tied. More people had ranked A 1st, so …" */
function tieSentences(round: RcvRoundTrace, title: (bookId: string) => string): string {
  const { tied_book_ids: tied, compared_book_ids: compared, decided_by: by } = round.tie_break!
  const out = title(round.eliminated_book_id!)
  const everyBook = tied.length === round.tallies.length
  const tie = `${listTitles(tied, title)} were tied${everyBook ? '' : ' for the fewest votes'}.`

  if (by === 'random') {
    return `${tie} Nothing else separated ${listTitles(compared, title)}, so the app picked at random and ${out} was eliminated.`
  }

  // With two books, name the one that stayed. With more, name the one that did worst.
  const pair = compared.length === 2
  const subject = pair ? title(compared.find(id => id !== round.eliminated_book_id)!) : out
  const amount = pair ? 'more' : 'the fewest'
  const reason = {
    ranked: `${amount} people had ranked ${subject} in their top 3`,
    ranked_first: `${amount} people had ranked ${subject} 1st`,
    interest: `${amount} members had marked themselves interested in ${subject}`,
  }[by]
  const lead =
    by === 'ranked'
      ? reason.charAt(0).toUpperCase() + reason.slice(1)
      : by === 'ranked_first'
        ? `The same number of people had ranked ${listTitles(compared, title)} in their top 3, but ${reason}`
        : `The rankings couldn't separate ${listTitles(compared, title)}, but ${reason}`
  return `${tie} ${lead}, so ${out} was eliminated.`
}

/** "A", "A and B", "A, B, and C". */
function listTitles(ids: string[], title: (bookId: string) => string): string {
  const titles = ids.map(title)
  return titles.length === 2 ? titles.join(' and ') : joinParts(titles)
}

/** True when all of the eliminated book's votes moved to a single book (the winner). */
function isSingleDestinationWin(prev: RcvRoundTrace, winnerId: string): boolean {
  return prev.transfers.length === 1 && prev.transfers[0].to_book_id === winnerId
}

/**
 * Describes the transfer produced by `prev`'s elimination. Three shapes:
 *   - clean single move → "The lone vote for X moved to … , Y"
 *   - all ballots exhaust → "Both votes for X had no remaining choice and dropped out"
 *   - split, or a mix of moves and exhaustion → "X's N votes moved to … — 1 to Y, and 1 that …"
 */
function transferSentence(
  prev: RcvRoundTrace,
  title: (bookId: string) => string
): string {
  const elimTitle = title(prev.eliminated_book_id!)
  const total = prev.transfers.reduce((sum, t) => sum + t.count, 0)
  const voters = total === 1 ? "that person's" : "those voters'"
  const destinations = prev.transfers.filter(t => t.to_book_id !== null)

  // All ballots exhausted — none moved anywhere.
  if (destinations.length === 0) {
    return `${countSubject(elimTitle, total)} had no remaining choice and dropped out`
  }

  // Exactly one destination and nothing exhausted — the clean case.
  if (prev.transfers.length === 1) {
    const destTitle = title(prev.transfers[0].to_book_id!)
    return `${countSubject(elimTitle, total)} moved to ${voters} next choice that was still in the running, ${destTitle}`
  }

  // Split across books, or a mix of moves and exhaustion.
  const parts = prev.transfers.map(t => transferPart(t, title))
  return `${elimTitle}'s ${total} votes moved to ${voters} next choice that was still in the running — ${joinParts(parts)}`
}

/** "The lone vote for X" / "Both votes for X" / "All N votes for X". */
function countSubject(elimTitle: string, total: number): string {
  if (total === 1) return `The lone vote for ${elimTitle}`
  if (total === 2) return `Both votes for ${elimTitle}`
  return `All ${total} votes for ${elimTitle}`
}

function transferPart(transfer: RcvTransfer, title: (bookId: string) => string): string {
  if (transfer.to_book_id === null) {
    return `${transfer.count} that had no remaining choice and dropped out`
  }
  return `${transfer.count} to ${title(transfer.to_book_id)}`
}

/** Oxford-style join: "a", "a, and b", "a, b, and c". */
function joinParts(parts: string[]): string {
  if (parts.length === 1) return parts[0]
  if (parts.length === 2) return `${parts[0]}, and ${parts[1]}`
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`
}
