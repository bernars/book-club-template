/**
 * Copy for situations that come up across many features: the app can't reach
 * its database, or can't confirm who's signed in (#222, #245). Kept in one
 * place so every screen says the same thing about the same problem.
 *
 * API routes return these as `error`, and many components show a response's
 * `error` as-is, so they're written for people, not developers. Feature-specific
 * copy stays with its component.
 *
 * Members can only wait or tell someone; the organizer can resume a paused
 * Supabase project. So each has a member and an admin version.
 */

export const DATABASE_UNAVAILABLE = {
  member:
    "This didn't go through because the app can't reach the club's records right now. If it keeps happening, let your organizer know.",
  admin:
    "This didn't go through because the app can't reach its database. If your Supabase project is paused, resume it from your Supabase dashboard, then try again.",
} as const

export const SIGNED_OUT = {
  member: "This didn't go through because your sign-in may have expired. Sign in again, then try once more.",
  admin:
    "This didn't go through because your sign-in may have expired, or your admin access was removed. Sign in again to check.",
} as const

/** Sign-in forms, when the membership check can't reach the database (#222). */
export const SIGN_IN_CHECK_UNAVAILABLE =
  "The app can't check the member list right now, so no sign-in link was sent. This isn't a problem with your email. If it keeps happening, let your organizer know."

/** The setup wizard's versions, for the organizer, by what they were doing (#222). */
export const SETUP_SIGNED_OUT = {
  load: "Your sign-in may have expired, so setup can't load. Sign in again, and setup will open.",
  save: "Your sign-in may have expired, so this step wasn't saved. Sign in again, and setup will open with your earlier steps filled in.",
  finish:
    "Your sign-in may have expired, so setup isn't finished. Everything you entered is saved: sign in again, and setup will open with your answers filled in.",
} as const

export const SETUP_UNAVAILABLE = {
  load: "Setup can't load because the app can't reach its database. If your Supabase project is paused, resume it from your Supabase dashboard, then reload this page.",
  save: "This step wasn't saved because the app can't reach its database. If your Supabase project is paused, resume it from your Supabase dashboard, then try again.",
  finish:
    "Setup isn't finished because the app can't reach its database. Everything from the earlier steps is saved. If your Supabase project is paused, resume it from your Supabase dashboard, then select Finish again.",
} as const

/** /join, when the club's join code or member list can't be read. */
export const JOIN_UNAVAILABLE =
  "Your request didn't go through because the app can't reach the club's records right now. If it keeps happening, tell the person who sent you the sign up link."

/** /vote, when the active round can't be read. */
export const VOTE_UNAVAILABLE =
  "There may be a vote open, but the app can't reach the club's records right now to show it. If it keeps happening, let your organizer know."

/** After a sign-in link, when the app couldn't finish signing someone in. */
export const SIGN_IN_UNFINISHED =
  "You haven't been signed in because the app can't reach the club's records right now. In a few minutes, request a new link below. If it keeps happening, let your organizer know."

/**
 * What the sign-in banner and Nav show after a sign-in link, keyed by the
 * callback's `auth_error` value: `1` for a bad link, `unavailable` for an outage.
 */
export function signInLinkError(authError: string | null | undefined): string | null {
  if (authError === '1') return 'That sign-in link expired or was already used. Request a new one below.'
  if (authError === 'unavailable') return SIGN_IN_UNFINISHED
  return null
}

/**
 * Someone is signed in, but the app can't look up who they are, so it can't
 * tell a member from an admin (#229). Shown in place of sign-in prompts, since
 * signing in again needs the same unreachable database.
 */
export const IDENTITY_UNAVAILABLE =
  "You're signed in, but the app can't reach the club's records right now, so it can't show your RSVPs, votes, or shelf for the moment. If it keeps happening, let your organizer know."

/** In place of a member-only control, e.g. "You can't RSVP right now…" (#229). */
export function actionUnavailable(action: string): string {
  return `You can't ${action} right now because the app can't reach the club's records.`
}

/** The Admin page, when the admin check can't reach the database (#229). */
export const ADMIN_PANEL_UNAVAILABLE =
  "The admin panel can't open because the app can't reach its database. If your Supabase project is paused, resume it from your Supabase dashboard, then reload this page."

/** Stable codes alongside `error`, so code can tell responses apart without matching copy. */
export const ERROR_CODES = {
  databaseUnavailable: 'database_unavailable',
  signedOut: 'signed_out',
  // Rules a person can actually hit (#247). Each screen shows its own wording
  // for these; the server's `error` text beside them is for logs only.
  meetingNotFound: 'meeting_not_found',
  meetingHasHost: 'meeting_has_host',
  notHost: 'not_host',
  meetingAlreadyCancelled: 'meeting_already_cancelled',
  meetingNotCancelled: 'meeting_not_cancelled',
  meetingInPast: 'meeting_in_past',
  questionWindowClosed: 'question_window_closed',
  questionNotFound: 'question_not_found',
  votingClosed: 'voting_closed',
  voteRoundNotFound: 'vote_round_not_found',
  tagNotFound: 'tag_not_found',
  shelfEntryNotFound: 'shelf_entry_not_found',
  suggestedWithoutInterest: 'suggested_without_interest',
  memberEmailInUse: 'member_email_in_use',
  memberEmailRemoved: 'member_email_removed',
  joinDetailsMissing: 'join_details_missing',
  joinEmailInvalid: 'join_email_invalid',
  joinLinkInvalid: 'join_link_invalid',
  joinEmailOnList: 'join_email_on_list',
} as const

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES]

/**
 * What a screen shows when an API call fails (#247). Screens own their wording:
 * - An outage or expired sign-in shows the shared message the server sent,
 *   which was reviewed as copy (#222, #245).
 * - A rule the server labels with a `code` shows the screen's wording for it.
 * - Anything else shows the screen's fallback, which says what state things
 *   are in.
 * The server's own `error` text is never shown otherwise: most of it is
 * developer-facing ("tagId is required"), and it used to reach the screen.
 */
export function failureMessage(
  body: unknown,
  fallback: string,
  rules: Partial<Record<ErrorCode, string>> = {},
): string {
  const { error, code } = (body ?? {}) as { error?: unknown; code?: unknown }
  if ((code === ERROR_CODES.databaseUnavailable || code === ERROR_CODES.signedOut) && typeof error === 'string') {
    return error
  }
  if (typeof code === 'string' && rules[code as ErrorCode]) return rules[code as ErrorCode] as string
  return fallback
}

/**
 * A meeting control's rule wording when the meeting was deleted while the page
 * was open (#247). Its own page shows "not found" on refresh, so this points to
 * Meetings instead.
 */
export const MEETING_DELETED = "This meeting has been deleted. Go to Meetings to see what's coming up."

/** A failed response's JSON body, or {} when it has none. */
export async function failureBody(res: Response): Promise<Record<string, unknown>> {
  try {
    const body = await res.json()
    return body && typeof body === 'object' ? body : {}
  } catch {
    return {}
  }
}
