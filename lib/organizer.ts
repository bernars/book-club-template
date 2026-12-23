import { supabaseAdmin } from './supabase-admin'

/**
 * How a new club gets its first admin (#106).
 *
 * The organizer types their email into Vercel's setup form, which saves it as
 * ORGANIZER_EMAIL. Until they've signed in once, anyone who opens the app is
 * sent to the setup wizard, and entering that email there creates the
 * organizer's admin account. The sign-in link still goes to that inbox, so
 * knowing the address isn't enough to get in.
 */

/** The organizer's email while the club is waiting for them, otherwise null. */
export async function getWaitingOrganizer(setupCompletedAt: string | null | undefined): Promise<string | null> {
  const organizer = process.env.ORGANIZER_EMAIL?.trim().toLowerCase()
  if (!organizer || setupCompletedAt) return null

  const { data: admins, error } = await supabaseAdmin
    .from('members')
    .select('email, auth_user_id')
    .eq('is_admin', true)
  // When it can't tell, setup stays closed.
  if (error || !admins) {
    console.error('Could not check whether the club has an organizer yet:', error)
    return null
  }

  const someoneElseRunsIt = admins.some(a => a.auth_user_id !== null || a.email.toLowerCase() !== organizer)
  return someoneElseRunsIt ? null : organizer
}

/**
 * sam@example.com → s••••••@example.com. Anyone can open the wizard before setup
 * is finished, so the full address is never shown.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  return at < 1 ? '••••••' : `${email[0]}••••••${email.slice(at)}`
}

/** Creates the organizer's admin account, or updates its name if they ask for another link. */
export async function saveOrganizer(email: string, name: string): Promise<{ error: string | null }> {
  const { error } = await supabaseAdmin
    .from('members')
    .upsert({ email, name, is_admin: true, is_active: true, pending_approval: false }, { onConflict: 'email' })
  if (error) console.error('Error creating the organizer:', error)
  return { error: error ? 'The organizer was not saved' : null }
}
