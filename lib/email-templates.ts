/**
 * Every email the club sends, as one pure builder each.
 *
 * Before #165 this text lived as inline template literals inside the functions
 * that sent it — four in `data-server.ts`, two in `api/reminders`, two in
 * `api/notify-host-rsvp` — and the admin preview panel rendered hand-copied
 * duplicates of three of them. The copies had already drifted: the real
 * templates guard optional values with conditionals and the preview copies
 * didn't. Nothing compared the two.
 *
 * The rule this file exists to enforce: senders and the preview panel both call
 * these builders, so a preview cannot show text that differs from what sends.
 * Nothing here reads the database or touches Resend. Callers fetch the data and
 * pass it in, which is also what makes these testable.
 *
 * The winner announcement keeps its own module (`winner-email.ts`) because its
 * round-by-round narration is substantial enough to warrant one; `buildWinnerEmail`
 * below wraps it so every email has the same `{ subject, html }` shape.
 */

import { DASHBOARD_WORDS, supabaseDashboardUrl } from '@/lib/supabase-dashboard'
import { formatDate, formatMeetingTime, formatMonthYear, formatShortDate, formatWeekday, libraryName, libraryUrl } from './utils'
import { buildWinnerEmailHtml } from './winner-email'
import type { Book, VoteRound, ClubSettings } from './types'

export type BuiltEmail = { subject: string; html: string }

/** Repeated verbatim at the foot of every email sent to the whole club. */
const CLUB_FOOTER = `<p style="color:#999;font-size:12px;">You're receiving this because you're a member of the book club.</p>`

/** The reminder emails indent their footer across three lines. Kept distinct so
 *  this refactor doesn't alter their output. */
const REMINDER_FOOTER = `<p style="color:#999;font-size:12px;">
            You're receiving this because you're a member of the book club.
          </p>`

// ── Meetings ──────────────────────────────────────────────────────────────────

export function buildMeetingDateChangedEmail({
  meetingId,
  previousDate,
  newDate,
  startTime,
  appUrl,
}: {
  meetingId: string
  previousDate: string
  newDate: string
  startTime: string | null
  appUrl: string
}): BuiltEmail {
  const timePart = startTime ? ` at ${formatMeetingTime(startTime)}` : ''

  return {
    subject: `📅 Book club has moved to ${formatShortDate(newDate)}`,
    html: `
    <p>Hi book club friends! 👋</p>
    <p>Our next meeting has moved.</p>
    <p>
      <strong>Was:</strong> ${formatDate(previousDate)}<br/>
      <strong>Now:</strong> ${formatDate(newDate)}${timePart}
    </p>
    <p><a href="${appUrl}/meetings/${meetingId}">Can you make it? Let us know →</a></p>
    ${CLUB_FOOTER}
  `,
  }
}

export function buildMeetingCancelledEmail({
  date,
  startTime,
  bookTitle,
  appUrl,
}: {
  date: string
  startTime: string | null
  bookTitle: string | null
  appUrl: string
}): BuiltEmail {
  const timePart = startTime ? ` at ${formatMeetingTime(startTime)}` : ''
  const bookLine = bookTitle
    ? `<p>We were going to discuss <strong>${bookTitle}</strong>. Hang onto it — we may pick it up another time.</p>`
    : ''

  return {
    subject: `❌ Book club on ${formatShortDate(date)} is cancelled`,
    html: `
    <p>Hi book club friends! 👋</p>
    <p>Our meeting on <strong>${formatDate(date)}${timePart}</strong> has been cancelled.</p>
    ${bookLine}
    <p><a href="${appUrl}/meetings">See what&apos;s coming up →</a></p>
    ${CLUB_FOOTER}
  `,
  }
}

// ── Vote round ────────────────────────────────────────────────────────────────

export function buildSuggestionOpensEmail({
  meetingDate,
  voteOpensAt,
  suggestionClosesAt,
  appUrl,
}: {
  meetingDate?: string | null
  voteOpensAt?: string | null
  suggestionClosesAt?: string | null
  appUrl: string
}): BuiltEmail {
  return {
    subject: '📚 Help us pick our next book!',
    html: `
      <p>Hi book club friends! 👋</p>
      <p>Time to weigh in on our next read${meetingDate ? ` for the <strong>${formatDate(meetingDate)}</strong> meeting` : ''}!</p>
      <p>Browse the suggestions pool and <strong>mark your interest</strong> in any books you'd actually read. Don't see something you love? Add it!</p>
      <p>The top 7 by interest go to a ranked vote${voteOpensAt ? ` starting <strong>${formatDate(voteOpensAt)}</strong>` : ''}. Instead of picking just one, you'll rank them in order of preference — so if your top pick doesn't win, your vote moves to your next choice rather than disappearing.</p>
      <p><a href="${appUrl}/books">Browse and mark your interests →</a></p>
      ${suggestionClosesAt ? `<p style="color:#666;font-size:13px;">Suggestions close ${formatDate(suggestionClosesAt)}.</p>` : ''}
      ${CLUB_FOOTER}
    `,
  }
}

