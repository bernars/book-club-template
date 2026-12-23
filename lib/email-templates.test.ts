import { describe, it, expect } from 'vitest'
import {
  buildBookRatingPromptEmail,
  buildDatabaseAlertEmail,
  buildHostRsvpEmail,
  buildJoinRequestEmail,
  buildMeetingDateChangedEmail,
  buildMeetingCancelledEmail,
  buildQuorumWarningEmail,
  buildSignInEmail,
  buildSuggestionOpensEmail,
  buildTwoDaysReminderEmail,
  buildTwoWeeksReminderEmail,
  buildVoteOpensEmail,
} from './email-templates'

const APP_URL = 'https://example.test'

/** The club footer must survive on every email that goes to the whole club —
 *  it's the "why am I getting this" line. */
const CLUB_FOOTER_TEXT = "You're receiving this because you're a member of the book club."

describe('buildBookRatingPromptEmail', () => {
  const base = {
    book: { title: 'The Overstory', author: 'Richard Powers' },
    meetingId: 'm-1',
    appUrl: APP_URL,
  }

  it('asks about the book by name in the subject', () => {
    const { subject } = buildBookRatingPromptEmail(base)
    expect(subject).toContain('The Overstory')
    expect(subject).toContain('⭐')
  })

  it('names the book and author and links to the meeting page to rate', () => {
    const { html } = buildBookRatingPromptEmail(base)
    expect(html).toContain('The Overstory')
    expect(html).toContain('Richard Powers')
    expect(html).toContain(`${APP_URL}/meetings/m-1`)
  })

  it('keeps the club footer', () => {
    const { html } = buildBookRatingPromptEmail(base)
    expect(html).toContain(CLUB_FOOTER_TEXT)
  })
})

describe('buildMeetingDateChangedEmail', () => {
  const base = {
    meetingId: 'abc',
    previousDate: '2026-06-07',
    newDate: '2026-06-14',
    appUrl: APP_URL,
  }

  it('uses the short date in the subject and the long date in the body', () => {
    const { subject, html } = buildMeetingDateChangedEmail({ ...base, startTime: null })

    // Subject is formatShortDate ("Jun 14, 2026"), body is formatDate
    // ("Sunday, June 14, 2026"). These differ, and swapping them is an easy
    // mistake to make when moving this text between files.
    expect(subject).toBe('📅 Book club has moved to Jun 14, 2026')
    expect(html).toContain('Sunday, June 14, 2026')
    expect(html).toContain('Sunday, June 7, 2026')
    expect(html).toContain(`${APP_URL}/meetings/abc`)
    expect(html).toContain(CLUB_FOOTER_TEXT)
  })

  it('appends the time only when one is set', () => {
    const withTime = buildMeetingDateChangedEmail({ ...base, startTime: '19:00:00' })
    expect(withTime.html).toContain('Sunday, June 14, 2026 at 7:00 PM')

    const withoutTime = buildMeetingDateChangedEmail({ ...base, startTime: null })
    expect(withoutTime.html).not.toContain(' at ')
  })
})

describe('buildMeetingCancelledEmail', () => {
  const base = { date: '2026-06-14', startTime: null, appUrl: APP_URL }

  it('names the date and, when set, the time', () => {
    const withTime = buildMeetingCancelledEmail({ ...base, startTime: '19:00:00', bookTitle: null })
    expect(withTime.subject).toContain('cancelled')
    expect(withTime.subject).toContain('Jun 14, 2026')
    expect(withTime.html).toContain('at 7:00 PM')
  })

  it('mentions the book only when there was one', () => {
    const withBook = buildMeetingCancelledEmail({ ...base, bookTitle: 'Piranesi' })
    expect(withBook.html).toContain('Piranesi')

    const withoutBook = buildMeetingCancelledEmail({ ...base, bookTitle: null })
    expect(withoutBook.html).not.toContain('were going to discuss')
  })

  it('carries the club footer', () => {
    const { html } = buildMeetingCancelledEmail({ ...base, bookTitle: null })
    expect(html).toContain(CLUB_FOOTER_TEXT)
  })
})

