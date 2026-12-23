import { describe, it, expect } from 'vitest'
import { formatRcvSectionHtml } from './rcv-format'
import type { RcvTrace } from './rcv'

const TITLES: Record<string, string> = {
  overstory: 'The Overstory',
  circe: 'Circe',
  tomorrow: 'Tomorrow and Tomorrow and Tomorrow',
  piranesi: 'Piranesi',
}
const titleOf = (id: string) => TITLES[id] ?? id

/** The canonical 3-round example the copy was approved against. */
const APPROVED_TRACE: RcvTrace = {
  total_votes: 8,
  majority_threshold: 5,
  rounds: [
    {
      round: 1,
      tallies: [
        { book_id: 'overstory', votes: 3 },
        { book_id: 'circe', votes: 2 },
        { book_id: 'tomorrow', votes: 2 },
        { book_id: 'piranesi', votes: 1 },
      ],
      eliminated_book_id: 'piranesi',
      transfers: [{ to_book_id: 'circe', count: 1 }],
      winner_book_id: null,
      win_reason: null,
    },
    {
      round: 2,
      tallies: [
        { book_id: 'overstory', votes: 3 },
        { book_id: 'circe', votes: 3 },
        { book_id: 'tomorrow', votes: 2 },
      ],
      eliminated_book_id: 'tomorrow',
      transfers: [{ to_book_id: 'overstory', count: 2 }],
      winner_book_id: null,
      win_reason: null,
    },
    {
      round: 3,
      tallies: [
        { book_id: 'overstory', votes: 5 },
        { book_id: 'circe', votes: 3 },
      ],
      eliminated_book_id: null,
      transfers: [],
      winner_book_id: 'overstory',
      win_reason: 'majority',
    },
  ],
}

describe('formatRcvSectionHtml', () => {
  const html = formatRcvSectionHtml(APPROVED_TRACE, 'July 2026', titleOf)

  it('titles the section with the month and year', () => {
    expect(html).toContain('How the July 2026 vote went')
  })

  it('reproduces the approved round 1 prose with an italicised title', () => {
    expect(html).toContain(
      'No book reached the 5 votes needed for a majority, so <em>Piranesi</em>, with the fewest, was eliminated.'
    )
  })

  it('reproduces the approved round 2 prose, naming where the vote moved', () => {
    expect(html).toContain(
      "The lone vote for <em>Piranesi</em> moved to that person's next choice that was still in the running, <em>Circe</em>. Still no majority, so <em>Tomorrow and Tomorrow and Tomorrow</em> was eliminated."
    )
  })

  it('merges the final transfer and the win into one sentence', () => {
    expect(html).toContain(
      "Both votes for <em>Tomorrow and Tomorrow and Tomorrow</em> moved to those voters' next choice that was still in the running, <em>The Overstory</em>, which reached a majority and won."
    )
  })

  it('renders each round\'s tallies as bullets with italic titles', () => {
    expect(html).toContain('<li style="margin-bottom:2px"><em>The Overstory</em> 5</li>')
    expect(html).toContain('<li style="margin-bottom:2px"><em>Piranesi</em> 1</li>')
  })

  it('inserts intro html under the heading when provided', () => {
    const withIntro = formatRcvSectionHtml(APPROVED_TRACE, 'July 2026', titleOf, '<p>INTRO</p>')
    const headingIdx = withIntro.indexOf('How the July 2026 vote went')
    const introIdx = withIntro.indexOf('<p>INTRO</p>')
    const round1Idx = withIntro.indexOf('Round 1:')
    expect(introIdx).toBeGreaterThan(headingIdx)
    expect(introIdx).toBeLessThan(round1Idx)
  })
})

