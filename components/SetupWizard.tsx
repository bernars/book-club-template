'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ClubSettings } from '@/lib/types'
import { useMember } from '@/lib/MemberContext'
import ScheduleEditor from './ScheduleEditor'
import TimeZonePicker from './TimeZonePicker'
import { browserTimeZone } from '@/lib/time-zones'
import { CatalogSearchLink } from './LibrarySearchLinks'
import { markSetupShownThisVisit, clearSetupShownThisVisit } from './SetupRedirect'
import { goHome } from '@/lib/go-home'
import { SETUP_SIGNED_OUT, SETUP_UNAVAILABLE } from '@/lib/shared-messages'
import type { EmailSetup } from '@/lib/email-setup'
import EmailSteps, { SAVED_KEY_PROBLEMS, nextEmailStep, requestTestEmail, type EmailStep } from './setup/EmailSteps'
import OrganizerSignIn, { type WaitingForOrganizer } from './setup/OrganizerSignIn'
import {
  BackLink,
  CopyField,
  ProblemMessage,
  ScreenHeading,
  WizardPage,
  errorStyle,
  help,
  input,
  label,
  lead,
  linkStyle,
  primaryBtn,
  type Problem,
} from './setup/ui'

/**
 * The first-run setup wizard (#216, #106). Full screen; the layout hides the
 * app's navigation and banners on /setup (HideOnSetup).
 *
 * A new club has ten steps:
 *   1-2   OrganizerSignIn: get Supabase ready, then sign in as the organizer
 *   3-6   EmailSteps: a domain, a Resend account, and a test email
 *   7-10  here: name, meeting schedule, library (optional), and invite link
 * A club whose email is set up in Vercel only needs the last four.
 *
 * Each Continue saves, so leaving partway keeps what was entered and reopening
 * fills it back in. Finish creates the meetings and records setup as finished
 * (POST /api/admin/setup/complete).
 */

const CLUB_STEPS = 4
const CONNECTION_STEPS = 6
const SCHEDULE_STEP = 1
const INVITE_STEP = 3
const FINISHED = CLUB_STEPS

// Each failure has two more versions. The server answers 401 when it can't
// confirm an admin is signed in (usually an expired sign-in), where reloading or
// retrying won't help; those come with a "Go to sign in" link. It answers 503
// when it can't reach the database (usually a paused Supabase project), which
// only the organizer can fix (#222).
const LOAD_ERROR =
  "Your book club's settings couldn't be loaded, so setup can't start yet. Reload the page to try again."
const SIGNIN_LOAD = SETUP_SIGNED_OUT.load
const SAVE_ERROR =
  "Your answers on this step aren't saved yet, but they're still here. Check your connection, then try again."
const SIGNIN_SAVE = SETUP_SIGNED_OUT.save
const FINISH_ERROR = "Setup isn't finished yet. Everything you entered is saved, so you can select Finish again."
const SIGNIN_FINISH = SETUP_SIGNED_OUT.finish
const UNAVAILABLE_LOAD = SETUP_UNAVAILABLE.load
const UNAVAILABLE_SAVE = SETUP_UNAVAILABLE.save
const UNAVAILABLE_FINISH = SETUP_UNAVAILABLE.finish
const INVITE_ERROR =
  "Your invite link couldn't be loaded here. You can finish setup without it and find it later in Admin Settings, on the Members tab."

/** A failure to show. A sign-in failure also clears "shown this visit", so
 *  after signing in again the redirect brings the admin back to setup. */
function problem(message: string, signIn: boolean): Problem {
  if (signIn) clearSetupShownThisVisit()
  return { message, signIn }
}

/** The failure to show for a non-ok response, by its status. */
function problemFor(
  status: number,
  messages: { signIn: string; unavailable: string; other: string }
): Problem {
  if (status === 401) return problem(messages.signIn, true)
  if (status === 503) return problem(messages.unavailable, false)
  return problem(messages.other, false)
}

const TEST_NOT_SENT = "Your test email wasn't sent. Check your connection, then try again."

const LOAD_MESSAGES = { signIn: SIGNIN_LOAD, unavailable: UNAVAILABLE_LOAD, other: LOAD_ERROR }
const SAVE_MESSAGES = { signIn: SIGNIN_SAVE, unavailable: UNAVAILABLE_SAVE, other: SAVE_ERROR }
const FINISH_MESSAGES = { signIn: SIGNIN_FINISH, unavailable: UNAVAILABLE_FINISH, other: FINISH_ERROR }