describe('buildSuggestionOpensEmail', () => {
  it('includes every optional clause when the dates are present', () => {
    const { subject, html } = buildSuggestionOpensEmail({
      meetingDate: '2026-06-14',
      voteOpensAt: '2026-05-17',
      suggestionClosesAt: '2026-05-16',
      appUrl: APP_URL,
    })

    expect(subject).toBe('📚 Help us pick our next book!')
    expect(html).toContain('for the <strong>Sunday, June 14, 2026</strong> meeting')
    expect(html).toContain('starting <strong>Sunday, May 17, 2026</strong>')
    expect(html).toContain('Suggestions close Saturday, May 16, 2026.')
    expect(html).toContain(CLUB_FOOTER_TEXT)
  })

  it('omits the optional clauses when the dates are missing', () => {
    // The preview panel used to hardcode these clauses as always-present, which
    // is the drift #165 exists to prevent. The real template guards them.
    const { html } = buildSuggestionOpensEmail({
      meetingDate: null,
      voteOpensAt: null,
      suggestionClosesAt: null,
      appUrl: APP_URL,
    })

    expect(html).toContain('Time to weigh in on our next read!')
    expect(html).not.toContain('meeting</strong>')
    expect(html).not.toContain('Suggestions close')
    expect(html).toContain(CLUB_FOOTER_TEXT)
  })
})

describe('buildVoteOpensEmail', () => {
  const nominations = [
    { title: 'Trust', author: 'Hernan Diaz' },
    { title: 'Piranesi', author: 'Susanna Clarke' },
  ]

  it('lists every nomination and counts them', () => {
    const { subject, html } = buildVoteOpensEmail({
      nominations,
      meetingDate: '2026-06-14',
      closeDate: '2026-05-24',
      appUrl: APP_URL,
    })

    expect(subject).toBe('📚 Time to vote on our next book!')
    expect(html).toContain("We've shortlisted 2 books")
    expect(html).toContain('<li><strong>Trust</strong> by Hernan Diaz</li>')
    expect(html).toContain('<li><strong>Piranesi</strong> by Susanna Clarke</li>')
    expect(html).toContain('Voting closes Sunday, May 24, 2026.')
  })

  it('omits the meeting line when there is no target meeting', () => {
    const { html } = buildVoteOpensEmail({
      nominations,
      meetingDate: null,
      closeDate: '2026-05-24',
      appUrl: APP_URL,
    })

    expect(html).not.toContain('This will be our book for')
  })
})

describe('buildQuorumWarningEmail', () => {
  it('names the current vote count and the deadline', () => {
    const { subject, html } = buildQuorumWarningEmail({
      voteCount: 2,
      votesNeeded: 3,
      closeDate: '2026-05-24',
      appUrl: APP_URL,
    })

    expect(subject).toBe('⏰ We need your vote for book club!')
    expect(html).toContain('We need at least 3 votes')
    expect(html).toContain("If we don't reach 3 by")
    expect(html).toContain('<strong>2 so far</strong>')
    expect(html).toContain('<strong>Sunday, May 24, 2026</strong>')
    expect(html).toContain(`${APP_URL}/vote`)
  })
})

