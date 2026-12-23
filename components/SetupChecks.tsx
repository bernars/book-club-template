'use client'

import { useCallback, useEffect, useState } from 'react'
import { format, formatDistanceToNow, isSameYear } from 'date-fns'
import { supabaseDashboardUrl } from '@/lib/supabase-dashboard'
import { useTestEmail } from '@/lib/useTestEmail'
import DatabaseUpdateSteps from './DatabaseUpdateSteps'
import TestEmailResult, { KeyInVercel } from './TestEmailResult'
import type { CronCheck, CronChecks, DatabaseCheck, EmailCheck, SetupCheckResult } from '@/lib/setup-checks'

/**
 * The Setup checks tab (#105): a read-only health dashboard for a deployment.
 * It runs automatically on open, sending nothing unless someone selects the test
 * email button, and reports the database connection, email configuration, and whether the daily
 * scheduled jobs are actually running.
 */

type Status = 'ok' | 'warn' | 'fail'
type Row = { status: Status; title: string; hint?: string; link?: { href: string; label: string } }

const card = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: '0.75rem',
}

const SYMBOL: Record<Status, string> = { ok: '✓', warn: '⚠', fail: '✗' }
const COLOR: Record<Status, string> = { ok: '#16a34a', warn: '#d97706', fail: '#dc2626' }
const SR_LABEL: Record<Status, string> = { ok: 'Passed', warn: 'Warning', fail: 'Failed' }

const CRON_LABELS: Record<CronCheck['job'], string> = {
  reminders: 'Meeting reminders',
  vote_cron: 'Book votes',
}

// The app doesn't know its project's address in Vercel, so this opens the list.
const VERCEL = { href: 'https://vercel.com/dashboard', label: 'Open Vercel' }
const RESEND_DOMAINS = { href: 'https://resend.com/domains', label: 'Open Resend domains' }

// ── Result → row copy ─────────────────────────────────────────────────────────

function databaseRow(db: DatabaseCheck): Row {
  switch (db.status) {
    case 'ok':
      return { status: 'ok', title: 'Your app can get to your club’s information, and everything it needs is there.' }
    case 'unreachable':
      return {
        status: 'fail',
        title: 'Your app can’t get to your club’s information.',
        hint: 'Your Supabase project may be paused. Open Supabase to check, and resume the project if it is. Then come back here and select Check again.',
        link: { href: supabaseDashboardUrl(), label: 'Open Supabase' },
      }
    case 'incomplete': {
      // Missing updates explain most missing tables and columns, so fix those
      // first. Anything still missing shows up on the next run.
      if (db.updateSql) {
        return { status: 'fail', title: 'There’s one more step to finish updating your app.' }
      }
      const missing = [
        ...db.missingUpdates.map(n => `update ${n}`),
        ...db.missingTables.map(t => `${t} (table)`),
        ...db.missingColumns.map(c => `${c} (column)`),
      ]
      return {
        status: 'fail',
        title: 'Some of what your app needs is missing from Supabase.',
        hint: `Missing: ${missing.join(', ')}. If you ask someone for help, share this list with them.`,
      }
    }
  }
}

function testDate(iso: string): string {
  const date = new Date(iso)
  return format(date, isSameYear(date, new Date()) ? 'MMMM d' : 'MMMM d, yyyy')
}

