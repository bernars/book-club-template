'use client'

import { useState, useEffect, useId, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMember } from '@/lib/MemberContext'
import { useSignIn } from '@/lib/useSignIn'
import { IDENTITY_UNAVAILABLE, signInLinkError } from '@/lib/shared-messages'

export default function SignInBanner() {
  const { memberId, isLoadingAuth, identityUnavailable } = useMember()
  const [email, setEmail] = useState('')
  const { state, submit, reset, errorMessage } = useSignIn()
  const searchParams = useSearchParams()
  const [authError, setAuthError] = useState<string | null>(null)
  const emailId = useId()
  const successRef = useRef<HTMLParagraphElement>(null)

  // Capture ?auth_error (1 = bad link, unavailable = outage) into local state, then strip it from the URL.
  // Using state (not a derived value) ensures the message persists after
  // the URL is cleaned — otherwise the router re-render clears it immediately.
  useEffect(() => {
    const message = signInLinkError(searchParams?.get('auth_error'))
    if (message) {
      setAuthError(message)
      const url = new URL(window.location.href)
      url.searchParams.delete('auth_error')
      window.history.replaceState({}, '', url.toString())
    }
  }, [searchParams])

  // Move focus to the success message so screen reader users hear the confirmation.
  useEffect(() => {
    if (state === 'sent') {
      successRef.current?.focus()
    }
  }, [state])

  // Reset stale sent/error state when the user signs out so the banner
  // doesn't re-appear showing a previous session's confirmation message.
  useEffect(() => {
    if (!memberId && !isLoadingAuth) {
      reset()
      setEmail('')
    }
  }, [memberId, isLoadingAuth, reset])

  // Hidden while auth is resolving (prevents flash) or user is already signed in.
  if (isLoadingAuth || memberId) return null

  // Signed in, but the member list can't be reached: a sign-in form can't help,
  // since it needs the same database, so explain instead (#229).
  if (identityUnavailable) {
    return (
      <div className="px-4 py-3" style={{ backgroundColor: 'var(--card)', borderBottom: '1px solid var(--border)' }}>
        <p
          className="max-w-2xl mx-auto text-sm px-3 py-2 rounded-lg"
          style={{ backgroundColor: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}
          role="status"
        >
          {IDENTITY_UNAVAILABLE}
        </p>
      </div>
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await submit(email)
  }

  return (
    <div
      className="px-4 py-3"
      style={{
        backgroundColor: 'var(--card)',
        borderBottom: '1px solid var(--border)',
      }}
    >
      <div className="max-w-2xl mx-auto">
        {authError && state === 'idle' && (
          <p
            className="text-sm mb-2 px-3 py-2 rounded-lg"
            style={{
              backgroundColor: '#fffbeb',
              border: '1px solid #fcd34d',
              color: '#92400e',
            }}
            role="alert"
          >
            {authError}
          </p>
        )}

        {state === 'sent' ? (
          <p
            ref={successRef}
            tabIndex={-1}
            className="text-sm"
            style={{ color: 'var(--foreground)' }}
            role="status"
          >
            We sent a sign-in link to <strong>{email}</strong>. Check your inbox.
          </p>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-2"
            aria-busy={state === 'sending'}
          >
            <div>
              <label
                htmlFor={emailId}
                className="text-sm block"
                style={{ color: 'var(--foreground)' }}
              >
                👋 Sign in to participate
              </label>
              <p className="text-xs mt-0.5" style={{ color: 'var(--muted-foreground)' }}>
                Vote, rate books, RSVP, and more.
              </p>
            </div>
            <input
              id={emailId}
              type="email"
              autoComplete="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="Type your email…"
              required
              disabled={state === 'sending'}
              className="w-full rounded-lg px-3 py-2 text-sm disabled:opacity-50"
              style={{
                border: '1px solid var(--border)',
                backgroundColor: 'var(--background)',
                color: 'var(--foreground)',
                minHeight: '44px',
              }}
              aria-describedby={state.startsWith('error') ? `${emailId}-error` : undefined}
              aria-invalid={state.startsWith('error')}
            />
            <button
              type="submit"
              disabled={state === 'sending' || !email.trim()}
              className="w-full text-sm px-4 py-2 rounded-lg disabled:opacity-40"
              style={{
                backgroundColor: 'var(--accent)',
                color: '#fff',
                minHeight: '44px',
              }}
            >
              {state === 'sending' ? 'Sending…' : 'Send sign-in link'}
            </button>
            {errorMessage && (
              <p id={`${emailId}-error`} className="text-sm text-red-500" role="alert">
                {errorMessage}
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
