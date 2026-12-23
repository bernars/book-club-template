'use client'

import { useState } from 'react'
import type { EmailSetup, TestEmailOutcome } from '@/lib/email-setup'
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
  lead,
  linkStyle,
  muted,
  primaryBtn,
  type Problem,
} from './ui'

export type EmailStep = 'domain' | 'account' | 'resend' | 'key'
const ORDER: EmailStep[] = ['domain', 'account', 'resend', 'key']
/** The first email screen is Step 3, after the two sign-in screens. */
const FIRST_STEP = 3

/** Where someone returning to setup picks up. Null when email is ready. */
export function nextEmailStep(setup: EmailSetup): EmailStep | null {
  if (setup.ready) return null
  if (!setup.domain) return 'domain'
  return setup.keySaved ? 'key' : 'account'
}

export type TestResult = { outcome: TestEmailOutcome; to: string; from: string }

/** Sends a test email, with a newly pasted key or the saved one. */
export async function requestTestEmail(
  apiKey: string | null,
  problemForStatus: (status: number | null) => Problem,
): Promise<{ result: TestResult } | { problem: Problem }> {
  try {
    const res = await fetch('/api/admin/setup/email/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(apiKey ? { apiKey } : {}),
    })
    if (!res.ok) return { problem: problemForStatus(res.status) }
    return { result: (await res.json()) as TestResult }
  } catch {
    return { problem: problemForStatus(null) }
  }
}

export const KEY_PROBLEMS: Partial<Record<TestEmailOutcome, string>> = {
  key_rejected:
    "Resend didn't accept this key, so it wasn't saved. Check that you copied all of it, or create a new one.",
  unreachable:
    "The app couldn't reach Resend, so your key isn't saved and no test email was sent. Your key is still in the box, so try again in a few minutes.",
  refused:
    "Resend didn't accept your test email, so your key isn't saved. Your key is still in the box, so you can try again.",
  daily_limit: "Your key isn't saved, because your club has reached Resend's daily limit. Try again tomorrow.",
}

/**
 * The wizard's email screens (#106): buy a domain, create a Resend account, add
 * the domain there, then connect the app with a key and a test email. Each one
 * sends the organizer to one outside service at most.
 */
