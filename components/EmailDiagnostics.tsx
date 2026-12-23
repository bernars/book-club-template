'use client'

import { useState } from 'react'
import { clubName, formatShortDate } from '@/lib/utils'
import { useTestEmail } from '@/lib/useTestEmail'
import TestEmailResult from './TestEmailResult'
import { useClubSettings } from '@/lib/ClubSettingsContext'
import type { ClubSettings } from '@/lib/types'
import {
  buildBookRatingPromptEmail,
  buildDatabaseAlertEmail,
  buildHostRsvpEmail,
  buildJoinRequestEmail,
  buildMeetingCancelledEmail,
  buildMeetingDateChangedEmail,
  buildProblemReportEmail,
  buildQuorumWarningEmail,
  buildSignInEmail,
  buildSuggestionOpensEmail,
  buildTwoDaysReminderEmail,
  buildTwoWeeksReminderEmail,
  buildVoteOpensEmail,
  buildWinnerEmail,
} from '@/lib/email-templates'
import type { BuiltEmail } from '@/lib/email-templates'
import type { RcvTrace } from '@/lib/rcv'

type EmailType =
  | 'sign_in'
  | 'suggestion_opens'
  | 'vote_opens'
  | 'quorum_warning'
  | 'winner'
  | 'meeting_moved'
  | 'meeting_cancelled'
  | 'reminder_two_weeks'
  | 'reminder_two_days'
  | 'host_rsvp'
  | 'join_request'
  | 'problem_report'
  | 'book_rating_prompt'
  | 'database_alert'

const APP_URL = 'https://your-book-club.vercel.app'

// ── Placeholder data ────────────────────────────────────────────────────────────

const PLACEHOLDER_BOOKS = [
  { title: 'The Ministry for the Future', author: 'Kim Stanley Robinson' },
  { title: 'Tomorrow, and Tomorrow, and Tomorrow', author: 'Gabrielle Zevin' },
  { title: 'Demon Copperhead', author: 'Barbara Kingsolver' },
  { title: 'The Covenant of Water', author: 'Abraham Verghese' },
  { title: 'Trust', author: 'Hernan Diaz' },
  { title: 'Small Things Like These', author: 'Claire Keegan' },
  { title: 'Intermezzo', author: 'Sally Rooney' },
]

const WINNER = { title: 'Tomorrow, and Tomorrow, and Tomorrow', author: 'Gabrielle Zevin' }
const MEETING_DATE = '2026-06-14'
const SUGGESTION_CLOSES = '2026-05-16'
const VOTE_OPENS = '2026-05-17'
const VOTE_CLOSES = '2026-05-24'

// Placeholder RCV trace for the winner preview — rendered through the same
// formatter the live email uses (lib/rcv-format.ts) so the two can't drift.
const PREVIEW_TITLES: Record<string, string> = {
  tomorrow: 'Tomorrow, and Tomorrow, and Tomorrow',
  ministry: 'The Ministry for the Future',
  demon: 'Demon Copperhead',
  trust: 'Trust',
}
const previewTitleOf = (id: string) => PREVIEW_TITLES[id] ?? id

const PREVIEW_TRACE: RcvTrace = {
  total_votes: 8,
  majority_threshold: 5,
  rounds: [
    {
      round: 1,
      tallies: [
        { book_id: 'tomorrow', votes: 3 },
        { book_id: 'ministry', votes: 2 },
        { book_id: 'demon', votes: 2 },
        { book_id: 'trust', votes: 1 },
      ],
      eliminated_book_id: 'trust',
      transfers: [{ to_book_id: 'tomorrow', count: 1 }],
      winner_book_id: null,
      win_reason: null,
    },
    {
      round: 2,
      tallies: [
        { book_id: 'tomorrow', votes: 4 },
        { book_id: 'ministry', votes: 2 },
        { book_id: 'demon', votes: 2 },
      ],
      eliminated_book_id: 'demon',
      tie_break: {
        tied_book_ids: ['ministry', 'demon'],
        compared_book_ids: ['ministry', 'demon'],
        decided_by: 'ranked',
      },
      transfers: [{ to_book_id: 'tomorrow', count: 2 }],
      winner_book_id: null,
      win_reason: null,
    },
    {
      round: 3,
      tallies: [
        { book_id: 'tomorrow', votes: 6 },
        { book_id: 'ministry', votes: 2 },
      ],
      eliminated_book_id: null,
      transfers: [],
      winner_book_id: 'tomorrow',
      win_reason: 'majority',
    },
  ],
}

// ── Configs ─────────────────────────────────────────────────────────────────────
//
// Every entry calls the same builder the live sender calls, so a preview cannot
// show text that differs from what members receive. Subjects come from the
// builders too, rather than being restated here. `sentWhen` is the plain-English
// trigger shown under each row. Order follows the send lifecycle.