describe('formatRcvSectionHtml edge cases', () => {
  it('describes a split with an exhausted ballot, and the "All N votes" subject', () => {
    const trace: RcvTrace = {
      total_votes: 8,
      majority_threshold: 5,
      rounds: [
        {
          round: 1,
          tallies: [
            { book_id: 'overstory', votes: 4 },
            { book_id: 'circe', votes: 2 },
            { book_id: 'piranesi', votes: 2 },
          ],
          eliminated_book_id: 'piranesi',
          transfers: [
            { to_book_id: 'circe', count: 1 },
            { to_book_id: null, count: 1 },
          ],
          winner_book_id: null,
          win_reason: null,
        },
        {
          round: 2,
          tallies: [
            { book_id: 'overstory', votes: 4 },
            { book_id: 'circe', votes: 3 },
          ],
          eliminated_book_id: 'circe',
          transfers: [{ to_book_id: 'overstory', count: 3 }],
          winner_book_id: null,
          win_reason: null,
        },
        {
          round: 3,
          tallies: [{ book_id: 'overstory', votes: 7 }],
          eliminated_book_id: null,
          transfers: [],
          winner_book_id: 'overstory',
          win_reason: 'majority',
        },
      ],
    }
    const html = formatRcvSectionHtml(trace, 'August 2026', titleOf)
    // Split + exhaustion, standalone before the next elimination.
    expect(html).toContain(
      "<em>Piranesi</em>'s 2 votes moved to those voters' next choice that was still in the running — 1 to <em>Circe</em>, and 1 that had no remaining choice and dropped out. Still no majority, so <em>Circe</em> was eliminated."
    )
    // "All N votes" subject, merged into the win.
    expect(html).toContain(
      "All 3 votes for <em>Circe</em> moved to those voters' next choice that was still in the running, <em>The Overstory</em>, which reached a majority and won."
    )
  })

  it('describes an all-exhausted transfer and a last-standing win', () => {
    const trace: RcvTrace = {
      total_votes: 4,
      majority_threshold: 3,
      rounds: [
        {
          round: 1,
          tallies: [
            { book_id: 'overstory', votes: 2 },
            { book_id: 'circe', votes: 1 },
            { book_id: 'piranesi', votes: 1 },
          ],
          eliminated_book_id: 'piranesi',
          transfers: [{ to_book_id: null, count: 1 }],
          winner_book_id: null,
          win_reason: null,
        },
        {
          round: 2,
          tallies: [
            { book_id: 'overstory', votes: 2 },
            { book_id: 'circe', votes: 1 },
          ],
          eliminated_book_id: 'circe',
          transfers: [{ to_book_id: null, count: 1 }],
          winner_book_id: null,
          win_reason: null,
        },
        {
          round: 3,
          tallies: [{ book_id: 'overstory', votes: 2 }],
          eliminated_book_id: null,
          transfers: [],
          winner_book_id: 'overstory',
          win_reason: 'last_standing',
        },
      ],
    }
    const html = formatRcvSectionHtml(trace, 'August 2026', titleOf)
    expect(html).toContain(
      'The lone vote for <em>Circe</em> had no remaining choice and dropped out, leaving <em>The Overstory</em> as the only book still in the running, so it won.'
    )
  })

  it('handles an immediate first-round majority', () => {
    const trace: RcvTrace = {
      total_votes: 5,
      majority_threshold: 3,
      rounds: [
        {
          round: 1,
          tallies: [
            { book_id: 'overstory', votes: 3 },
            { book_id: 'circe', votes: 2 },
          ],
          eliminated_book_id: null,
          transfers: [],
          winner_book_id: 'overstory',
          win_reason: 'majority',
        },
      ],
    }
    const html = formatRcvSectionHtml(trace, 'August 2026', titleOf)
    expect(html).toContain('<em>The Overstory</em> had a majority of first-choice votes and won.')
  })
})

describe('formatRcvSectionHtml ties', () => {
  const round = (over: Partial<RcvTrace['rounds'][number]>): RcvTrace => ({
    total_votes: 4,
    majority_threshold: 3,
    rounds: [
      {
        round: 1,
        tallies: [
          { book_id: 'overstory', votes: 2 },
          { book_id: 'circe', votes: 1 },
          { book_id: 'piranesi', votes: 1 },
        ],
        eliminated_book_id: 'piranesi',
        transfers: [{ to_book_id: 'circe', count: 1 }],
        winner_book_id: null,
        win_reason: null,
        ...over,
      },
    ],
  })
  const pair = ['circe', 'piranesi']
  const text = (trace: RcvTrace) => formatRcvSectionHtml(trace, 'January 2027', titleOf).replace(/<\/?em>/g, '')

  it.each([
    ['ranked', 'More people had ranked Circe in their top 3, so Piranesi was eliminated.'],
    ['ranked_first', 'The same number of people had ranked Circe and Piranesi in their top 3, but more people had ranked Circe 1st, so Piranesi was eliminated.'],
    ['interest', "The rankings couldn't separate Circe and Piranesi, but more members had marked themselves interested in Circe, so Piranesi was eliminated."],
    ['random', 'Nothing else separated Circe and Piranesi, so the app picked at random and Piranesi was eliminated.'],
  ] as const)('explains a tie settled by %s', (decided_by, sentence) => {
    expect(text(round({ tie_break: { tied_book_ids: pair, compared_book_ids: pair, decided_by } }))).toContain(
      `No book reached the 3 votes needed for a majority. Circe and Piranesi were tied for the fewest votes. ${sentence}`,
    )
  })

  it('names the book that did worst when more than two are compared', () => {
    const all = ['overstory', 'circe', 'piranesi']
    expect(text(round({ tie_break: { tied_book_ids: all, compared_book_ids: all, decided_by: 'ranked' } }))).toContain(
      'The Overstory, Circe, and Piranesi were tied. The fewest people had ranked Piranesi in their top 3, so Piranesi was eliminated.',
    )
  })

  // This used to read "All 0 votes for Piranesi had no remaining choice and dropped out".
  it('drops books with no votes in one line, and says nothing about moving their votes', () => {
    const trace = round({ eliminated_book_id: null, transfers: [], no_vote_book_ids: pair })
    trace.rounds.push({ ...round({}).rounds[0], round: 2, tallies: [{ book_id: 'overstory', votes: 2 }], eliminated_book_id: null, transfers: [], winner_book_id: 'overstory', win_reason: 'last_standing' })
    const out = text(trace)
    expect(out).toContain('Circe and Piranesi had no first-choice votes, so they were eliminated.')
    expect(out).toContain('The Overstory was the only book still in the running, so it won.')
    expect(out).not.toMatch(/0 votes for/)
  })
})
