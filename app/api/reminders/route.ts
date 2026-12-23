import { NextResponse } from 'next/server'
import { supabaseAdmin as supabase } from '@/lib/supabase-admin'
import { logReminderSent, sendIndividualEmails } from '@/lib/data-server'
import { buildTwoDaysReminderEmail, buildTwoWeeksReminderEmail, buildBookRatingPromptEmail, buildDatabaseAlertEmail } from '@/lib/email-templates'
import type { BuiltEmail } from '@/lib/email-templates'
import { isCronRequest } from '@/lib/cron-auth'
import { getEmailSender } from '@/lib/email-config'
import { appBaseUrl } from '@/lib/app-url'
import { notifyAdminsOfJoinRequests } from '@/lib/join-request-notify'
import { recordCronRun } from '@/lib/setup-checks'
import { differenceInDays, parseISO } from 'date-fns'

// This route is called by a cron job (e.g. Vercel Cron) to send reminders.
// Authorised by the Authorization header Vercel sends, not a URL secret (#174).

export async function GET(request: Request) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Heartbeat for the Setup checks tab: record that this scheduled job started,
  // regardless of whether it ends up sending anything today. finish() below
  // records how the run ended.
  await recordCronRun('reminders')

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayStr = today.toISOString().split('T')[0]

  // A read that fails returns { data: null, error }. Reading only `data` made
  // a failure look like an empty answer: "no members", "not sent yet" (so the
  // club got the email twice), or "nobody's coming". Each failure below sends
  // nothing for that item and is collected, so the run answers 500 and shows
  // in the logs while the other reminders still go out.
  const failures: string[] = []

  // Needed before the members read: the database alert below uses it (#228).
  const sender = await getEmailSender()
  if (!sender) {
    failures.push('email not set up')
    return finish(0)
  }
  const { resend, envelope, alertTo } = sender
  const appUrl = appBaseUrl()

  // Active members are the recipients for everything below.
  const { data: members, error: membersError } = await supabase
    .from('members')
    .select('name, email')
    .eq('is_active', true)

  /**
   * Emails the organizer that the database can't be reached (#228). It goes
   * to the alert address because admins are in the unreachable database. While
   * it's unreachable, the settings saved in it are too, so this only works for a
   * club whose RESEND_* environment variables are set (lib/email-config.ts).
   * The job runs once a day, so the alert goes out at most once a day, until the
   * database is back. Best-effort: a failure here is logged, never thrown.
   */
  async function alertAdminDatabaseUnreachable() {
    if (!alertTo) {
      console.error('Reminders: database unreachable, and RESEND_ADMIN_EMAIL is not set, so no one was alerted')
      return
    }
    try {
      const result = await resend.emails.send({ ...envelope, to: alertTo, ...buildDatabaseAlertEmail({ appUrl }) })
      if (result?.error) console.error('Reminders: database alert failed to send:', result.error)
    } catch (err) {
      console.error('Reminders: database alert threw:', err)
    }
  }

  /** Records how the run ended, so Setup checks can say "part of the run failed" (#252). */
  async function finish(sent: number) {
    await recordCronRun('reminders', failures.length > 0 ? 'error' : 'ok')
    if (failures.length > 0) return NextResponse.json({ sent, failures }, { status: 500 })
    return NextResponse.json({ sent })
  }

  if (membersError) {
    console.error('Reminders: failed to load members:', membersError)
    failures.push('members')
    await alertAdminDatabaseUnreachable()
    return finish(0)
  }
  if (!members || members.length === 0) {
    return finish(0)
  }

  const emails = members.map(m => m.email).filter(Boolean) as string[]

  let sent = 0

  // ── Upcoming reminders (two weeks / two days before) ──────────────────────
  const { data: meetings, error: meetingsError } = await supabase
    .from('meetings')
    .select('*, book:books(*), host:members!meetings_host_id_fkey(id, name)')
    .eq('status', 'upcoming')
    .gte('date', todayStr)
  if (meetingsError) {
    console.error('Reminders: failed to load upcoming meetings:', meetingsError)
    failures.push('upcoming meetings')
  }

  for (const meeting of meetings ?? []) {
    const meetingDate = parseISO(meeting.date)
    const daysUntil = differenceInDays(meetingDate, today)

    const reminderTypes: Array<{ days: number; type: 'two_weeks' | 'two_days' }> = [
      { days: 14, type: 'two_weeks' },
      { days: 2, type: 'two_days' },
    ]

    for (const { days, type } of reminderTypes) {
      if (daysUntil !== days) continue

      // Check if already sent
      const { data: existing, error: existingError } = await supabase
        .from('email_reminders')
        .select('id')
        .eq('meeting_id', meeting.id)
        .eq('reminder_type', type)
        .not('sent_at', 'is', null)
        .maybeSingle()

      if (existingError) {
        // Can't tell whether it went out: skip rather than risk a duplicate.
        console.error(`Reminders: couldn't check ${type} for meeting ${meeting.id}:`, existingError)
        failures.push(`${type} ${meeting.id}`)
        continue
      }
      if (existing) continue

      let built: BuiltEmail

      if (type === 'two_weeks') {
        built = buildTwoWeeksReminderEmail({ meeting, appUrl })
      } else {
        // Fetch RSVP count for the 2-day reminder
        const { data: rsvps, error: rsvpsError } = await supabase
          .from('meeting_rsvps')
          .select('status')
          .eq('meeting_id', meeting.id)
          .eq('status', 'yes')
        if (rsvpsError) {
          // The email would tell the club nobody's coming.
          console.error(`Reminders: couldn't count RSVPs for meeting ${meeting.id}:`, rsvpsError)
          failures.push(`two_days rsvps ${meeting.id}`)
          continue
        }

        built = buildTwoDaysReminderEmail({
          meeting,
          yesCount: rsvps?.length ?? 0,
          appUrl,
        })
      }

      const { subject, html } = built

      if (emails.length === 0) continue

      const { error: sendError } = await sendIndividualEmails(resend, {
        ...envelope,
        to: emails,
        subject,
        html,
      })
      if (sendError) {
        // Skip the sent-log so the next cron run retries this reminder
        console.error(`Reminder send failed for meeting ${meeting.id} (${type}):`, sendError)
        failures.push(`${type} send ${meeting.id}`)
        continue
      }

      // Log it. A failed log means tomorrow's run sends it again, so it counts
      // as a failure of this run (#252).
      const { error: logError } = await logReminderSent(meeting.id, type)
      if (logError) {
        console.error(`Reminder sent for meeting ${meeting.id} but log write failed — duplicate reminders possible:`, logError)
        failures.push(`${type} log ${meeting.id}`)
      }

      sent++
    }
  }

  // ── Rating prompts ("How was {book}?", the morning after) ──────────────────
  // A meeting whose date has passed, has a book, and wasn't cancelled opens for
  // ratings on its own (#181). Prompt the club to rate it. A 7-day window means
  // a missed cron run still gets caught, without prompting for ancient meetings.
  const sevenDaysAgo = new Date(today)
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)

  const { data: recentPast, error: recentPastError } = await supabase
    .from('meetings')
    .select('id, book:books(title, author)')
    .lt('date', todayStr)
    .gte('date', sevenDaysAgo.toISOString().split('T')[0])
    .neq('status', 'cancelled')
    .not('book_id', 'is', null)
  if (recentPastError) {
    console.error('Reminders: failed to load recent past meetings:', recentPastError)
    failures.push('recent past meetings')
  }

  for (const meeting of recentPast ?? []) {
    // A to-one join can come back as an array; take the first.
    const book = Array.isArray(meeting.book) ? meeting.book[0] : meeting.book
    if (!book) continue

    // Already prompted?
    const { data: existing, error: existingError } = await supabase
      .from('email_reminders')
      .select('id')
      .eq('meeting_id', meeting.id)
      .eq('reminder_type', 'rating_prompt')
      .not('sent_at', 'is', null)
      .maybeSingle()

    if (existingError) {
      // Skip rather than risk a duplicate; the 7-day window retries tomorrow.
      console.error(`Reminders: couldn't check rating prompt for meeting ${meeting.id}:`, existingError)
      failures.push(`rating_prompt ${meeting.id}`)
      continue
    }
    if (existing) continue
    if (emails.length === 0) continue

    const { subject, html } = buildBookRatingPromptEmail({ book, meetingId: meeting.id, appUrl })

    const { error: sendError } = await sendIndividualEmails(resend, {
      ...envelope,
      to: emails,
      subject,
      html,
    })
    if (sendError) {
      // Skip the sent-log so the next cron run retries this prompt.
      console.error(`Rating prompt send failed for meeting ${meeting.id}:`, sendError)
      failures.push(`rating_prompt send ${meeting.id}`)
      continue
    }

    // A failed log means the prompt goes out again tomorrow. This is how the
    // club got it daily for a week while production lacked migration_021 (#252).
    const { error: logError } = await logReminderSent(meeting.id, 'rating_prompt')
    if (logError) {
      console.error(`Rating prompt sent for meeting ${meeting.id} but log write failed — duplicate prompts possible:`, logError)
      failures.push(`rating_prompt log ${meeting.id}`)
    }

    sent++
  }

  // ── Join-request catch-up (#226) ───────────────────────────────────────────
  // A request that arrives inside the 6-hour cap sends nothing at the time. If
  // no later request follows, this is what tells the admins about it.
  try {
    const joinNotice = await notifyAdminsOfJoinRequests('catch_up')
    if (joinNotice.error) {
      console.error('Reminders: join-request catch-up failed:', joinNotice.error)
      failures.push('join requests')
    } else if (joinNotice.sent) {
      sent++
    }
  } catch (err) {
    console.error('Reminders: join-request catch-up threw:', err)
    failures.push('join requests')
  }

  return finish(sent)
}
