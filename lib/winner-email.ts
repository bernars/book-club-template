import type { RcvTrace } from './rcv'
import { formatRcvSectionHtml } from './rcv-format'
import { formatDate } from './utils'

/** A good general explainer of ranked-choice voting, linked under the rundown. */
const RCV_EXPLAINER_URL = 'https://fairvote.org/our-reforms/ranked-choice-voting/'

/** FairVote's live tracker of where RCV is used or adopted, for the civic nudge. */
const RCV_TRACKER_URL = 'https://fairvote.org/where-is-ranked-choice-voting-used/'

export interface WinnerEmailParams {
  winnerTitle: string
  winnerAuthor: string
  /** Target meeting date (ISO) or null when unset. */
  meetingDate: string | null
  /** Round status — 'fallback' explains the interest-based pick instead of a rundown. */
  status: string
  /** The RCV trace, or null on a fallback round / a round closed before it existed. */
  trace: RcvTrace | null
  /** Heading month for the "How the {monthYear} vote went" section. */
  monthYear: string
  /** Resolves a trace book_id to its title. */
  titleOf: (bookId: string) => string
  libraryLink: string | null
  libraryName: string | null
  appUrl: string
}

/**
 * Builds the winner-announcement email body. Pure so the three branches can be
 * tested without the database: a real ranked count (trace present), a fallback
 * round (no ranked count ran), and a legacy round closed before traces existed.
 *
 * The email no longer explains ranked choice in the abstract — the real rundown
 * carries it, with a link under the heading for anyone who wants the general idea.
 */
export function buildWinnerEmailHtml(params: WinnerEmailParams): string {
  const {
    winnerTitle,
    winnerAuthor,
    meetingDate,
    status,
    trace,
    monthYear,
    titleOf,
    libraryLink,
    libraryName,
    appUrl,
  } = params

  const isFallback = status === 'fallback'

  // Announcement — the winner and the meeting date in one paragraph. The title is
  // bold and italic (it's the headline result); italics is the book-title convention.
  const meetingSentence = meetingDate
    ? ` This is our book for the <strong>${formatDate(meetingDate)}</strong> meeting.`
    : ''
  const announcement = `<p>The votes are in — we're reading <strong><em>${winnerTitle}</em></strong> by ${winnerAuthor}!${meetingSentence}</p>`

  // What happened. With a trace, the real rounds carry it, introduced by a quiet
  // link to a general explainer. On a fallback round no ranked count ran, so we
  // say plainly how the book was chosen rather than narrate a count (issue #123).
  const rcvIntro = `<p style="font-size:13px;color:#666;margin:0 0 8px">New to ranked choice voting? <a href="${RCV_EXPLAINER_URL}">Here's how it works →</a></p>`
  let howItWent = ''
  if (trace) {
    howItWent = formatRcvSectionHtml(trace, monthYear, titleOf, rcvIntro)
  } else if (isFallback) {
    howItWent = `<p>This vote didn't get enough ballots for a ranked count, so we went with the book that had the most interest in the suggestion pool.</p>`
  }

  return `
      <p>Hi book club friends! 🎉</p>
      ${announcement}

      ${howItWent}

      <p><strong>What about the other books?</strong> They go back into the suggestion pool — no ranking, no queue. Any of them could come up in a future vote.</p>

      <p>The more people who really want to read the book we select, the richer the conversation can be.</p>

      <p>Your club picks its books with ranked-choice voting (RCV). <a href="${RCV_TRACKER_URL}">Check whether RCV is planned or in place for future elections where you live →</a></p>

      <p>📚 <strong>Place your library hold now</strong> before the queue fills up:<br/>
      ${libraryLink && libraryName ? `<a href="${libraryLink}">Find it at the ${libraryName} →</a>` : ''}</p>
      <p><a href="${appUrl}">See it on the app →</a></p>
      <p style="color:#999;font-size:12px;">You're receiving this because you're a member of the book club.</p>
    `
}
