import { createSupabaseServerClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { MemberLookupError } from '@/lib/member-lookup-error'
import type { Member } from '@/lib/types'

/**
 * True when Supabase's auth service gave no answer about the session, as opposed
 * to answering "no session" or "invalid token". A paused project answers with
 * Supabase's custom 540 status, which the auth library doesn't classify as a
 * network error, so any 5xx-range status counts, not just the library's
 * retryable-fetch errors.
 */
export function authServiceUnreachable(error: { name?: string; status?: number } | null): boolean {
  if (!error) return false
  if (error.name === 'AuthRetryableFetchError' || error.name === 'AuthUnknownError') return true
  return typeof error.status === 'number' && error.status >= 500
}

/**
 * Resolves the member making this request from their Supabase session.
 *
 * This is the only trustworthy way to answer "who is this?" in an API route.
 * Never authorize a member action against an id taken from the request body —
 * the caller controls that value, so comparing it to (say) `meeting.host_id`
 * proves the *supplied* id belongs to the host, not that the requester does.
 *
 * Returns null when there's no valid session, when the signed-in auth user isn't
 * linked to a member row, or when that member has been deactivated — an existing
 * session must not outlive membership.
 *
 * Throws MemberLookupError when the auth service or the database can't be
 * reached. That isn't "nobody": treating it as null made every route answer 401
 * during an outage, which the UI reports as an expired sign-in (#222).
 *
 * Admin requests are a separate mechanism — see `isAdminRequest` in lib/admin-auth.
 */
export async function getRequestMember(): Promise<Member | null> {
  const supabase = await createSupabaseServerClient()

  // getUser() validates the JWT server-side; getSession() would trust the cookie.
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (!user) {
    if (authServiceUnreachable(authError)) {
      throw new MemberLookupError('Supabase auth was unreachable', { cause: authError })
    }
    return null
  }

  const { data, error } = await supabaseAdmin
    .from('members')
    .select('*')
    .eq('auth_user_id', user.id)
    .eq('is_active', true)
    .maybeSingle()

  if (error) {
    console.error('Error resolving request member:', error)
    throw new MemberLookupError('Member lookup failed', { cause: error })
  }

  return (data as Member) ?? null
}
