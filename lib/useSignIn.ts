'use client'

import { useCallback, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { SIGN_IN_CHECK_UNAVAILABLE } from '@/lib/shared-messages'

export type SignInErrorState =
  | 'error-unrecognized'
  | 'error-unavailable'
  | 'error-just-sent'
  | 'error-rate-limited'
  | 'error-not-allowed'
  | 'error-offline'
  | 'error-other'

export type SignInState = 'idle' | 'sending' | 'sent' | SignInErrorState

/**
 * What each sign-in failure tells the member. Kept here, not in the forms, so
 * Nav, SignInBanner and SignInPrompt all say the same thing (#222).
 */
const SIGN_IN_ERROR_MESSAGES: Record<SignInErrorState, string> = {
  'error-unrecognized': "That email isn't in our member list.",
  'error-unavailable': SIGN_IN_CHECK_UNAVAILABLE,
  'error-just-sent':
    "A sign-in link was just sent to this email. Check your inbox. If it hasn't arrived, you can request another in a minute.",
  'error-rate-limited':
    "Too many sign-in links have gone out recently, so this one wasn't sent. If you already got a link in the last hour, you can still use it. Otherwise, try again later.",
  // Supabase's built-in email only reaches the Supabase project's own team. The
  // setup wizard shows its own message, since there it's the organizer reading.
  'error-not-allowed':
    "The app isn't set up to send you a sign-in link yet. Let your organizer know.",
  'error-offline':
    "Your sign-in link wasn't sent because you're not connected to the internet. Once you're back online, send it again.",
  'error-other':
    'Something stopped your sign-in link from being sent. Try once more. If it fails again, let your organizer know.',
}

/**
 * Supabase refuses to send a link in two cases, with the same error code: the
 * same address asked within the last minute, or the project hit its hourly
 * email limit. Only the message tells them apart. If Supabase rewords it, this
 * falls back to the club-wide message, which is still accurate enough.
 */
function otpFailureState(error: { code?: string; message?: string }): SignInErrorState {
  if (error.code === 'over_email_send_rate_limit') {
    return /^For security purposes/i.test(error.message ?? '') ? 'error-just-sent' : 'error-rate-limited'
  }
  if (error.code === 'email_address_not_authorized') return 'error-not-allowed'
  return 'error-other'
}

/**
 * navigator.onLine is only trustworthy when false: true means connected to
 * some network, not that the internet or the app is reachable.
 */
function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

export function useSignIn() {
  const [state, setState] = useState<SignInState>('idle')

  function fail(failure: SignInErrorState) {
    setState(isOffline() ? 'error-offline' : failure)
  }

  async function submit(email: string) {
    setState('sending')

    // Step 1: the server checks membership and, when it can, emails the link.
    let res: Response
    try {
      res = await fetch('/api/auth/request-magic-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      })
    } catch {
      // No response at all. Uncaught, this left the form stuck on "Sending…".
      fail('error-other')
      return
    }

    if (res.status === 404) {
      setState('error-unrecognized')
      return
    }
    if (res.status === 503) {
      setState('error-unavailable')
      return
    }
    if (res.status === 429) {
      const { code } = await res.json().catch(() => ({ code: null }))
      setState(code === 'just_sent' ? 'error-just-sent' : 'error-rate-limited')
      return
    }
    if (!res.ok) {
      fail('error-other')
      return
    }

    const { sent, redirectTo } = await res.json()
    if (sent) {
      setState('sent')
      return
    }

    // Step 2: the app couldn't send it, so Supabase sends its own. This runs in
    // the browser so the PKCE code verifier is stored in browser storage (not
    // server cookies), which means that link only works in this browser.
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { shouldCreateUser: true, emailRedirectTo: redirectTo },
    })

    if (error) {
      console.error('signInWithOtp error:', error)
      fail(otpFailureState(error))
      return
    }

    setState('sent')
  }

  // Stable across renders, so screens can list it in an effect's dependencies
  // without re-running the effect on every render.
  const reset = useCallback(() => setState('idle'), [])

  const errorMessage = state.startsWith('error-')
    ? SIGN_IN_ERROR_MESSAGES[state as SignInErrorState]
    : null

  return { state, submit, reset, errorMessage }
}