export function buildVoteOpensEmail({
  nominations,
  meetingDate,
  closeDate,
  appUrl,
}: {
  nominations: { title: string; author: string }[]
  meetingDate?: string | null
  closeDate: string
  appUrl: string
}): BuiltEmail {
  const bookList = nominations
    .map(b => `<li><strong>${b.title}</strong> by ${b.author}</li>`)
    .join('')

  return {
    subject: '📚 Time to vote on our next book!',
    html: `
      <p>Hi book club friends! 👋</p>
      <p>It's time to pick our next read! We've shortlisted ${nominations.length} books based on everyone's interest. Rank your top 3 — the most broadly loved book wins.</p>
      ${meetingDate ? `<p>This will be our book for the <strong>${formatDate(meetingDate)}</strong> meeting.</p>` : ''}
      <ul>${bookList}</ul>
      <p><strong>Voting closes ${formatDate(closeDate)}.</strong></p>
      <p><a href="${appUrl}/vote">Cast your vote →</a></p>
      ${CLUB_FOOTER}
    `,
  }
}

export function buildQuorumWarningEmail({
  voteCount,
  votesNeeded,
  closeDate,
  appUrl,
}: {
  voteCount: number
  votesNeeded: number
  closeDate: string
  appUrl: string
}): BuiltEmail {
  return {
    subject: '⏰ We need your vote for book club!',
    html: `
      <p>Hi! 👋</p>
      <p>We need at least ${votesNeeded} ${votesNeeded === 1 ? 'vote' : 'votes'} to select our next book, and we're at <strong>${voteCount} so far</strong>.</p>
      <p>If we don't reach ${votesNeeded} by <strong>${formatDate(closeDate)}</strong>, we'll pick the book with the most interest from the suggestions pool.</p>
      <p><a href="${appUrl}/vote">Vote now — it takes 30 seconds →</a></p>
      ${CLUB_FOOTER}
    `,
  }
}

export function buildWinnerEmail({
  winner,
  meetingDate,
  status,
  trace,
  closeDate,
  titleOf,
  appUrl,
  settings,
}: {
  winner: Pick<Book, 'title' | 'author'>
  meetingDate?: string | null
  status: VoteRound['status']
  trace: VoteRound['rcv_trace']
  closeDate: string
  titleOf: (id: string) => string
  appUrl: string
  settings: ClubSettings
}): BuiltEmail {
  return {
    subject: `🎉 We're reading ${winner.title}!`,
    html: buildWinnerEmailHtml({
      winnerTitle: winner.title,
      winnerAuthor: winner.author,
      meetingDate: meetingDate ?? null,
      status,
      trace,
      monthYear: formatMonthYear(closeDate),
      titleOf,
      libraryLink: libraryUrl(settings, winner.title, winner.author),
      libraryName: libraryName(settings),
      appUrl,
    }),
  }
}

// ── Reminders ─────────────────────────────────────────────────────────────────

/** Shared by both reminders: the book and host lines fall back to a call to
 *  action when either is still unset. */
function meetingLines(
  meeting: { book?: { title: string; author: string } | null; host?: { name: string } | null },
  appUrl: string
): { bookLine: string; hostLine: string } {
  return {
    bookLine: meeting.book
      ? `We're reading <strong>${meeting.book.title}</strong> by ${meeting.book.author}.`
      : `The book hasn't been chosen yet — <a href="${appUrl}/books">cast your vote</a>!`,
    hostLine: meeting.host
      ? `Hosted by <strong>${meeting.host.name}</strong>.`
      : `No host yet — <a href="${appUrl}">volunteer to host</a>!`,
  }
}

export function buildTwoWeeksReminderEmail({
  meeting,
  appUrl,
}: {
  meeting: {
    date: string
    book?: { title: string; author: string } | null
    host?: { name: string } | null
  }
  appUrl: string
}): BuiltEmail {
  const { bookLine, hostLine } = meetingLines(meeting, appUrl)

  return {
    subject: `📚 Book club is coming up — ${formatDate(meeting.date)}`,
    html: `
          <p>Hi book club friends! 👋</p>
          <p>Just a heads-up that we're meeting in two weeks:</p>
          <p>
            📅 <strong>${formatDate(meeting.date)}</strong><br/>
            ${bookLine}<br/>
            ${hostLine}
          </p>
          <p>
            If you haven't filled out your availability yet, now's a great time:<br/>
            <a href="${appUrl}/schedule">Fill out the schedule poll →</a>
          </p>
          ${REMINDER_FOOTER}
        `,
  }
}