describe('reminder emails', () => {
  const meeting = {
    date: '2026-06-14',
    book: { title: 'Trust', author: 'Hernan Diaz' },
    host: { name: 'Priya' },
  }

  it('two-week reminder names the date, book, host, and schedule poll', () => {
    const { subject, html } = buildTwoWeeksReminderEmail({ meeting, appUrl: APP_URL })

    expect(subject).toBe('📚 Book club is coming up — Sunday, June 14, 2026')
    expect(html).toContain("We're reading <strong>Trust</strong> by Hernan Diaz.")
    expect(html).toContain('Hosted by <strong>Priya</strong>.')
    expect(html).toContain(`${APP_URL}/schedule`)
    expect(html).toContain(CLUB_FOOTER_TEXT)
  })

  it('falls back to calls to action when the book or host is unset', () => {
    const { html } = buildTwoWeeksReminderEmail({
      meeting: { date: '2026-06-14' },
      appUrl: APP_URL,
    })

    expect(html).toContain("The book hasn't been chosen yet")
    expect(html).toContain('No host yet')
  })

  it('two-day reminder names the weekday the meeting actually falls on', () => {
    // Was hardcoded to "Saturday" (#166), which happened to be right for this
    // club and wrong for any meeting the date poll moves to another day.
    const sunday = buildTwoDaysReminderEmail({ meeting, yesCount: 2, appUrl: APP_URL })
    expect(sunday.html).toContain('see you Sunday!')

    const thursday = buildTwoDaysReminderEmail({
      meeting: { ...meeting, date: '2026-06-11' },
      yesCount: 2,
      appUrl: APP_URL,
    })
    expect(thursday.html).toContain('see you Thursday!')
    expect(thursday.html).not.toContain('Saturday')
  })

  it('two-day reminder pluralises the RSVP count', () => {
    const one = buildTwoDaysReminderEmail({ meeting, yesCount: 1, appUrl: APP_URL })
    expect(one.html).toContain("1 person has said they're coming so far.")

    const many = buildTwoDaysReminderEmail({ meeting, yesCount: 6, appUrl: APP_URL })
    expect(many.html).toContain("6 people have said they're coming so far.")

    const none = buildTwoDaysReminderEmail({ meeting, yesCount: 0, appUrl: APP_URL })
    expect(none.html).toContain('No RSVPs yet')
  })

  it('two-day reminder includes host notes only when set', () => {
    const withNotes = buildTwoDaysReminderEmail({
      meeting: { ...meeting, host_notes: 'Soup and bread.' },
      yesCount: 2,
      appUrl: APP_URL,
    })
    expect(withNotes.html).toContain('<strong>From the host:</strong> Soup and bread.')

    const withoutNotes = buildTwoDaysReminderEmail({ meeting, yesCount: 2, appUrl: APP_URL })
    expect(withoutNotes.html).not.toContain('From the host')
  })
})

describe('buildHostRsvpEmail', () => {
  const base = {
    hostName: 'Priya',
    memberName: 'Dev',
    dateStr: 'Jun 14, 2026',
    appUrl: APP_URL,
  }

  it('distinguishes a new RSVP from a changed one', () => {
    const fresh = buildHostRsvpEmail({ ...base, status: 'yes', isChange: false })
    expect(fresh.subject).toBe('📚 Dev will attend book club on Jun 14, 2026')
    expect(fresh.html).toContain('just RSVPd')

    const changed = buildHostRsvpEmail({ ...base, status: 'yes', isChange: true })
    expect(changed.subject).toBe('📚 Dev changed their RSVP — now Yes for Jun 14, 2026')
    expect(changed.html).toContain('changed their RSVP')
  })

  it('reflects a no in both subject and body', () => {
    const no = buildHostRsvpEmail({ ...base, status: 'no', isChange: false })
    expect(no.subject).toBe("📚 Dev can't make book club on Jun 14, 2026")
    expect(no.html).toContain('✗ Not attending')
  })

  it('carries no club footer, since it goes to the host alone', () => {
    const { html } = buildHostRsvpEmail({ ...base, status: 'yes', isChange: false })
    expect(html).not.toContain(CLUB_FOOTER_TEXT)
  })
})

