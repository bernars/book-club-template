'use client'

import { useState, useRef, useId } from 'react'
import { useSignIn } from '@/lib/useSignIn'
import { useMember } from '@/lib/MemberContext'
import { actionUnavailable } from '@/lib/shared-messages'

/**
 * Inline auth nudge shown in place of an action when the user isn't signed in.
 * Expands into a self-contained email form on tap — no dependency on SignInBanner.
 */
export default function SignInPrompt({ action }: { action: string }) {
  const { identityUnavailable } = useMember()
  const [expanded, setExpanded] = useState(false)
  const [email, setEmail] = useState('')
  const { state, submit, reset, errorMessage } = useSignIn()
  const inputRef = useRef<HTMLInputElement>(null)
  const emailId = useId()

  function handleExpand() {
    setExpanded(true)
    // Defer focus so the input is in the DOM first
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  function handleCancel() {
    setExpanded(false)
    setEmail('')
    reset()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await submit(email)
  }

  // Signed in, but who they are can't be looked up: signing in again needs the
  // same unreachable database, so say why instead of offering it (#229).
  if (identityUnavailable) {
    return (
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        {actionUnavailable(action)}
      </p>
    )
  }

  if (state === 'sent') {
    return (
      <p className="text-sm" style={{ color: 'var(--muted-foreground)' }} role="status">
        Check your inbox — we sent a sign-in link to <strong>{email}</strong>.
      </p>
    )
  }

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={handleExpand}
        className="text-sm underline underline-offset-2"
        style={{ color: 'var(--accent)', minHeight: '44px' }}
      >
        Sign in to {action}
      </button>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2" aria-busy={state === 'sending'}>
      <div className="flex items-center gap-2 flex-wrap">
        <input
          ref={inputRef}
          id={emailId}
          type="email"
          autoComplete="email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          placeholder="Your email…"
          required
          disabled={state === 'sending'}
          className="flex-1 min-w-0 rounded-lg px-3 py-2 text-sm disabled:opacity-50"
          style={{
            border: '1px solid var(--border)',
            backgroundColor: 'var(--background)',
            color: 'var(--foreground)',
            minHeight: '44px',
          }}
          aria-label="Email address"
          aria-describedby={state.startsWith('error') ? `${emailId}-error` : undefined}
          aria-invalid={state.startsWith('error')}
        />
        <button
          type="submit"
          disabled={state === 'sending' || !email.trim()}
          className="text-sm px-4 rounded-lg disabled:opacity-40 shrink-0"
          style={{
            backgroundColor: 'var(--accent)',
            color: '#fff',
            minHeight: '44px',
          }}
        >
          {state === 'sending' ? 'Sending…' : 'Send link'}
        </button>
        <button
          type="button"
          onClick={handleCancel}
          className="text-sm px-3 rounded-lg shrink-0"
          style={{
            border: '1px solid var(--border)',
            color: 'var(--muted-foreground)',
            minHeight: '44px',
          }}
        >
          Cancel
        </button>
      </div>

      {errorMessage && (
        <p id={`${emailId}-error`} className="text-sm text-red-500" role="alert">
          {errorMessage}
        </p>
      )}
    </form>
  )
}