export function buildTwoDaysReminderEmail({
  meeting,
  yesCount,
  appUrl,
}: {
  meeting: {
    date: string
    host_notes?: string | null
    book?: { title: string; author: string } | null
    host?: { name: string } | null
  }
  yesCount: number
  appUrl: string
}): BuiltEmail {
  const { bookLine, hostLine } = meetingLines(meeting, appUrl)

  const rsvpLine = yesCount > 0
    ? `${yesCount} ${yesCount === 1 ? 'person has' : 'people have'} said they're coming so far.`
    : `No RSVPs yet — let the host know if you're coming!`

  const hostNotesLine = meeting.host_notes
    ? `<p>🍽️ <strong>From the host:</strong> ${meeting.host_notes}</p>`
    : ''

  return {
    subject: `📚 Book club is in 2 days!`,
    html: `
          <p>Hi book club friends! 👋</p>
          <p>Book club is in <strong>two days</strong> — see you ${formatWeekday(meeting.date)}!</p>
          <p>
            📅 <strong>${formatDate(meeting.date)}</strong><br/>
            ${bookLine}<br/>
            ${hostLine}
          </p>
          ${hostNotesLine}
          <p>🙋 ${rsvpLine}</p>
          <p><a href="${appUrl}">RSVP or view details →</a></p>
          ${REMINDER_FOOTER}
        `,
  }
}

// ── Host notification ─────────────────────────────────────────────────────────

/** Goes to the host alone, not the club, so it carries no club footer. */
export function buildHostRsvpEmail({
  hostName,
  memberName,
  dateStr,
  status,
  isChange,
  appUrl,
}: {
  hostName: string
  memberName: string
  dateStr: string
  status: 'yes' | 'no'
  isChange: boolean
  appUrl: string
}): BuiltEmail {
  const attendingLabel = status === 'yes' ? '✓ Attending' : '✗ Not attending'

  const subject = isChange
    ? `📚 ${memberName} changed their RSVP — now ${status === 'yes' ? 'Yes' : 'No'} for ${dateStr}`
    : status === 'yes'
      ? `📚 ${memberName} will attend book club on ${dateStr}`
      : `📚 ${memberName} can't make book club on ${dateStr}`

  const html = isChange
    ? `
      <p>Hi ${hostName},</p>
      <p><strong>${memberName}</strong> changed their RSVP for book club on <strong>${dateStr}</strong>.</p>
      <p>They are now: <strong>${attendingLabel}</strong></p>
      <p><a href="${appUrl}">View RSVP list →</a></p>
    `
    : `
      <p>Hi ${hostName},</p>
      <p><strong>${memberName}</strong> just RSVPd for book club on <strong>${dateStr}</strong>.</p>
      <p>Status: <strong>${attendingLabel}</strong></p>
      <p><a href="${appUrl}">View RSVP list →</a></p>
    `

  return { subject, html }
}

// ── Join requests ─────────────────────────────────────────────────────────────

