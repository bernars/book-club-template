import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseAdminClient } from '@/lib/supabase-server'
import { authServiceUnreachable } from '@/lib/member-auth'
import { supabasePublicKey } from './supabase-keys'

type AuthFailure = { name?: string; status?: number } | null

/**
 * `1` means the link itself was bad (expired, already used). `unavailable` means
 * an outage stopped sign-in: Supabase's sign-in service or the database didn't
 * answer. They need different messages; an outage used to get the expired-link
 * one, or no message at all (#245).
 *
 * 303 makes the browser load the home page with GET, even after a form POST.
 */
export function signInFailed(request: NextRequest, kind: '1' | 'unavailable') {
  return NextResponse.redirect(`${new URL(request.url).origin}/?auth_error=${kind}`, 303)
}

/**
 * Finishes a sign-in link, whichever kind it was, and sends the person home.
 * `startSession` trades the link's one-time code for a session: Supabase's own
 * links and the ones the app emails (#106) do that differently, and everything
 * after it is the same.
 */
export async function completeSignIn(
  request: NextRequest,
  startSession: (auth: SupabaseClient['auth']) => Promise<{ error: AuthFailure }>,
) {
  // Build the redirect response first so we can attach session cookies to it.
  // Using the request/response cookie pattern (not cookies() from next/headers)
  // ensures the session cookies are included in the redirect response itself.
  const response = NextResponse.redirect(new URL(request.url).origin, 303)

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    supabasePublicKey()!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    },
  )

  const { error: sessionError } = await startSession(supabase.auth)
  if (sessionError) {
    console.error('Sign-in link error:', sessionError)
    return signInFailed(request, authServiceUnreachable(sessionError) ? 'unavailable' : '1')
  }

  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError || !user?.email) {
    console.error('getUser error:', userError)
    return signInFailed(request, authServiceUnreachable(userError) ? 'unavailable' : '1')
  }

  // Link the Supabase auth user to the member row (first sign-in only).
  const admin = createSupabaseAdminClient()
  // maybeSingle: no matching member is an answer, not an error.
  const { data: member, error: lookupError } = await admin
    .from('members')
    .select('id, auth_user_id')
    .eq('email', user.email.toLowerCase())
    .maybeSingle()

  // Without the link, the app can't tell who they are and treats them as a
  // non-member. Send them back unsigned-in (the session cookies are on
  // `response`, which isn't returned) to request a fresh link.
  if (lookupError) {
    console.error('Error looking up member to link:', lookupError)
    return signInFailed(request, 'unavailable')
  }

  if (member && member.auth_user_id === null) {
    const { error: linkError } = await admin
      .from('members')
      .update({ auth_user_id: user.id })
      .eq('id', member.id)
    if (linkError) {
      console.error('Error linking member to sign-in:', linkError)
      return signInFailed(request, 'unavailable')
    }
  }

  return response
}
