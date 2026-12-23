import { getRequestMember } from '@/lib/member-auth'

/**
 * Returns true if the request comes from a signed-in member with is_admin = true.
 *
 * Admin is a per-member role, not a shared password: getRequestMember() verifies
 * the Supabase JWT server-side and resolves the (active) member row, so this
 * can't be spoofed from the client. A deactivated member resolves to null and is
 * not an admin, even if their row still has is_admin = true.
 *
 * Throws MemberLookupError when Supabase can't be reached, rather than answering
 * false: an outage isn't "not an admin" (#222).
 */
export async function isAdminMember(): Promise<boolean> {
  const member = await getRequestMember()
  return member?.is_admin === true
}

/**
 * The single admin gate for API routes. True when the caller is an admin member.
 *
 * Named as a gate (rather than isAdminMember) so additional grant sources could
 * be added here without touching every call site. Route handlers must `await`
 * it — the member check reads the session cookie asynchronously.
 *
 * Admin-only routes should use requireAdmin() (lib/route-auth), which turns
 * this into a 401 or, when it throws MemberLookupError, a 503.
 */
export async function isAdminGranted(): Promise<boolean> {
  return isAdminMember()
}
