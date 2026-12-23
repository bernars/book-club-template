'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import type { TestEmail } from '@/lib/useTestEmail'
import { KEY_PROBLEMS, SAVED_KEY_PROBLEMS } from './setup/EmailSteps'
import { ExternalButton, input } from './setup/ui'

const error = { color: '#dc2626' }
/** How to replace a key that's kept in Vercel, which the app can't change. */
export function KeyInVercel() {
  return (
    <p className="text-sm">
      Your club&apos;s key is kept in Vercel, so replace it there. In your Vercel project&apos;s environment variables,
      put a new Resend key in RESEND_API_KEY, then redeploy.
    </p>
  )
}

/** A box for a new Resend key, which is saved only if Resend accepts it. */
function ReplaceKey({ test }: { test: TestEmail }) {
  const [apiKey, setApiKey] = useState('')
  const id = useId()
  const sending = test.state.status === 'sending'
  return (
    <form
      className="space-y-3"
      onSubmit={e => {
        e.preventDefault()
        if (apiKey.trim()) test.sendWithKey(apiKey.trim())
      }}
    >
      <p className="text-sm">
        A key works like a password that lets your app send email. In Resend, create a new key with <strong>Sending access</strong>, then paste it here.
      </p>
      <ExternalButton href="https://resend.com/api-keys">Open Resend API keys</ExternalButton>
      <div className="space-y-1">
        <label htmlFor={id} className="text-sm font-medium block">
          New Resend key
        </label>
        <input
          id={id}
          required
          value={apiKey}
          onChange={e => setApiKey(e.target.value)}
          placeholder="re_…"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          style={{ ...input, fontFamily: 'ui-monospace, monospace' }}
        />
      </div>
      <button
        type="submit"
        disabled={sending}
        className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
      >
        {sending ? 'Sending…' : 'Save and send a test'}
      </button>
    </form>
  )
}

/**
 * What happened to a test email sent from Admin, and how to fix it if it didn't
 * go out. `askForKey` shows the key box before any test, for a key already known
 * to be rejected.
 */
export default function TestEmailResult({ test, askForKey = false }: { test: TestEmail; askForKey?: boolean }) {
  const { state } = test
  return (
    <>
      {state.status === 'sent' && (
        <p className="text-sm" role="status" style={{ color: '#16a34a' }}>
          Test email sent to {state.to}. Check your inbox.
        </p>
      )}
      {state.status === 'failed' && <Failure state={state} />}
      {(test.askingForKey || askForKey) && <ReplaceKey test={test} />}
    </>
  )
}

function Failure({ state }: { state: Extract<TestEmail['state'], { status: 'failed' }> }) {
  const { reason, domain, keyInVercel, pastedKey } = state
  let message: string
  let fix: React.ReactNode = null

  if (reason === 'domain_not_ready') {
    message = `Your test email wasn't sent, because Resend hasn't confirmed that ${domain ?? 'your domain'} is yours. In Resend, go to your domains to see what's missing.`
    fix = <ExternalButton href="https://resend.com/domains">Open Resend domains</ExternalButton>
  } else if (reason === 'not_set_up') {
    message = "Email isn't set up yet, so your test email wasn't sent. Go to setup to finish it."
    fix = (
      <Link href="/setup" className="inline-flex items-center text-sm underline" style={{ color: 'var(--accent)', minHeight: '44px' }}>
        Open setup
      </Link>
    )
  } else if (reason === 'no_address') {
    message = 'RESEND_ADMIN_EMAIL is not set. Add it to your environment variables.'
  } else if (reason === 'other') {
    message = "Your test email wasn't sent."
  } else if (pastedKey) {
    message = KEY_PROBLEMS[reason]!
  } else if (reason === 'key_rejected') {
    message = "Resend no longer accepts your saved key, so your test email wasn't sent."
    if (keyInVercel) fix = <KeyInVercel />
  } else if (reason === 'refused') {
    message = "Resend didn't accept your test email, so it wasn't sent. In Resend, go to your logs to look for the reason."
    fix = <ExternalButton href="https://resend.com/logs">Open Resend logs</ExternalButton>
  } else {
    message = SAVED_KEY_PROBLEMS[reason]!
  }

  return (
    <div className="space-y-3">
      <p className="text-sm" role="alert" style={error}>
        {message}
      </p>
      {fix}
    </div>
  )
}