/** How many waiting people the email lists before summing up the rest. */
export const JOIN_REQUEST_LIST_LIMIT = 10

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Collapses whitespace (including newlines) and shortens to `max` characters. */
function tidy(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/**
 * Tells one admin that people are waiting to join (#226). Goes to admins alone,
 * so it carries an admin footer rather than the club one.
 *
 * Names and emails come from the public join form, which anyone holding the
 * link can fill in, so they are escaped and shortened here. Without that, a
 * request could put links or formatting into an admin's inbox.
 *
 * `waiting` is newest first. One person gets the named version; two or more get
 * the count version, listing up to JOIN_REQUEST_LIST_LIMIT people.
 */
export function buildJoinRequestEmail({
  adminName,
  waiting,
  appUrl,
}: {
  adminName: string
  waiting: { name: string; email: string }[]
  appUrl: string
}): BuiltEmail {
  const people = waiting.map(p => ({ name: tidy(p.name, 60), email: tidy(p.email, 80) }))
  const link = `<p><a href="${appUrl}/admin?tab=members">Review join requests →</a></p>`
  const footer = `<p style="color:#999;font-size:12px;">You're getting this because you're an admin of the book club.</p>`
  const greeting = `<p>Hi ${escapeHtml(adminName)},</p>`

  if (people.length === 1) {
    const [person] = people
    return {
      subject: `📚 ${person.name} asked to join the book club`,
      html: `
      ${greeting}
      <p><strong>${escapeHtml(person.name)}</strong> (${escapeHtml(person.email)}) asked to join the book club using the club's join link. They can't sign in until an admin approves them.</p>
      ${link}
      ${footer}
    `,
    }
  }

  const listed = people.slice(0, JOIN_REQUEST_LIST_LIMIT)
  const more = people.length - listed.length
  const items = listed
    .map(p => `<li>${escapeHtml(p.name)} (${escapeHtml(p.email)})</li>`)
    .join('')
  const moreItem = more > 0 ? `<li>and ${more} more</li>` : ''

  return {
    subject: `📚 ${people.length} people are waiting to join the book club`,
    html: `
      ${greeting}
      <p>${people.length} people have asked to join the book club and are waiting for an admin to approve them:</p>
      <ul>${items}${moreItem}</ul>
      ${link}
      ${footer}
    `,
  }
}

// ── Problem reports ───────────────────────────────────────────────────────────

/**
 * A member's "Report a problem" message, to each admin. The message and the
 * member's name are free text, so they're escaped.
 */
export function buildProblemReportEmail({
  memberName,
  clubName,
  description,
  page,
}: {
  memberName: string
  clubName: string
  description: string
  page: { name: string; url: string } | null
}): BuiltEmail {
  const name = tidy(memberName, 60)
  const firstName = name.split(' ')[0]
  const text = description.trim().slice(0, 5000)
  return {
    subject: `${firstName} reported a problem with the ${tidy(clubName, 60)} app`,
    html: `
      <p>Hi,</p>
      <p><strong>${escapeHtml(name)}</strong> reported a problem:</p>
      <p>"${escapeHtml(text).replace(/\r?\n/g, '<br>')}"</p>
      ${page ? `<p>They were on this page: <a href="${escapeHtml(page.url)}">${escapeHtml(page.name)}</a></p>` : ''}
      <p>Reply to this email to write back to ${escapeHtml(firstName)}.</p>
    `,
  }
}

// ── Database alert ────────────────────────────────────────────────────────────

/**
 * Tells the app's admin email (RESEND_ADMIN_EMAIL) that the daily check couldn't
 * reach the database (#228). Built without anything from the database, since
 * it's sent exactly when the database is unreachable: no club name and no admin
 * names, only the site's address from NEXT_PUBLIC_APP_URL.
 */
export function buildDatabaseAlertEmail({ appUrl }: { appUrl: string }): BuiltEmail {
  let site = appUrl
  try {
    site = new URL(appUrl).host
  } catch {
    // Not a full URL; show it as configured.
  }

  return {
    subject: "⚠️ Your book club app can't reach its database",
    html: `
      <p>Hi,</p>
      <p>This morning's check couldn't reach the database for ${site}. Until it can, members can't sign in, and the app's daily emails, like meeting reminders, can't go out.</p>
      <p>If your Supabase project is paused, resume it from <a href="${supabaseDashboardUrl()}">${DASHBOARD_WORDS}</a>. If it isn't paused, Supabase's status page (<a href="https://status.supabase.com">status.supabase.com</a>) shows whether they're having an outage.</p>
      <p>You'll get this email each morning until the app can reach its database again.</p>
      <p style="color:#999;font-size:12px;">You're getting this because this address is set as the app's admin email.</p>
    `,
  }
}

// ── Ratings ─────────────────────────────────────────────────────────────────

/**
 * Sent the morning after a meeting, prompting the club to rate the book. Phrased
 * about the book, not the meeting, so it reads correctly whether or not the
 * discussion actually happened (#181). Links to the meeting page, where the
 * rating form lives.
 */
export function buildBookRatingPromptEmail({
  book,
  meetingId,
  appUrl,
}: {
  book: { title: string; author: string }
  meetingId: string
  appUrl: string
}): BuiltEmail {
  return {
    subject: `⭐ How was ${book.title}?`,
    html: `
      <p>Hi book club friends! 👋</p>
      <p>How was <strong>${book.title}</strong> by ${book.author}? Add your rating and a one-line reaction, it takes a few seconds.</p>
      <p><a href="${appUrl}/meetings/${meetingId}">Rate ${book.title} →</a></p>
      <p style="color:#666;font-size:13px;">Your stars and reaction show up on the book's page and on your shelf.</p>
      ${CLUB_FOOTER}
    `,
  }
}

// ── Signing in ────────────────────────────────────────────────────────────────

/** The sign-in link the app sends a member who asked for one (#106). */
export function buildSignInEmail({
  memberName,
  clubName,
  link,
}: {
  memberName: string
  clubName: string
  link: string
}): BuiltEmail {
  const club = tidy(clubName, 60)
  return {
    subject: `Your sign-in link for ${club}`,
    html: `
    <p>Hi ${escapeHtml(tidy(memberName, 60))},</p>
    <p><a href="${escapeHtml(link)}">Sign in to ${escapeHtml(club)} →</a></p>
    <p>This link works once and expires in an hour. Don't forward this email, because anyone who has the link can sign in as you.</p>
    <p style="color:#666;font-size:12px;">If you didn't ask to sign in, you can ignore this email.</p>
  `,
  }
}
