import { NextResponse } from 'next/server'
import { isAdminGranted } from '@/lib/admin-auth'
import { getRequestMember } from '@/lib/member-auth'
import { MemberLookupError } from '@/lib/member-lookup-error'
import { DATABASE_UNAVAILABLE, ERROR_CODES, SIGNED_OUT } from '@/lib/shared-messages'
import type { Member } from '@/lib/types'

/** Who will read a route's error: members can only wait; the organizer can resume the project. */
export type Audience = 'member' | 'admin'

/**
 * The response for "the app couldn't reach its database". A 503 rather than a
 * 401 or 404, so callers can tell an outage apart from a sign-in problem or a
 * missing record (#222). Many components show `error` as-is, so it's the agreed
 * copy for whoever will read it (#245); `code` is for code.
 */
export function databaseUnavailable(audience: Audience = 'member') {
  return NextResponse.json(
    { error: DATABASE_UNAVAILABLE[audience], code: ERROR_CODES.databaseUnavailable },
    { status: 503 },
  )
}

/** The response when the caller's sign-in can't be confirmed. */
export function signedOut(audience: Audience = 'member') {
  return NextResponse.json({ error: SIGNED_OUT[audience], code: ERROR_CODES.signedOut }, { status: 401 })
}

/**
 * The admin gate for API routes. Returns a response to send back when the
 * caller may not continue (401 for not an admin, 503 when the member lookup
 * couldn't reach Supabase), or null when they're an admin:
 *
 *   const denied = await requireAdmin()
 *   if (denied) return denied
 */
export async function requireAdmin(): Promise<NextResponse | null> {
  try {
    if (await isAdminGranted()) return null
  } catch (error) {
    if (error instanceof MemberLookupError) return databaseUnavailable('admin')
    throw error
  }
  return signedOut('admin')
}

/**
 * The member gate for API routes: who is making this request, from their
 * session. Member routes must take the caller's identity from here and never
 * from the request body, which the caller controls (#227).
 *
 * Returns { member } for a signed-in member, or { denied } with the response to
 * send back: 401 when nobody is signed in, 503 when the member lookup couldn't
 * reach Supabase.
 *
 *   const caller = await requireMember()
 *   if ('denied' in caller) return caller.denied
 *   const { member } = caller
 */
export async function requireMember(): Promise<{ member: Member } | { denied: NextResponse }> {
  try {
    const member = await getRequestMember()
    if (member) return { member }
  } catch (error) {
    if (error instanceof MemberLookupError) return { denied: databaseUnavailable('member') }
    throw error
  }
  return { denied: signedOut('member') }
}
