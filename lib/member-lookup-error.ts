/**
 * Thrown when the app can't find out who is making a request because the
 * database or Supabase's auth service didn't answer (for example, a paused
 * free project). Distinct from "nobody is signed in", which is a null member:
 * routes answer this with a 503, not a 401, so the UI doesn't blame the
 * person's sign-in for an outage (#222).
 *
 * Lives in its own module so route tests that mock member-auth or admin-auth
 * can still construct the real class.
 */
export class MemberLookupError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'MemberLookupError'
  }
}