const saveProblem = (status: number | null) =>
  status === null ? problem(SAVE_ERROR, false) : problemFor(status, SAVE_MESSAGES)

/** `waiting` is set while the club has no organizer yet, which opens the wizard to someone signed out. */
export default function SetupWizard({ waiting = null }: { waiting?: WaitingForOrganizer | null }) {
  const router = useRouter()
  const { isAdmin, isLoadingAuth, identityUnavailable } = useMember()
  const [settings, setSettings] = useState<ClubSettings | null>(null)
  const [loadError, setLoadError] = useState<Problem | null>(null)
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Problem | null>(null)
  const [inviteCode, setInviteCode] = useState<string | null>(null)
  const [inviteError, setInviteError] = useState(false)
  const [emailSetup, setEmailSetup] = useState<EmailSetup | null>(null)
  const [emailStep, setEmailStep] = useState<EmailStep | null>(null)
  const [testSentTo, setTestSentTo] = useState<string | null>(null)
  const [testFailure, setTestFailure] = useState<string | null>(null)

  // Setup is admin-only; anyone else goes home, unless the club is still waiting
  // for its organizer to sign in. During an outage nobody's admin
  // status can be read, so stay and let the load below say why (#229). The
  // settings API still checks admin on the server.
  useEffect(() => {
    if (!isLoadingAuth && !isAdmin && !identityUnavailable && !waiting) router.replace('/')
  }, [isLoadingAuth, isAdmin, identityUnavailable, waiting, router])

  // Load saved settings, so a returning organizer sees their earlier answers.
  useEffect(() => {
    if (isLoadingAuth || (!isAdmin && !identityUnavailable)) return
    let cancelled = false
    Promise.all([fetch('/api/admin/settings'), fetch('/api/admin/setup/email')])
      .then(async ([settingsRes, emailRes]) => {
        if (cancelled) return
        const failed = [settingsRes, emailRes].find(res => !res.ok)
        if (failed) {
          setLoadError(problemFor(failed.status, LOAD_MESSAGES))
          return
        }
        const email = (await emailRes.json()) as EmailSetup
        const loadedSettings = (await settingsRes.json()) as ClubSettings
        if (cancelled) return
        setEmailSetup(email)
        setEmailStep(nextEmailStep(email))
        // Suggest the organizer's own time zone until one is saved.
        setSettings({ ...loadedSettings, time_zone: loadedSettings.time_zone ?? browserTimeZone() })
        // Counts as shown only once it actually loads (including a direct
        // visit), so finishing later doesn't bounce the organizer back here.
        markSetupShownThisVisit()
      })
      .catch(() => {
        if (!cancelled) setLoadError(problem(LOAD_ERROR, false))
      })
    return () => {
      cancelled = true
    }
  }, [isLoadingAuth, isAdmin, identityUnavailable])

  // The invite link's code lives in the settings row, which earlier steps have
  // saved by the time the organizer reaches the invite step.
  useEffect(() => {
    if (step < INVITE_STEP || !emailSetup?.ready || inviteCode || inviteError) return
    let cancelled = false
    fetch('/api/admin/join-code')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('join code failed'))))
      .then((data: { code: string | null }) => {
        if (cancelled) return
        if (data.code) setInviteCode(data.code)
        else setInviteError(true)
      })
      .catch(() => {
        if (!cancelled) setInviteError(true)
      })
    return () => {
      cancelled = true
    }
  }, [step, emailSetup?.ready, inviteCode, inviteError])

  function patch(changes: Partial<ClubSettings>) {
    setSettings(prev => (prev ? { ...prev, ...changes } : prev))
    setError(null)
  }

  /** Save the answers so far. Returns null on success, or what went wrong. */
  async function save(): Promise<Problem | null> {
    if (!settings) return problem(SAVE_ERROR, false)
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      })
      if (!res.ok) return problemFor(res.status, SAVE_MESSAGES)
      setSettings({ ...settings, ...(await res.json()) })
      return null
    } catch {
      return problem(SAVE_ERROR, false)
    }
  }

  async function handleContinue() {
    setBusy(true)
    setError(null)
    if (step === INVITE_STEP) {
      // Disabled while in flight, so two Finish requests can't race meeting creation.
      try {
        const res = await fetch('/api/admin/setup/complete', { method: 'POST' })
        if (res.ok) setStep(FINISHED)
        else setError(problemFor(res.status, FINISH_MESSAGES))
      } catch {
        setError(problem(FINISH_ERROR, false))
      }
    } else {
      const failure = await save()
      if (failure) setError(failure)
      else setStep(step + 1)
    }
    setBusy(false)
  }

  async function handleSaveAndLeave() {
    // The invite step has nothing of its own to save.
    if (step === INVITE_STEP) return goHome()
    setBusy(true)
    setError(null)
    const failure = await save()
    if (!failure) return goHome()
    setError(failure)
    setBusy(false)
  }

  /** The invite step's own test, for an organizer who put it off on Step 6. */
  async function handleTestEmail() {
    setBusy(true)
    setError(null)
    setTestFailure(null)
    const answer = await requestTestEmail(null, status =>
      status === null || (status !== 401 && status !== 503) ? problem(TEST_NOT_SENT, false) : saveProblem(status),
    )
    setBusy(false)
    if ('problem' in answer) return setError(answer.problem)
    const { outcome, to } = answer.result
    if (outcome === 'sent') {
      setTestSentTo(to)
      setEmailSetup(prev => (prev ? { ...prev, ready: true } : prev))
    } else if (outcome === 'domain_not_ready') {
      setTestFailure(
        `Your test email wasn't sent, because Resend hasn't confirmed yet that ${emailSetup?.domain} is yours. That usually takes a few minutes.`,
      )
    } else {
      setTestFailure(SAVED_KEY_PROBLEMS[outcome]!)
    }
  }

  if (loadError) {
    return (
      <div className="w-full max-w-md mx-auto px-5 py-10">
        <ProblemMessage problem={loadError} />
      </div>
    )
  }

  if (waiting && !isLoadingAuth && !isAdmin && !identityUnavailable) {
    return <OrganizerSignIn waiting={waiting} total={CONNECTION_STEPS + CLUB_STEPS} />
  }

  if (!settings || !emailSetup) {
    return (
      <div className="w-full max-w-md mx-auto px-5 py-10">
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Loading…
        </p>
      </div>
    )
  }

  const stepsBefore = emailSetup.setUpInVercel ? 0 : CONNECTION_STEPS
  const total = stepsBefore + CLUB_STEPS

  if (emailStep) {
    return (
      <EmailSteps
        step={emailStep}
        setup={emailSetup}
        total={total}
        onStep={setEmailStep}
        onSetup={setEmailSetup}
        onDone={() => setEmailStep(null)}
        problemForStatus={saveProblem}
      />
    )
  }

  // Only when the browser didn't suggest one.
  const needsTimeZone = step === SCHEDULE_STEP && !settings.time_zone
  const inviteLocked = step === INVITE_STEP && !emailSetup.ready
  // Once a test email has gone out, there's nothing left to do on the email screens.
  const canGoBack = step > 0 || !emailSetup.ready
  const displayName = settings.club_name?.trim() || 'Book Club'
  const inviteLink =
    inviteCode && typeof window !== 'undefined' ? `${window.location.origin}/join?c=${inviteCode}` : ''
  const isFinish = step === FINISHED

  const inviteField = (id: string) =>
    inviteError ? (
      <p role="alert" className="text-sm leading-relaxed" style={errorStyle}>
        {INVITE_ERROR}
      </p>
    ) : (
      <div className="space-y-2">
        <label htmlFor={id} className={label}>
          Your invite link
        </label>
        <CopyField id={id} value={inviteLink} />
      </div>
    )

  return (
    <WizardPage step={isFinish ? null : stepsBefore + step + 1} total={total}>
        {!isFinish && canGoBack && (
          <BackLink
            onClick={() => {
              setError(null)
              setTestFailure(null)
              if (step > 0) setStep(step - 1)
              else setEmailStep('key')
            }}
          />
        )}

        {step === 0 && (
          <section aria-labelledby="wiz-h" className="space-y-6">
            <ScreenHeading>
              What do you call your book club?
            </ScreenHeading>
            <div className="space-y-1.5">
              <label htmlFor="wiz-name" className="sr-only">
                Book club name
              </label>
              <input
                id="wiz-name"
                value={settings.club_name ?? ''}
                onChange={e => patch({ club_name: e.target.value })}
                placeholder="Book Club"
                style={input}
              />
              <p className={help} style={{ color: 'var(--muted)' }}>
                This name will appear across the app and in emails. You can change it anytime in Admin
                Settings.
              </p>
            </div>
          </section>
        )}

        {step === SCHEDULE_STEP && (
          <section aria-labelledby="wiz-h" className="space-y-6">
            <div className="space-y-2.5">
              <ScreenHeading>
                When does {displayName} meet?
              </ScreenHeading>
              <p className={lead} style={{ color: 'var(--muted)' }}>
                Your upcoming meeting notifications will be sent according to the cadence you set here.
              </p>
            </div>
            <ScheduleEditor
              value={settings}
              onChange={patch}
              showRunway={false}
              previewLabel="Your upcoming meetings"
              previewCount={3}
              textClassName="text-[1.05rem]"
            />
            <div className="space-y-1.5">
              <TimeZonePicker
                value={settings.time_zone}
                onChange={zone => patch({ time_zone: zone })}
                noteId="wiz-time-zone-note"
                textClassName="text-[1.05rem]"
              />
              <p id="wiz-time-zone-note" className={help} style={{ color: 'var(--muted)' }}>
                {settings.time_zone && settings.time_zone === browserTimeZone() && (
                  <>Your browser suggested this one. </>
                )}
                The app will use it to tell when it&apos;s the day of a meeting, and when a meeting is
                over. You can change it anytime in Admin Settings.
              </p>
            </div>
          </section>
        )}

        {step === 2 && (
          <section aria-labelledby="wiz-h" className="space-y-6">
            <div className="space-y-2.5">
              <span
                className="inline-block text-[0.7rem] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full"
                style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border)', color: 'var(--muted)' }}
              >
                Optional
              </span>
              <ScreenHeading>
                Specify your library
              </ScreenHeading>
              <p className={lead} style={{ color: 'var(--muted)' }}>
                Add your book club&apos;s local library system so books in the app and in emails have a link
                for members to place a hold.
              </p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="wiz-library" className={label}>
                Library name
              </label>
              <input
                id="wiz-library"
                value={settings.library_name ?? ''}
                onChange={e => patch({ library_name: e.target.value })}
                placeholder="Seattle Public Library"
                style={input}
              />
            </div>
            <CatalogSearchLink
              value={settings.library_search_url}
              onUse={template => patch({ library_search_url: template })}
            />
          </section>
        )}

        {step === INVITE_STEP && (
          <section aria-labelledby="wiz-h" className="space-y-6">
            <div className="space-y-2.5">
              <ScreenHeading>
                Invite people to the app
              </ScreenHeading>
              <p className={lead} style={{ color: 'var(--muted)' }}>
                {inviteLocked
                  ? 'Members sign in with a link your app emails them. Before you invite anyone, send yourself a test email to make sure those links will arrive.'
                  : "Share this link so members of your club can add themselves to the app. You'll approve each join request in Admin Settings for security."}
              </p>
            </div>
            <div role="status" className={testFailure || testSentTo ? help : 'sr-only'}>
              {testFailure ??
                (testSentTo && `Your test email is on its way to ${testSentTo}. When it arrives, you're ready to invite people.`)}
            </div>
            {!inviteLocked && inviteField('wiz-invite')}
          </section>
        )}

        {!isFinish && (
          <>
            {error && <ProblemMessage problem={error} className="mt-6" />}
            <div className="flex items-center flex-wrap gap-x-5 gap-y-2 mt-8">
              <button
                type="button"
                onClick={inviteLocked ? handleTestEmail : handleContinue}
                disabled={busy || needsTimeZone}
                aria-busy={busy}
                style={{ ...primaryBtn, opacity: busy || needsTimeZone ? 0.6 : 1 }}
              >
                {inviteLocked
                  ? testFailure
                    ? 'Try the test email again'
                    : 'Send me a test email'
                  : step === INVITE_STEP
                    ? 'Finish'
                    : 'Continue'}
              </button>
              <button
                type="button"
                onClick={handleSaveAndLeave}
                disabled={busy}
                className="text-sm font-medium underline"
                style={linkStyle}
              >
                Save and come back later
              </button>
            </div>
          </>
        )}

        {isFinish && (
          <section aria-labelledby="wiz-h" className="space-y-5 text-center pt-10">
            <div className="text-5xl" aria-hidden="true">
              🎉
            </div>
            <ScreenHeading>
              {displayName} is ready
            </ScreenHeading>
            <p className={lead} style={{ color: 'var(--muted)' }}>
              Your meetings are scheduled, and your invite link is ready to share. New requests to join will
              appear in the admin panel for you to approve.
            </p>
            <div className="text-left pt-1">{inviteField('wiz-invite-done')}</div>
            <div className="pt-2">
              <button type="button" onClick={goHome} style={primaryBtn}>
                Go to your book club
              </button>
            </div>
          </section>
        )}
    </WizardPage>
  )
}