function emailRow(email: EmailCheck): Row {
  switch (email.status) {
    case 'ok':
      return {
        status: 'ok',
        title: `Resend has confirmed that ${email.domain} is yours, so your app can send email from it.`,
      }
    case 'not_configured':
      return {
        status: 'warn',
        title: 'Email isn’t set up yet.',
        hint: 'Go to setup to finish it.',
        link: { href: '/setup', label: 'Open setup' },
      }
    case 'invalid_key':
      return {
        status: 'fail',
        title: 'Resend no longer accepts your app’s key, so your app can’t send email.',
      }
    case 'send_only':
      return email.testedAt
        ? { status: 'ok', title: `Email is working. The last test email was sent on ${testDate(email.testedAt)}.` }
        : { status: 'warn', title: 'The app hasn’t sent a test email yet.' }
    case 'domain_missing':
      return {
        status: 'fail',
        title: `Your club’s domain (${email.domain}) isn’t set up in Resend yet, so your emails may not go out.`,
        hint: 'In Resend, add your domain and finish the steps it gives you.',
        link: RESEND_DOMAINS,
      }
    case 'domain_unverified':
      return {
        status: 'fail',
        title: `Resend hasn’t confirmed that ${email.domain} is yours yet, so your emails may not go out.`,
        hint: 'In Resend, go to your domains to see what’s missing.',
        link: RESEND_DOMAINS,
      }
    case 'error':
      return { status: 'warn', title: 'The app couldn’t check email right now.', hint: email.detail }
  }
}

function cronRow(check: CronCheck): Row {
  const label = CRON_LABELS[check.job]
  switch (check.status) {
    case 'ok': {
      const ran = formatDistanceToNow(new Date(check.lastRunAt as string), { addSuffix: true })
      // The job ran but recorded errors: an email may not have gone out, or may
      // go out twice (#252).
      if (check.lastStatus === 'error') {
        return {
          status: 'warn',
          title: `${label}: last ran ${ran}, but something went wrong.`,
          hint: 'An email may not have gone out, or may go out twice. To see what happened, open your project in Vercel, the service that runs your app, and go to its logs.',
          link: VERCEL,
        }
      }
      return { status: 'ok', title: `${label}: last ran ${ran}.` }
    }
    case 'stale':
      return {
        status: 'warn',
        title: `${label}: hasn’t run in ${formatDistanceToNow(new Date(check.lastRunAt as string))}. It should run every day.`,
        hint: 'Open your project in Vercel, the service that runs your app, and check that its daily tasks are turned on. Vercel calls them cron jobs.',
        link: VERCEL,
      }
    case 'never':
      return {
        status: 'warn',
        title: `${label}: hasn’t run yet.`,
        hint: 'If you just set up your app, this will run within a day. If it still hasn’t run after two days, open your project in Vercel, the service that runs your app, and check that its daily tasks are turned on. Vercel calls them cron jobs.',
        link: VERCEL,
      }
  }
}

/** One row per job, or a single row when the run records couldn't be read. */
function cronRows(cron: CronChecks): (Row & { key: string })[] {
  if (cron.status === 'unavailable') {
    return [{
      key: 'unavailable',
      status: 'warn',
      title: 'The app couldn’t check its daily tasks right now.',
      hint: 'It couldn’t find out when they last ran. If there’s a problem under “Your club’s information”, fix that first.',
    }]
  }
  return cron.jobs.map(c => ({ key: c.job, ...cronRow(c) }))
}

// ── Presentational ────────────────────────────────────────────────────────────

function CheckRow({ status, title, hint, link }: Row) {
  return (
    <div className="flex gap-3">
      <span aria-hidden="true" style={{ color: COLOR[status], fontWeight: 700, lineHeight: '1.5' }}>
        {SYMBOL[status]}
      </span>
      <div className="space-y-1">
        <p className="text-sm">
          <span className="sr-only">{SR_LABEL[status]}: </span>
          {title}
        </p>
        {hint && (
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            {hint}
          </p>
        )}
        {link && (
          <a
            href={link.href}
            className="inline-flex items-center text-sm font-medium underline"
            style={{ color: 'var(--accent)', minHeight: '44px' }}
            {...(link.href.startsWith('https://') && { target: '_blank', rel: 'noopener noreferrer' })}
          >
            {link.label}
            {link.href.startsWith('https://') && <span className="sr-only"> (opens in a new tab)</span>}
          </a>
        )}
      </div>
    </div>
  )
}