const PLACEHOLDER_MEETING = {
  date: MEETING_DATE,
  book: { title: WINNER.title, author: WINNER.author },
  host: { name: 'Priya Raghunathan' },
  host_notes: "I'll do a soup and bread situation. Bring nothing but yourself.",
}

type EmailConfig = {
  type: EmailType
  label: string
  sentWhen: string
  // Settings are passed in so the preview reflects the club's real name and
  // library links, matching what actually sends. Emails that use neither ignore it.
  build: (settings: ClubSettings) => BuiltEmail
}

const EMAIL_CONFIGS: EmailConfig[] = [
  {
    type: 'sign_in',
    label: 'Sign-in link',
    sentWhen: 'When a member asks to sign in',
    build: settings =>
      buildSignInEmail({
        memberName: 'Sam',
        clubName: clubName(settings),
        link: `${APP_URL}/auth/confirm`,
      }),
  },
  {
    type: 'suggestion_opens',
    label: 'Suggestion invite',
    sentWhen: 'When a round opens for book suggestions',
    build: () =>
      buildSuggestionOpensEmail({
        meetingDate: MEETING_DATE,
        voteOpensAt: VOTE_OPENS,
        suggestionClosesAt: SUGGESTION_CLOSES,
        appUrl: APP_URL,
      }),
  },
  {
    type: 'vote_opens',
    label: 'Voting open',
    sentWhen: 'When voting opens',
    build: () =>
      buildVoteOpensEmail({
        nominations: PLACEHOLDER_BOOKS,
        meetingDate: MEETING_DATE,
        closeDate: VOTE_CLOSES,
        appUrl: APP_URL,
      }),
  },
  {
    type: 'quorum_warning',
    label: 'Quorum warning',
    sentWhen: 'When too few members have voted and the deadline is near',
    build: () =>
      buildQuorumWarningEmail({ voteCount: 3, votesNeeded: 5, closeDate: VOTE_CLOSES, appUrl: APP_URL }),
  },
  {
    type: 'winner',
    label: 'Winner announcement',
    sentWhen: 'When a vote round is finished',
    build: settings =>
      buildWinnerEmail({
        winner: WINNER,
        meetingDate: MEETING_DATE,
        status: 'complete',
        trace: PREVIEW_TRACE,
        closeDate: VOTE_CLOSES,
        titleOf: previewTitleOf,
        appUrl: APP_URL,
        settings,
      }),
  },
  {
    type: 'meeting_moved',
    label: 'Meeting moved',
    sentWhen: "When a meeting's date changes",
    build: () =>
      buildMeetingDateChangedEmail({
        meetingId: 'preview-meeting',
        previousDate: '2026-06-07',
        newDate: MEETING_DATE,
        startTime: '19:00:00',
        appUrl: APP_URL,
      }),
  },
  {
    type: 'meeting_cancelled',
    label: 'Meeting cancelled',
    sentWhen: 'When a meeting is cancelled',
    build: () =>
      buildMeetingCancelledEmail({
        date: MEETING_DATE,
        startTime: '19:00:00',
        bookTitle: WINNER.title,
        appUrl: APP_URL,
      }),
  },
  {
    type: 'reminder_two_weeks',
    label: 'Two-week reminder',
    sentWhen: 'Two weeks before a meeting',
    build: () => buildTwoWeeksReminderEmail({ meeting: PLACEHOLDER_MEETING, appUrl: APP_URL }),
  },
  {
    type: 'reminder_two_days',
    label: 'Two-day reminder',
    sentWhen: 'Two days before a meeting',
    build: () =>
      buildTwoDaysReminderEmail({ meeting: PLACEHOLDER_MEETING, yesCount: 6, appUrl: APP_URL }),
  },
  {
    type: 'host_rsvp',
    label: 'Host RSVP notice',
    sentWhen: 'When someone RSVPs, so the host knows who is coming',
    build: () =>
      buildHostRsvpEmail({
        hostName: 'Priya',
        memberName: 'Dev Okonkwo',
        dateStr: formatShortDate(MEETING_DATE),
        status: 'yes',
        isChange: false,
        appUrl: APP_URL,
      }),
  },
  {
    type: 'join_request',
    label: 'Join request notice',
    sentWhen: 'When someone asks to join, to every admin (at most once every 6 hours)',
    build: () =>
      buildJoinRequestEmail({
        adminName: 'Priya',
        waiting: [{ name: 'Sam Rivera', email: 'sam@example.com' }],
        appUrl: APP_URL,
      }),
  },
  {
    type: 'problem_report',
    label: 'Problem report',
    sentWhen: 'When a member reports a problem, to every admin (unless reports go to GitHub)',
    build: settings =>
      buildProblemReportEmail({
        memberName: 'Priya Raghunathan',
        clubName: clubName(settings),
        description: 'I tried to change my RSVP and nothing happened.',
        page: { name: 'Meetings', url: `${APP_URL}/meetings` },
      }),
  },
  {
    type: 'book_rating_prompt',
    label: 'Rating prompt',
    sentWhen: 'The morning after a meeting, to rate the book',
    build: () =>
      buildBookRatingPromptEmail({
        book: { title: WINNER.title, author: WINNER.author },
        meetingId: 'preview-meeting',
        appUrl: APP_URL,
      }),
  },
  {
    type: 'database_alert',
    label: 'Database alert',
    sentWhen: "Each morning the daily check can't reach the database, to the admin email only",
    build: () => buildDatabaseAlertEmail({ appUrl: APP_URL }),
  },
]

