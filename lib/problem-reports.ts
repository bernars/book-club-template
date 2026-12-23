import { format, parseISO } from 'date-fns'
import { supabaseAdmin } from './supabase-admin'
import { appBaseUrl } from './app-url'
import { EMAIL_NOT_SET_UP, getEmailSender } from './email-config'
import { buildProblemReportEmail } from './email-templates'
import { clubName } from './utils'
import { getClubSettings } from './data-server'
import type { Member } from './types'

/**
 * Where "Report a problem" sends a report. A club that has connected GitHub gets
 * an issue in its repo. Setup never asks for that connection, so every other
 * club's admins get an email instead.
 */
export function reportsGoToGitHub(): boolean {
  return !!process.env.GITHUB_TOKEN && !!process.env.GITHUB_REPO
}

const PAGE_NAMES: Record<string, string> = {
  '': 'Home',
  admin: 'Admin',
  books: 'Books',
  meetings: 'Meetings',
  members: "A member's page",
  shelf: 'My Shelf',
  vote: 'Vote',
}

/** The page a report came from, as a path within the app. Anything else in the address is dropped. */
function pagePath(page: unknown): string | null {
  if (typeof page !== 'string') return null
  try {
    return new URL(page, 'https://app.invalid').pathname
  } catch {
    return null
  }
}

/** What to call that page in the email: a meeting by its date, a book by its title. */
async function pageName(path: string): Promise<string> {
  const [section, id] = path.split('/').filter(Boolean)
  if (id && section === 'meetings') {
    const { data } = await supabaseAdmin.from('meetings').select('date').eq('id', id).maybeSingle()
    if (data?.date) return `${format(parseISO(data.date), 'EEEE, MMMM d')} meeting`
  }
  if (id && section === 'books') {
    const { data } = await supabaseAdmin.from('books').select('title').eq('id', id).maybeSingle()
    if (data?.title) return data.title
  }
  return PAGE_NAMES[section ?? ''] ?? path
}

/** Emails a member's report to every active admin. Replies go to the member. */
export async function emailProblemReport({
  member,
  description,
  page,
}: {
  member: Pick<Member, 'name' | 'email'>
  description: string
  page: unknown
}): Promise<{ error: string | null }> {
  const { data: admins, error: adminsError } = await supabaseAdmin
    .from('members')
    .select('email')
    .eq('is_admin', true)
    .eq('is_active', true)
  if (adminsError) return { error: "Couldn't load the club's admins" }
  const recipients = (admins ?? []).filter(a => a.email)
  if (recipients.length === 0) return { error: 'The club has no admin to email' }

  const sender = await getEmailSender()
  if (!sender) return { error: EMAIL_NOT_SET_UP }

  const path = pagePath(page)
  const email = buildProblemReportEmail({
    memberName: member.name,
    clubName: clubName(await getClubSettings()),
    description,
    page: path ? { name: await pageName(path), url: `${appBaseUrl()}${path}` } : null,
  })

  // One message per admin, so admins' addresses stay private from each other (#142).
  const { error } = await sender.resend.batch.send(
    recipients.map(admin => ({ ...sender.envelope, replyTo: member.email, to: admin.email, ...email })),
  )
  return { error: error ? 'Problem report email failed to send' : null }
}