export default function EmailSteps({
  step,
  setup,
  total,
  onStep,
  onSetup,
  onDone,
  problemForStatus,
}: {
  step: EmailStep
  setup: EmailSetup
  total: number
  onStep: (step: EmailStep) => void
  onSetup: (setup: EmailSetup) => void
  onDone: () => void
  /** The message for a failed save, by its status. Null means no response. */
  problemForStatus: (status: number | null) => Problem
}) {
  const [domain, setDomain] = useState(setup.domain ?? '')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  // The key screen has three views. A saved key that hasn't worked yet opens on
  // "not confirmed", since there's nothing left to paste.
  const [keyView, setKeyView] = useState<'form' | 'waiting' | 'sent'>(setup.keySaved ? 'waiting' : 'form')
  const [sentTo, setSentTo] = useState<{ to: string; from: string } | null>(null)

  function goTo(next: EmailStep) {
    setProblem(null)
    if (next === 'key') setKeyView(setup.keySaved ? 'waiting' : 'form')
    onStep(next)
  }

  function goBack() {
    setProblem(null)
    // From "not confirmed", Back opens the key box, in case the key is the problem.
    if (step === 'key' && keyView === 'waiting') return setKeyView('form')
    goTo(ORDER[ORDER.indexOf(step) - 1])
  }

  async function saveDomain(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      const res = await fetch('/api/admin/setup/email', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain }),
      })
      if (res.ok) {
        const saved = (await res.json()) as EmailSetup
        setDomain(saved.domain ?? domain)
        onSetup(saved)
        onStep('account')
      } else if (res.status === 400) {
        setProblem({ message: 'Enter only the domain, like example.com.', signIn: false })
      } else setProblem(problemForStatus(res.status))
    } catch {
      setProblem(problemForStatus(null))
    }
    setBusy(false)
  }

  async function sendTest(pasted: string | null) {
    setBusy(true)
    setProblem(null)
    const answer = await requestTestEmail(pasted, problemForStatus)
    setBusy(false)
    if ('problem' in answer) return setProblem(answer.problem)

    const { outcome, to, from } = answer.result
    if (outcome === 'sent') {
      setApiKey('')
      setSentTo({ to, from })
      setKeyView('sent')
      onSetup({ ...setup, keySaved: true, ready: true })
    } else if (outcome === 'domain_not_ready') {
      setApiKey('')
      setKeyView('waiting')
      onSetup({ ...setup, keySaved: true })
    } else if (pasted) {
      setProblem({ message: KEY_PROBLEMS[outcome]!, signIn: false })
    } else if (outcome === 'key_rejected') {
      // The saved key has stopped working, so open the box to replace it.
      setKeyView('form')
      setProblem({ message: 'Resend no longer accepts your saved key. Create a new one, then paste it here.', signIn: false })
    } else {
      setProblem({ message: SAVED_KEY_PROBLEMS[outcome]!, signIn: false })
    }
  }

  const number = FIRST_STEP + ORDER.indexOf(step)
  const problemMessage = problem && <ProblemMessage problem={problem} />
  const continueTo = (next: EmailStep) => (
    <button type="button" onClick={() => goTo(next)} className="mt-8" style={primaryBtn}>
      Continue
    </button>
  )

  if (step === 'domain') {
    return (
      <WizardPage step={number} total={total}>
        {/* No Back: the screens before this one are for signing in, which is done. */}
        <form onSubmit={saveDomain} noValidate aria-busy={busy}>
          <section aria-labelledby="wiz-h" className="space-y-6">
            <div className="space-y-2.5">
              <ScreenHeading key="domain">Get a domain for your club&apos;s emails</ScreenHeading>
              <p className={lead} style={muted}>
                A domain is a web address, like example.com. Your club&apos;s sign-in links and meeting reminders
                will come from it. Many domains cost $10 to $20 a year.
              </p>
            </div>
            <ol className="space-y-5">
              <NumberedStep n={1} text="In Vercel, buy a domain.">
                <p className={help}>
                  When your domain purchase in Vercel is done, you don&apos;t need to do anything else in Vercel. Come
                  back here for the next step.
                </p>
                <ExternalButton href="https://vercel.com/domains">Find a domain</ExternalButton>
              </NumberedStep>
              <NumberedStep n={2} text="Enter the domain you bought.">
                <input
                  aria-label="The domain you bought"
                  value={domain}
                  onChange={e => setDomain(e.target.value)}
                  placeholder="example.com"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={!!problem}
                  aria-describedby={problem ? 'wiz-domain-problem' : undefined}
                  style={input}
                />
                <div id="wiz-domain-problem">{problemMessage}</div>
              </NumberedStep>
            </ol>
          </section>
          <button type="submit" disabled={busy} className="mt-8" style={{ ...primaryBtn, opacity: busy ? 0.6 : 1 }}>
            Continue
          </button>
        </form>
      </WizardPage>
    )
  }

  if (step === 'account') {
    return (
      <WizardPage step={number} total={total}>
        <BackLink onClick={goBack} />
        <section aria-labelledby="wiz-h" className="space-y-6">
          <div className="space-y-2.5">
            <ScreenHeading key="account">Create a Resend account</ScreenHeading>
            <p className={lead} style={muted}>
              Resend is the service that will deliver your club&apos;s emails. Its free plan covers up to 100 emails a
              day.
            </p>
          </div>
          <p className={help}>When your account is ready, come back here for the next step.</p>
          <ExternalButton href="https://resend.com/signup">Open Resend</ExternalButton>
        </section>
        {continueTo('resend')}
      </WizardPage>
    )
  }

  if (step === 'resend') {
    return (
      <WizardPage step={number} total={total}>
        <BackLink onClick={goBack} />
        <section aria-labelledby="wiz-h" className="space-y-6">
          <ScreenHeading key="resend">Set up your domain to send email</ScreenHeading>
          <ol className="space-y-5">
            <NumberedStep n={1} text="Copy your domain.">
              <CopyField ariaLabel="Your domain" value={setup.domain ?? ''} />
            </NumberedStep>
            <NumberedStep n={2} text="In Resend, go to your domains.">
              <ExternalButton href="https://resend.com/domains">Open Resend domains</ExternalButton>
            </NumberedStep>
            <NumberedStep
              n={3}
              text={
                <>
                  On the Domains page, select <strong>Add domain</strong>, and paste your domain.
                </>
              }
            />
            <NumberedStep
              n={4}
              text={
                <>
                  After you add your domain, select <strong>Auto configure</strong>. When Vercel asks to connect Resend,
                  select <strong>Allow</strong>.
                </>
              }
            />
          </ol>
          <p className={help} style={muted}>
            Before your app can send email from your domain, Resend has to confirm that the domain is yours. That usually
            takes a few minutes, and you can continue while it does.
          </p>
        </section>
        {continueTo('key')}
      </WizardPage>
    )
  }

  if (keyView === 'sent') {
    return (
      <WizardPage step={number} total={total}>
        <section aria-labelledby="wiz-h" className="space-y-6">
          <div className="space-y-2.5">
            <ScreenHeading key="sent">Look for your test email</ScreenHeading>
            <p className={lead}>
              A test email is on its way to {sentTo?.to} from {sentTo?.from}. When it arrives, your app is ready to send
              your club&apos;s emails.
            </p>
          </div>
          <button type="button" onClick={onDone} style={primaryBtn}>
            Continue
          </button>
          <p className={`${help} pt-4`} style={muted}>
            If it&apos;s not in your inbox after a few minutes, check your spam folder.
          </p>
        </section>
      </WizardPage>
    )
  }

  if (keyView === 'waiting') {
    return (
      <WizardPage step={number} total={total}>
        <BackLink onClick={goBack} />
        <section aria-labelledby="wiz-h" className="space-y-6">
          <div className="space-y-2.5">
            <ScreenHeading key="waiting">Resend hasn&apos;t confirmed your domain yet</ScreenHeading>
            <p className={lead}>
              Your key is saved, but your test email wasn&apos;t sent. Your app can&apos;t send email from {setup.domain}{' '}
              until Resend confirms that the domain is yours. That usually takes a few minutes.
            </p>
          </div>
          {problemMessage}
          <div className="flex items-center flex-wrap gap-x-5 gap-y-2">
            <button
              type="button"
              onClick={() => sendTest(null)}
              disabled={busy}
              aria-busy={busy}
              style={{ ...primaryBtn, opacity: busy ? 0.6 : 1 }}
            >
              Try the test email again
            </button>
            <button
              type="button"
              onClick={onDone}
              disabled={busy}
              className="text-sm font-medium underline"
              style={linkStyle}
            >
              Continue and test later
            </button>
          </div>
          <p className={`${help} pt-4`} style={muted}>
            You&apos;ll need a working test email before you can invite members.
          </p>
        </section>
      </WizardPage>
    )
  }

  return (
    <WizardPage step={number} total={total}>
      <BackLink onClick={goBack} />
      <section aria-labelledby="wiz-h" className="space-y-6">
        <div className="space-y-2.5">
          <ScreenHeading key="form">Connect your app to Resend</ScreenHeading>
          <p className={lead} style={muted}>
            Your app needs a key to send email through your Resend account. A key works like a password, so don&apos;t
            share it.
          </p>
        </div>
        <form
          onSubmit={e => {
            e.preventDefault()
            if (apiKey.trim()) sendTest(apiKey.trim())
          }}
          className="space-y-6"
          aria-busy={busy}
        >
          <ol className="space-y-5">
            <NumberedStep n={1} text="In Resend, go to your API keys.">
              <ExternalButton href="https://resend.com/api-keys">Open Resend API keys</ExternalButton>
            </NumberedStep>
            <NumberedStep
              n={2}
              text={
                <>
                  On the API Keys page, select <strong>Create API Key</strong>. Name it after your club, like
                  “Brookside Books”, and choose <strong>Sending access</strong> as the permission.
                </>
              }
            />
            <NumberedStep
              n={3}
              text="When your key is created, copy it and come back here. Resend will only show the key once. If you lose it, you can create a new one."
            />
            <NumberedStep n={4} text="Paste the key you copied here:">
              <input
                aria-label="Your Resend key"
                required
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
                placeholder="re_…"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={!!problem}
                aria-describedby={problem ? 'wiz-key-problem' : undefined}
                style={{ ...input, fontFamily: 'ui-monospace, monospace' }}
              />
              <div id="wiz-key-problem">{problemMessage}</div>
            </NumberedStep>
          </ol>
          <button type="submit" disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.6 : 1 }}>
            Send me a test email
          </button>
        </form>
      </section>
    </WizardPage>
  )
}

/** When the key is already saved, so the messages about the key box don't fit. */
export const SAVED_KEY_PROBLEMS: Partial<Record<TestEmailOutcome, string>> = {
  key_rejected:
    'Resend no longer accepts your saved key, so your test email wasn’t sent. Go back to Step 6 to enter a new one.',
  unreachable: "The app couldn't reach Resend, so your test email wasn't sent. Try again in a few minutes.",
  refused: "Resend didn't accept your test email, so it wasn't sent. You can try again.",
  daily_limit: "Your test email wasn't sent, because your club has reached Resend's daily limit. Try again tomorrow.",
}
