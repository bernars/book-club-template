'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import AdminMessage from '@/components/AdminMessage'

/** Styles and pieces shared by the setup wizard's screens (#216, #106). */

export const eyebrow = 'text-xs font-semibold uppercase tracking-wider'
export const title = 'text-[1.7rem] sm:text-[2rem] font-bold leading-[1.15] tracking-tight'
export const lead = 'text-[0.95rem] leading-relaxed'
export const help = 'text-sm leading-relaxed'
export const label = 'text-sm font-medium'

export const muted: CSSProperties = { color: 'var(--muted)' }
export const input: CSSProperties = {
  width: '100%',
  border: '1px solid var(--border)',
  backgroundColor: 'var(--card)',
  color: 'var(--foreground)',
  borderRadius: '0.625rem',
  padding: '0.7rem 0.85rem',
  minHeight: '48px',
  fontSize: '1rem',
}
export const primaryBtn: CSSProperties = {
  backgroundColor: 'var(--accent)',
  color: '#fff',
  border: 'none',
  borderRadius: '0.625rem',
  padding: '0.7rem 1.35rem',
  minHeight: '48px',
  fontSize: '0.95rem',
  fontWeight: 600,
}
export const secondaryBtn: CSSProperties = {
  backgroundColor: 'transparent',
  color: 'var(--foreground)',
  border: '1px solid var(--border)',
  borderRadius: '0.625rem',
  padding: '0.7rem 1.15rem',
  minHeight: '48px',
  fontSize: '0.95rem',
  fontWeight: 500,
}
export const linkStyle: CSSProperties = {
  color: 'var(--foreground)',
  minHeight: '44px',
  display: 'inline-flex',
  alignItems: 'center',
  background: 'none',
  border: 'none',
  padding: 0,
}
export const errorStyle: CSSProperties = { color: '#dc2626' }

/** A failure to show, and whether signing in again is what would help. */
export type Problem = { message: string; signIn: boolean }

/** An error message, with a way to sign in again when that's what will help. */
export function ProblemMessage({ problem, className = '' }: { problem: Problem; className?: string }) {
  return (
    <div role="alert" className={className}>
      <p className="text-sm leading-relaxed" style={errorStyle}>
        <AdminMessage>{problem.message}</AdminMessage>
      </p>
      {problem.signIn && (
        // A full page load on purpose, not <Link>: it makes the app re-check the
        // sign-in from scratch. A client-side switch would keep the stale
        // "signed-in admin" state, and SetupRedirect would bounce the organizer
        // straight back here.
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href="/" className="text-sm font-medium underline" style={linkStyle}>
          Go to sign in
        </a>
      )}
    </div>
  )
}

/** The wizard's page: what it's for and how far along, above the current screen. */
export function WizardPage({ step, total, children }: { step: number | null; total: number; children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--background)', color: 'var(--foreground)' }}>
      {step !== null && (
        <div className="w-full max-w-md mx-auto px-5 pt-6 pb-3">
          <div className="flex items-baseline justify-between mb-2.5">
            <span className={eyebrow} style={{ color: 'var(--accent)' }}>
              Set up your book club
            </span>
            <span className="text-xs font-medium" style={muted}>
              Step {step} of {total}
            </span>
          </div>
          <div className="flex gap-1.5" aria-hidden="true">
            {Array.from({ length: total }, (_, i) => (
              <div
                key={i}
                className="flex-1 rounded-full transition-colors"
                style={{ height: '5px', backgroundColor: i < step ? 'var(--accent)' : 'var(--border)' }}
              />
            ))}
          </div>
        </div>
      )}
      <div className="w-full max-w-md mx-auto px-5 py-6">{children}</div>
    </div>
  )
}

/** Back is a link at the top of the page, not a button beside Continue. */
export function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-sm font-medium underline mb-3 inline-flex items-center gap-1"
      style={linkStyle}
    >
      <span aria-hidden="true">‹</span> Back
    </button>
  )
}

/** One numbered instruction, with anything it needs (a field, a button) under it. */
export function NumberedStep({ n, text, children }: { n: number; text: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className="shrink-0 inline-flex items-center justify-center rounded-full text-sm font-bold"
        style={{ width: '28px', height: '28px', border: '2px solid var(--accent)', color: 'var(--accent)' }}
      >
        {n}
      </span>
      <div className="flex-1 min-w-0 space-y-2.5 pt-0.5">
        <p className={help}>{text}</p>
        {children}
      </div>
    </li>
  )
}

/** Opens another service in a new tab, so the wizard is still here to come back to. */
export function ExternalButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      style={{ ...secondaryBtn, display: 'inline-flex', alignItems: 'center' }}
    >
      {children}
      <span aria-hidden="true">&nbsp;↗</span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}

/** A value to copy. The field can be selected by hand if the clipboard is blocked. */
export function CopyField({ id, ariaLabel, value }: { id?: string; ariaLabel?: string; value: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard blocked; the field is selectable as a fallback.
    }
  }

  return (
    <div className="flex gap-2">
      <input
        id={id}
        aria-label={ariaLabel}
        readOnly
        value={value}
        placeholder="Loading…"
        onFocus={e => e.currentTarget.select()}
        style={{ ...input, fontFamily: 'ui-monospace, monospace', fontSize: '0.85rem' }}
      />
      <button type="button" onClick={copy} disabled={!value} style={{ ...secondaryBtn, whiteSpace: 'nowrap' }}>
        {copied ? 'Copied ✓' : 'Copy'}
      </button>
    </div>
  )
}

/** A screen's heading. Takes focus when the screen appears, so moving on is
 *  announced rather than silently swapping content under a focused button. */
export function ScreenHeading({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <h1 id="wiz-h" ref={ref} tabIndex={-1} className={title} style={{ outline: 'none' }}>
      {children}
    </h1>
  )
}
