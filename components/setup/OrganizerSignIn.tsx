'use client'

import { useEffect, useRef, useState } from 'react'
import { goHome } from '@/lib/go-home'
import { useSignIn } from '@/lib/useSignIn'
import { SETUP_UNAVAILABLE } from '@/lib/shared-messages'
import {
  BackLink,
  CopyField,
  ExternalButton,
  NumberedStep,
  ProblemMessage,
  ScreenHeading,
  WizardPage,
  help,
  input,
  label,
  lead,
  muted,
  primaryBtn,
} from './ui'

/** What the server tells the signed-out wizard. Public, so the email is masked. */
export type WaitingForOrganizer = {
  maskedEmail: string
  /** The app's sign-in address, for Supabase's redirect list. */
  callbackUrl: string
  supabaseSettingsUrl: string
}

/** Long enough for a sign-in in another tab to reach this one before offering help. */
const SIGN_IN_GRACE_MS = 1500

const EMAIL_NOT_ALLOWED =
  "Supabase can only send this link to the email address on your Supabase account. If that's a different address, use it in your Vercel project's settings instead of this one, then redeploy."
const LINK_NOT_SENT = 'Something stopped your sign-in link from being sent. Try once more.'

/**
 * The wizard's first two screens (#106), for an organizer who hasn't signed in
 * yet: let Supabase send people back to the app, then sign in. SetupWizard moves
 * on by itself once they're signed in, even if that happened in another tab.
 */
export default function OrganizerSignIn({ waiting, total }: { waiting: WaitingForOrganizer; total: number }) {
  const [screen, setScreen] = useState<'address' | 'form'>('address')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [cameBack, setCameBack] = useState(false)
  const { state, submit, reset, errorMessage } = useSignIn()
  const sent = state === 'sent'
  const busy = saving || state === 'sending'

  // Back on this tab and still signed out: the link may not have worked.
  const graceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    if (!sent) return
    function handleVisibility() {
      clearTimeout(graceTimer.current)
      if (document.visibilityState === 'visible') {
        graceTimer.current = setTimeout(() => setCameBack(true), SIGN_IN_GRACE_MS)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      clearTimeout(graceTimer.current)
    }
  }, [sent])

  function goTo(next: 'address' | 'form') {
    reset()
    setProblem(null)
    setCameBack(false)
    setScreen(next)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setProblem(null)
    setSaving(true)
    try {
      const res = await fetch('/api/setup/organizer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, name }),
      })
      if (res.ok) await submit(email)
      // The organizer has signed in since this page loaded, so there's no setup
      // to open from here. Reloading offers the app's usual sign-in.
      else if (res.status === 409) return goHome()
      else if (res.status === 403) {
        setProblem(
          `That's not the address you entered in Vercel's setup form. Use ${waiting.maskedEmail}. If you made a typo there, change the address in your Vercel project's settings, then redeploy.`,
        )
      } else if (res.status === 503) setProblem(SETUP_UNAVAILABLE.load)
      else setProblem(LINK_NOT_SENT)
    } catch {
      setProblem(LINK_NOT_SENT)
    }
    setSaving(false)
  }

  const signInProblem =
    state === 'error-not-allowed' ? EMAIL_NOT_ALLOWED : state === 'error-other' ? LINK_NOT_SENT : errorMessage
  const shownProblem = problem ?? signInProblem

  if (screen === 'address') {
    return (
      <WizardPage step={1} total={total}>
        <section aria-labelledby="wiz-h" className="space-y-6">
          <div className="space-y-2.5">
            <ScreenHeading key="address">Get ready to sign in</ScreenHeading>
            <p className={lead} style={muted}>
              Instead of passwords, members of your club enter their email and the app sends them a link.
            </p>
            <p className={lead} style={muted}>
              Supabase, where your club&apos;s information is stored, needs your app&apos;s address so that sign-in
              links bring people back here.
            </p>
          </div>
          <ol className="space-y-5">
            <NumberedStep n={1} text="Copy your app's address.">
              <CopyField ariaLabel="Your app's address" value={waiting.callbackUrl} />
            </NumberedStep>
            <NumberedStep n={2} text="Open your Supabase settings in a new tab.">
              <ExternalButton href={waiting.supabaseSettingsUrl}>Open Supabase settings</ExternalButton>
            </NumberedStep>
            <NumberedStep
              n={3}
              text={
                <>
                  Under <strong>Redirect URLs</strong>, select <strong>Add URL</strong>, paste the address, then select{' '}
                  <strong>Save URLs</strong>.
                </>
              }
            />
          </ol>
        </section>
        <button type="button" onClick={() => goTo('form')} className="mt-8" style={primaryBtn}>
          Continue
        </button>
      </WizardPage>
    )
  }

  if (sent) {
    return (
      <WizardPage step={2} total={total}>
        {/* Hidden while the help shows: its own link is the way back. */}
        {!cameBack && <BackLink onClick={() => goTo('form')} />}
        <section aria-labelledby="wiz-h" className="space-y-6">
          <div className="space-y-2.5">
            <ScreenHeading key="sent">Try your sign-in link</ScreenHeading>
            <p className={lead}>
              A sign-in link is on its way to {waiting.maskedEmail}. Open it on this device, in this browser. If Step 1
              worked, the link will open your app with you signed in.
            </p>
          </div>
          <div role="status">
            {cameBack && (
              <p className={`${help} pt-4`} style={muted}>
                If that link didn&apos;t sign you in, Step 1 may not have finished.{' '}
                {/* Padding widens the tap area to 44px without moving the line. */}
                <button
                  type="button"
                  onClick={() => goTo('address')}
                  className="underline font-medium -my-3"
                  style={{ color: 'var(--foreground)', background: 'none', border: 'none', padding: '0.75rem 0' }}
                >
                  Go back to Step 1
                </button>
              </p>
            )}
          </div>
        </section>
      </WizardPage>
    )
  }

  return (
    <WizardPage step={2} total={total}>
      <BackLink onClick={() => goTo('address')} />
      <section aria-labelledby="wiz-h" className="space-y-6">
        <div className="space-y-2.5">
          <ScreenHeading key="form">Sign in as the organizer</ScreenHeading>
          <p className={lead} style={muted}>
            Use {waiting.maskedEmail}, the address you entered in Vercel&apos;s setup form. That&apos;s how the app
            knows you&apos;re the organizer.
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-6" aria-busy={busy}>
          <div className="space-y-1.5">
            <label htmlFor="wiz-email" className={label}>
              Your email
            </label>
            <input
              id="wiz-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-invalid={!!shownProblem}
              aria-describedby={shownProblem ? 'wiz-email-problem' : undefined}
              style={input}
            />
            {shownProblem && (
              <div id="wiz-email-problem">
                <ProblemMessage problem={{ message: shownProblem, signIn: false }} />
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="wiz-organizer-name" className={label}>
              Your name
            </label>
            <input
              id="wiz-organizer-name"
              autoComplete="name"
              required
              maxLength={80}
              value={name}
              onChange={e => setName(e.target.value)}
              aria-describedby="wiz-organizer-name-help"
              style={input}
            />
            <p id="wiz-organizer-name-help" className={help} style={muted}>
              Members of your club will see this name in the app.
            </p>
          </div>
          <button type="submit" disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.6 : 1 }}>
            Send me a sign-in link
          </button>
        </form>
      </section>
    </WizardPage>
  )
}