const WRAPPER_STYLES = `
  body { font-family: Georgia, serif; font-size: 16px; line-height: 1.6; color: #1a1a1a; max-width: 600px; margin: 0 auto; padding: 24px; }
  a { color: #2563eb; }
  ul, ol { padding-left: 1.5em; }
  li { margin-bottom: 4px; }
  p { margin: 0 0 1em; }
`

function wrapHtml(body: string, subject: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${subject}</title><style>${WRAPPER_STYLES}</style></head><body>${body}</body></html>`
}

const card = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: '0.75rem',
}

// ── Test delivery ─────────────────────────────────────────────────────────────

/**
 * Sends a single email through Resend to confirm delivery is working. Goes only
 * to the configured admin address, never the whole club. This is the one real
 * health check on the tab; the previews below are reference.
 */
function TestDelivery() {
  const test = useTestEmail()
  const { status } = test.state

  return (
    <section aria-label="Send a test email" className="space-y-3">
      <h3 className="text-lg font-semibold">Send a test email</h3>
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        This test confirms that Resend can deliver{' '}
        <a href="#email-previews" className="underline" style={{ color: 'var(--accent)' }}>
          the emails the app sends
        </a>
        , including sign-in links.
      </p>
      <button
        onClick={() => test.send()}
        disabled={status === 'sending' || status === 'sent'}
        className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
      >
        {status === 'sending' ? 'Sending…' : status === 'sent' ? '✓ Sent' : 'Send test email'}
      </button>
      <TestEmailResult test={test} />
    </section>
  )
}

// ── Single-email preview ──────────────────────────────────────────────────────

function EmailPreview({ config, onBack }: { config: EmailConfig; onBack: () => void }) {
  const { subject, html } = config.build(useClubSettings())

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="text-sm" style={{ color: 'var(--muted)', minHeight: '44px' }}>
        ← All emails
      </button>

      <h3 className="text-xl font-bold">{config.label}</h3>

      <div
        className="rounded-lg px-3 py-2"
        style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)' }}
      >
        <span className="text-xs uppercase tracking-widest mr-2" style={{ color: 'var(--muted)' }}>
          Subject
        </span>
        <span className="text-sm">{subject}</span>
      </div>

      <iframe
        key={config.type}
        srcDoc={wrapHtml(html, subject)}
        title={`${config.label} email preview`}
        style={{
          width: '100%',
          height: '600px',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          backgroundColor: '#fff',
        }}
        sandbox="allow-same-origin"
      />
    </div>
  )
}

// ── Panel ─────────────────────────────────────────────────────────────────────

/**
 * The Email diagnostics tab: send a test through Resend, and preview every
 * automatic email the club sends, each rendered through the same builder the
 * live sender uses. Replaces the old split Email / Email Preview tabs (#164).
 */
export default function EmailDiagnostics() {
  const [previewType, setPreviewType] = useState<EmailType | null>(null)
  const settings = useClubSettings()

  const previewing = previewType ? EMAIL_CONFIGS.find(c => c.type === previewType) : undefined

  if (previewing) {
    return <EmailPreview config={previewing} onBack={() => setPreviewType(null)} />
  }

  return (
    <div className="space-y-8">
      <TestDelivery />

      <section aria-label="Email previews" className="space-y-3">
        <h3 id="email-previews" className="text-lg font-semibold">
          Email previews
        </h3>
        {EMAIL_CONFIGS.map(c => {
          const { subject } = c.build(settings)
          return (
            <div key={c.type} className="p-4 flex items-center gap-3" style={card}>
              <div className="flex-1 min-w-0">
                <p className="font-semibold">{c.label}</p>
                <p className="text-sm truncate" style={{ color: 'var(--muted)' }}>{subject}</p>
                <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{c.sentWhen}</p>
              </div>
              <button
                onClick={() => setPreviewType(c.type)}
                aria-label={`Preview the ${c.label} email`}
                className="text-sm px-3 py-2 rounded-lg shrink-0"
                style={{
                  backgroundColor: 'var(--card)',
                  color: 'var(--foreground)',
                  border: '1px solid var(--border)',
                  minHeight: '44px',
                }}
              >
                Preview
              </button>
            </div>
          )
        })}
      </section>
    </div>
  )
}
