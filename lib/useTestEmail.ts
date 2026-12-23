import { useState } from 'react'
import type { TestEmailOutcome } from './email-setup'

export type TestEmailFailure = Exclude<TestEmailOutcome, 'sent'> | 'not_set_up' | 'no_address' | 'other'

export type TestEmailState =
  | { status: 'idle' | 'sending' }
  | { status: 'sent'; to: string; testedAt: string }
  /** `pastedKey`: the test used a newly pasted key, not the saved one. */
  | { status: 'failed'; reason: TestEmailFailure; domain: string | null; keyInVercel: boolean; pastedKey: boolean }

export type TestEmail = ReturnType<typeof useTestEmail>

/** Sends a test email from Admin. Used by the Email tab and the Email setup check. */
export function useTestEmail() {
  const [state, setState] = useState<TestEmailState>({ status: 'idle' })
  // Stays on while a pasted key is being tried, so what was typed isn't lost.
  const [askingForKey, setAskingForKey] = useState(false)
  const [keySaved, setKeySaved] = useState(false)

  function fail(reason: TestEmailFailure, pastedKey: boolean, domain: string | null = null, keyInVercel = false) {
    // A pasted key is saved once Resend accepts it, even while the domain is unconfirmed.
    const saved = pastedKey && reason === 'domain_not_ready'
    if (saved) setKeySaved(true)
    setAskingForKey(pastedKey ? !saved : reason === 'key_rejected' && !keyInVercel)
    setState({ status: 'failed', reason, domain, keyInVercel, pastedKey })
  }

  function succeed(to: string, testedAt: string) {
    setAskingForKey(false)
    setState({ status: 'sent', to, testedAt })
  }

  /** Tests the saved key. */
  async function send() {
    setAskingForKey(false)
    setState({ status: 'sending' })
    try {
      const res = await fetch('/api/test-email', { method: 'POST' })
      const body = await res.json()
      if (res.ok) succeed(body.to, body.testedAt)
      else fail(body.reason ?? 'other', false, body.domain, body.keyInVercel)
    } catch {
      fail('other', false)
    }
  }

  /** Tests a pasted key, and saves it if Resend accepts it. */
  async function sendWithKey(apiKey: string) {
    setAskingForKey(true)
    setState({ status: 'sending' })
    try {
      const res = await fetch('/api/admin/setup/email/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey }),
      })
      const body = await res.json()
      if (!res.ok) fail('other', true)
      else if (body.outcome === 'sent') succeed(body.to, new Date().toISOString())
      else fail(body.outcome, true, body.from?.split('@')[1] ?? null)
    } catch {
      fail('other', true)
    }
  }

  return { state, askingForKey, keySaved, send, sendWithKey }
}