describe('buildJoinRequestEmail', () => {
  const sam = { name: 'Sam Rivera', email: 'sam@example.com' }
  const membersLink = `${APP_URL}/admin?tab=members`

  it('names the one person waiting, with their email and a link to Members', () => {
    const { subject, html } = buildJoinRequestEmail({ adminName: 'Priya', waiting: [sam], appUrl: APP_URL })
    expect(subject).toBe('📚 Sam Rivera asked to join the book club')
    expect(html).toContain('Hi Priya,')
    expect(html).toContain('<strong>Sam Rivera</strong> (sam@example.com) asked to join the book club')
    expect(html).toContain("They can't sign in until an admin approves them.")
    expect(html).toContain(`href="${membersLink}"`)
    expect(html).toContain("You're getting this because you're an admin of the book club.")
    expect(html).not.toContain(CLUB_FOOTER_TEXT)
  })

  it('counts and lists everyone when two or more are waiting', () => {
    const waiting = [sam, { name: 'Alex Chen', email: 'alex@example.com' }, { name: 'Jo Park', email: 'jo@example.com' }]
    const { subject, html } = buildJoinRequestEmail({ adminName: 'Priya', waiting, appUrl: APP_URL })
    expect(subject).toBe('📚 3 people are waiting to join the book club')
    expect(html).toContain('3 people have asked to join the book club and are waiting for an admin to approve them:')
    expect(html).toContain('<li>Sam Rivera (sam@example.com)</li><li>Alex Chen (alex@example.com)</li><li>Jo Park (jo@example.com)</li>')
    expect(html).not.toContain('more</li>')
    expect(html).toContain(`href="${membersLink}"`)
  })

  it('lists ten people, then sums up the rest', () => {
    const waiting = Array.from({ length: 14 }, (_, i) => ({ name: `Person ${i + 1}`, email: `p${i + 1}@example.com` }))
    const { subject, html } = buildJoinRequestEmail({ adminName: 'Priya', waiting, appUrl: APP_URL })
    expect(subject).toBe('📚 14 people are waiting to join the book club')
    expect(html.match(/<li>Person \d+/g)).toHaveLength(10)
    expect(html).toContain('Person 10 (p10@example.com)')
    expect(html).not.toContain('Person 11')
    expect(html).toContain('<li>and 4 more</li>')
  })

  // Names and emails come from a public form: nobody holding the join link
  // should be able to put markup or links into an admin's inbox.
  it('escapes what the requester typed, and shortens and flattens long names', () => {
    const { subject, html } = buildJoinRequestEmail({
      adminName: 'Priya',
      waiting: [{ name: '<a href="https://evil.test">Click</a>\nme', email: 'x"<b>@example.com' }],
      appUrl: APP_URL,
    })
    expect(html).not.toContain('<a href="https://evil.test">')
    expect(html).toContain('&lt;a href=&quot;https://evil.test&quot;&gt;Click&lt;/a&gt; me')
    expect(html).toContain('x&quot;&lt;b&gt;@example.com')
    expect(subject).not.toContain('\n')

    const long = buildJoinRequestEmail({ adminName: 'Priya', waiting: [{ name: 'A'.repeat(200), email: 'a@example.com' }], appUrl: APP_URL })
    expect(long.subject).toBe(`📚 ${'A'.repeat(59)}… asked to join the book club`)
  })
})

describe('buildDatabaseAlertEmail', () => {
  it('names the site from the app address, with no club name or footer for members', () => {
    const { subject, html } = buildDatabaseAlertEmail({ appUrl: 'https://example.com' })
    expect(subject).toBe("⚠️ Your book club app can't reach its database")
    expect(html).toContain("This morning's check couldn't reach the database for example.com.")
    expect(html).toMatch(/resume it from <a href="https:\/\/supabase\.com\/dashboard\/project\/\w+">your Supabase dashboard<\/a>/)
    expect(html).toContain('href="https://status.supabase.com"')
    expect(html).toContain("You'll get this email each morning until the app can reach its database again.")
    expect(html).toContain("You're getting this because this address is set as the app's admin email.")
    expect(html).not.toContain(CLUB_FOOTER_TEXT)
  })

  it('shows the address as configured when it is not a full URL', () => {
    expect(buildDatabaseAlertEmail({ appUrl: 'bookclub.example' }).html).toContain('the database for bookclub.example.')
  })
})

describe('buildSignInEmail', () => {
  it('greets the member, links to the club, and escapes both names', () => {
    const { subject, html } = buildSignInEmail({
      memberName: 'Sam <b>',
      clubName: 'Books & Bites',
      link: 'https://club.example/auth/confirm?token_hash=abc',
    })
    expect(subject).toBe('Your sign-in link for Books & Bites')
    expect(html).toContain('Hi Sam &lt;b&gt;,')
    expect(html).toContain('<a href="https://club.example/auth/confirm?token_hash=abc">Sign in to Books &amp; Bites →</a>')
    expect(html).toContain('works once and expires in an hour')
  })
})