/** The email result, with a button to test it once there's a working key to test. */
function EmailResult({ email }: { email: EmailCheck }) {
  const test = useTestEmail()
  const { state } = test
  // What a test from here showed counts straight away, without re-running every check.
  const shown: EmailCheck =
    state.status === 'sent' && email.status !== 'ok'
      ? { status: 'send_only', testedAt: state.testedAt }
      : test.keySaved && email.status === 'invalid_key'
        ? { status: 'send_only', testedAt: null }
        : email
  const canTest = shown.status === 'send_only' || shown.status === 'ok'
  const tested = state.status === 'sent' || (shown.status === 'send_only' && !!shown.testedAt)

  return (
    <div className="space-y-3">
      <CheckRow {...emailRow(shown)} />
      {canTest && !test.askingForKey && (
        <button
          onClick={() => test.send()}
          disabled={state.status === 'sending'}
          className="text-sm px-4 py-2.5 rounded-lg disabled:opacity-50"
          style={{ border: '1px solid var(--border)', color: 'var(--foreground)', minHeight: '44px' }}
        >
          {state.status === 'sending' ? 'Sending…' : tested ? 'Send another test' : 'Send test email'}
        </button>
      )}
      <TestEmailResult test={test} askForKey={shown.status === 'invalid_key' && !shown.keyInVercel} />
      {shown.status === 'invalid_key' && shown.keyInVercel && <KeyInVercel />}
    </div>
  )
}

// ── Panel ─────────────────────────────────────────────────────────────────────

export default function SetupChecks() {
  const [data, setData] = useState<SetupCheckResult | null>(null)
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading')

  const run = useCallback(async () => {
    setState('loading')
    try {
      const res = await fetch('/api/admin/setup-checks', { method: 'POST' })
      if (!res.ok) {
        setState('error')
        return
      }
      setData(await res.json())
      setState('loaded')
    } catch {
      setState('error')
    }
  }, [])

  useEffect(() => {
    run()
  }, [run])

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">Setup checks</h3>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Checks that your app can get to your club’s information, send email, and do its daily
            tasks.
          </p>
        </div>
        <button
          onClick={run}
          disabled={state === 'loading'}
          className="text-sm px-4 py-2.5 rounded-lg shrink-0 disabled:opacity-50"
          style={{
            backgroundColor: 'var(--card)',
            color: 'var(--foreground)',
            border: '1px solid var(--border)',
            minHeight: '44px',
          }}
        >
          {state === 'loading' ? 'Checking…' : 'Check again'}
        </button>
      </div>

      {state === 'loading' && !data && (
        <p className="text-sm" role="status" style={{ color: 'var(--muted)' }}>
          Checking your app…
        </p>
      )}

      {state === 'error' && (
        <p className="text-sm" role="alert" style={{ color: COLOR.fail }}>
          The checks didn’t finish, so anything below may be out of date. Select Check again to try once more.
        </p>
      )}

      {data && (
        <div className="space-y-4" aria-busy={state === 'loading'}>
          <section aria-label="Your club’s information check" className="p-4 space-y-2" style={card}>
            <h4 className="font-semibold">Your club’s information</h4>
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              Your app stores this in a service called Supabase.
            </p>
            <CheckRow {...databaseRow(data.database)} />
            {data.database.status === 'incomplete' && data.database.updateSql && (
              <DatabaseUpdateSteps sql={data.database.updateSql} />
            )}
          </section>

          <section aria-label="Email check" className="p-4 space-y-2" style={card}>
            <h4 className="font-semibold">Email</h4>
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              Your app sends sign-in links and reminders through a service called Resend.
            </p>
            <EmailResult email={data.email} />
          </section>

          <section aria-label="Daily tasks check" className="p-4 space-y-3" style={card}>
            <h4 className="font-semibold">Daily tasks</h4>
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              Every day, your app sends any meeting reminders and rating requests that are due, and
              opens or closes book votes.
            </p>
            <div className="space-y-3">
              {cronRows(data.cron).map(({ key, ...row }) => (
                <CheckRow key={key} {...row} />
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
