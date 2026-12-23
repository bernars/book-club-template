'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { clubName } from '@/lib/utils'
import { useClubSettings } from '@/lib/ClubSettingsContext'
import { ERROR_CODES, failureMessage } from '@/lib/shared-messages'

const inputStyle = {
  border: '1px solid var(--border)',
  backgroundColor: 'var(--card)',
  minHeight: '44px',
}

function JoinForm() {
  const code = useSearchParams().get('c') ?? ''
  const club = clubName(useClubSettings())
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !email.trim()) return
    setState('submitting')
    setError(null)
    try {
      const res = await fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), code }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        // The join form's messages were already written for people; they now
        // live here, keyed by code, rather than shown as server text (#247).
        setError(
          failureMessage(data, 'Your request didn’t go through, so nothing has changed.', {
            [ERROR_CODES.joinDetailsMissing]: 'Please enter your name and email.',
            [ERROR_CODES.joinEmailInvalid]: 'Please enter a valid email address.',
            [ERROR_CODES.joinLinkInvalid]: 'This join link is not valid.',
            [ERROR_CODES.joinEmailOnList]: "That email is already on the club's list. If you can't sign in, ask whoever set up the club.",
          }),
        )
        setState('error')
        return
      }
      setState('done')
    } catch {
      setError('Your request didn’t go through, so nothing has changed.')
      setState('error')
    }
  }

  if (state === 'done') {
    return (
      <div className="max-w-md mx-auto px-4 py-12 space-y-3">
        <h1 className="text-2xl font-bold">You’re on the list</h1>
        <p>
          Thanks, {name.trim()}. Once someone in {club} approves you, you’ll be able to sign in
          with {email.trim()} and start suggesting and voting on books.
        </p>
      </div>
    )
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12 space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Join {club}</h1>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Add yourself to the club. Enter your name and the email you’ll use to sign in.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="join-name" className="text-sm font-medium">
            Your name
          </label>
          <input
            id="join-name"
            value={name}
            onChange={e => setName(e.target.value)}
            required
            className="w-full rounded-lg px-3 py-2"
            style={inputStyle}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="join-email" className="text-sm font-medium">
            Email
          </label>
          <input
            id="join-email"
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
            className="w-full rounded-lg px-3 py-2"
            style={inputStyle}
          />
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            This is how you’ll sign in and get reminders, so use the address you actually check.
          </p>
        </div>

        {error && (
          <p role="alert" className="text-sm" style={{ color: '#dc2626' }}>
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={state === 'submitting' || !name.trim() || !email.trim()}
          className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
        >
          {state === 'submitting' ? 'Sending…' : 'Request to join'}
        </button>
      </form>
    </div>
  )
}

export default function JoinPage() {
  return (
    <Suspense>
      <JoinForm />
    </Suspense>
  )
}
