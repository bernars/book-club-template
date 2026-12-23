import { describe, it, expect } from 'vitest'
import { buildWinnerEmailHtml } from './winner-email'
import type { RcvTrace } from './rcv'

const TITLES: Record<string, string> = {
  overstory: 'The Overstory',
  circe: 'Circe',
  piranesi: 'Piranesi',
}
const titleOf = (id: string) => TITLES[id] ?? id

const TRACE: RcvTrace = {
  total_votes: 6,
  majority_threshold: 4,
  rounds: [
    {
      round: 1,
      tallies: [
        { book_id: 'overstory', votes: 3 },
        { book_id: 'circe', votes: 2 },
        { book_id: 'piranesi', votes: 1 },
      ],
      eliminated_book_id: 'piranesi',
      transfers: [{ to_book_id: 'overstory', count: 1 }],
      winner_book_id: null,
      win_reason: null,
    },
    {
      round: 2,
      tallies: [
        { book_id: 'overstory', votes: 4 },
        { book_id: 'circe', votes: 2 },
      ],
      eliminated_book_id: null,
      transfers: [],
      winner_book_id: 'overstory',
      win_reason: 'majority',
    },
  ],
}

const BASE = {
  winnerTitle: 'The Overstory',
  winnerAuthor: 'Richard Powers',
  meetingDate: '2026-08-15',
  monthYear: 'July 2026',
  titleOf,
  libraryLink: 'https://library.example/overstory',
  libraryName: 'Example Library',
  appUrl: 'https://club.example',
}

describe('buildWinnerEmailHtml — completed ranked count', () => {
  const html = buildWinnerEmailHtml({ ...BASE, status: 'complete', trace: TRACE })

  it('announces the winner (bold + italic) and the meeting date in one paragraph', () => {
    expect(html).toContain(
      "we're reading <strong><em>The Overstory</em></strong> by Richard Powers! This is our book for the"
    )
  })

  it('no longer explains ranked choice in the abstract', () => {
    expect(html).not.toContain('How we picked this month')
    expect(html).not.toContain('Suggestion refresh')
    expect(html).not.toContain('Interest round')
    expect(html).not.toContain('Each person still had exactly one vote')
  })

  it('lets the real rundown carry, with a link to a general explainer', () => {
    expect(html).toContain('How the July 2026 vote went')
    expect(html).toContain(
      'No book reached the 4 votes needed for a majority, so <em>Piranesi</em>, with the fewest, was eliminated.'
    )
    expect(html).toContain('New to ranked choice voting?')
    expect(html).toContain('fairvote.org')
  })

  it('drops the unsubstantiated "broadest appeal" claim', () => {
    expect(html).not.toContain('broadest appeal')
  })

  it('places "What about the other books?" after the rundown', () => {
    expect(html.indexOf('How the July 2026 vote went')).toBeLessThan(
      html.indexOf('What about the other books?')
    )
  })

  it('keeps the reflective closing line', () => {
    expect(html).toContain('The more people who really want to read the book we select')
  })

  // The civic nudge ships in every winner email and points at the live FairVote
  // tracker, so it asserts nothing that could go stale (#218).
  it('includes the ranked-choice-voting civic line linking the FairVote tracker', () => {
    expect(html).toContain('Check whether RCV is planned or in place for future elections where you live')
    expect(html).toContain('https://fairvote.org/where-is-ranked-choice-voting-used/')
  })
})

describe('buildWinnerEmailHtml — fallback round', () => {
  // No ranked count ran, so there is no trace.
  const html = buildWinnerEmailHtml({ ...BASE, status: 'fallback', trace: null })

  it('does not narrate a ranked count that never happened', () => {
    expect(html).not.toContain('How the July 2026 vote went')
    expect(html).not.toContain('New to ranked choice voting?')
    expect(html).not.toContain('<strong>Round 1:</strong>')
  })

  it('explains the interest-based fallback instead', () => {
    expect(html).toContain(
      "didn't get enough ballots for a ranked count, so we went with the book that had the most interest"
    )
  })

  it('still announces the winner', () => {
    expect(html).toContain("we're reading <strong><em>The Overstory</em></strong>")
  })
})

describe('buildWinnerEmailHtml — legacy round with no trace', () => {
  // A round that completed before traces were captured: no rundown to show, and
  // no abstract explainer any more — just the announcement.
  const html = buildWinnerEmailHtml({ ...BASE, status: 'complete', trace: null })

  it('shows neither a rundown nor a fallback explanation', () => {
    expect(html).not.toContain('How the July 2026 vote went')
    expect(html).not.toContain("didn't get enough ballots")
    expect(html).toContain("we're reading <strong><em>The Overstory</em></strong>")
  })
})

describe('buildWinnerEmailHtml — optional pieces', () => {
  it('omits the meeting line when there is no meeting date', () => {
    const html = buildWinnerEmailHtml({ ...BASE, meetingDate: null, status: 'complete', trace: TRACE })
    expect(html).not.toContain('This is our book for')
  })
})
