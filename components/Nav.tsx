'use client'

import { clubName } from '@/lib/utils'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState, useEffect, useRef, useId } from 'react'
import { useMember } from '@/lib/MemberContext'
import { useClubSettings } from '@/lib/ClubSettingsContext'
import { useSignIn } from '@/lib/useSignIn'
import { signInLinkError } from '@/lib/shared-messages'

const links = [
  { href: '/meetings', label: 'Meetings' },
  { href: '/books', label: 'Books' },
]

export default function Nav() {
  const pathname = usePathname()
  const { memberId, memberName, isAdmin, isLoadingAuth, identityUnavailable, clearMember } = useMember()
  const settings = useClubSettings()
  const club = clubName(settings)
  const [signOutAnnouncement, setSignOutAnnouncement] = useState('')

  // Sign-in dropdown state
  const [signInOpen, setSignInOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const profileRef = useRef<HTMLDivElement>(null)
  const [email, setEmail] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const { state: signInState, submit: submitSignIn, reset: resetSignIn, errorMessage: signInError } = useSignIn()
  const dropdownRef = useRef<HTMLDivElement>(null)
  const emailInputRef = useRef<HTMLInputElement>(null)
  const emailInputId = useId()

  // Auto-open with error message if the magic link callback flagged an error
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const message = signInLinkError(params.get('auth_error'))
    if (message) {
      setAuthError(message)
      setSignInOpen(true)
      params.delete('auth_error')
      const newUrl = window.location.pathname + (params.toString() ? `?${params}` : '')
      window.history.replaceState({}, '', newUrl)
    }
  }, [])

  // Close dropdown and reset when the user successfully signs in
  useEffect(() => {
    if (memberId) {
      setSignInOpen(false)
      setEmail('')
      setAuthError(null)
      resetSignIn()
    }
  }, [memberId, resetSignIn])

  // Focus the email input when the dropdown opens
  useEffect(() => {
    if (signInOpen && signInState === 'idle') {
      setTimeout(() => emailInputRef.current?.focus(), 0)
    }
  }, [signInOpen, signInState])

  // Close on click outside
  useEffect(() => {
    if (!signInOpen) return
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setSignInOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [signInOpen])

  // Close on Escape
  useEffect(() => {
    if (!signInOpen) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setSignInOpen(false)
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [signInOpen])

  // Close profile dropdown on outside click
  useEffect(() => {
    if (!profileOpen) return
    function handleClick(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [profileOpen])

  // Close profile dropdown on Escape
  useEffect(() => {
    if (!profileOpen) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setProfileOpen(false)
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [profileOpen])

  async function handleSignInSubmit(e: React.FormEvent) {
    e.preventDefault()
    await submitSignIn(email)
  }

  return (
    <header style={{ borderBottom: '1px solid var(--border)', backgroundColor: 'var(--card)' }}>
      <div className="max-w-2xl mx-auto px-4 py-4 flex items-center justify-between">
        <Link href="/" aria-label={`${club} home`} aria-current={pathname === '/' ? 'page' : undefined} className="text-xl font-bold tracking-tight whitespace-nowrap" style={{ color: 'var(--accent)' }}>
          <span aria-hidden="true">📚</span>
          <span className="hidden sm:inline"> {club}</span>
          <span className="sm:hidden"> B</span>
        </Link>
        <div className="flex items-center gap-1">
          <nav aria-label="Main navigation" className="flex gap-1">
            {[
              ...links,
              // Shown only to admin members. Not a security boundary — /admin
              // and every admin API route re-check server-side.
              ...(isAdmin ? [{ href: '/admin', label: 'Admin' }] : []),
            ].map(({ href, label }) => {
              const active = pathname === href
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className="px-3 py-2.5 rounded text-sm transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'transparent',
                    color: active ? '#fff' : 'var(--muted)',
                    minHeight: '44px',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  {label}
                </Link>
              )
            })}
          </nav>

          {/* Avatar — tap to open profile menu */}
          {memberId && memberName && (
            <div className="relative ml-2" ref={profileRef}>
              <button
                onClick={() => setProfileOpen(prev => !prev)}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                aria-label={`Account menu for ${memberName}`}
                title={`Signed in as ${memberName}`}
                className="rounded-full flex items-center justify-center text-sm font-bold transition-opacity hover:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: '#fff',
                  flexShrink: 0,
                  width: '44px',
                  height: '44px',
                  outlineColor: 'var(--accent)',
                }}
              >
                {memberName.charAt(0).toUpperCase()}
              </button>
              {profileOpen && (
                <div
                  role="menu"
                  aria-label="Account menu"
                  className="absolute right-0 mt-2 rounded-xl py-2 z-50"
                  style={{
                    top: '100%',
                    backgroundColor: 'var(--card)',
                    border: '1px solid var(--border)',
                    minWidth: '160px',
                    boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
                  }}
                >
                  <p
                    className="px-4 py-2 text-xs"
                    style={{ color: 'var(--muted)' }}
                  >
                    Signed in as <strong style={{ color: 'var(--foreground)' }}>{memberName}</strong>
                  </p>
                  <hr style={{ borderColor: 'var(--border)' }} />
                  <button
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false)
                      setSignOutAnnouncement('Signed out')
                      clearMember()
                    }}
                    className="w-full text-left px-4 py-2 text-sm hover:bg-cyan-50"
                    style={{ color: 'var(--foreground)', minHeight: '44px' }}
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Sign in button + dropdown — shown only when signed out. Hidden when
              someone is signed in but can't be looked up (#229). */}
          {!isLoadingAuth && !memberId && !identityUnavailable && (
            <div className="relative ml-2" ref={dropdownRef}>
              <button
                onClick={() => setSignInOpen(prev => !prev)}
                aria-expanded={signInOpen}
                aria-haspopup="dialog"
                className="px-3 rounded text-sm transition-colors whitespace-nowrap"
                style={{
                  border: '1px solid var(--border)',
                  color: 'var(--muted)',
                  minHeight: '44px',
                }}
              >
                Sign in
              </button>

              {signInOpen && (
                <div
                  role="dialog"
                  aria-label="Sign in"
                  className="absolute right-0 mt-2 rounded-xl p-4 space-y-3 z-50"
                  style={{
                    top: '100%',
                    backgroundColor: 'var(--card)',
                    border: '1px solid var(--border)',
                    width: '272px',
                    boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
                  }}
                >
                  {authError && signInState === 'idle' && (
                    <p
                      className="text-sm px-3 py-2 rounded-lg"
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

                  {signInState === 'sent' ? (
                    <p className="text-sm" style={{ color: 'var(--foreground)' }} role="status">
                      We sent a sign-in link to <strong>{email}</strong>. Check your inbox.
                    </p>
                  ) : (
                    <form onSubmit={handleSignInSubmit} className="space-y-3" aria-busy={signInState === 'sending'}>
                      <div>
                        <label
                          htmlFor={emailInputId}
                          className="text-sm block mb-0.5"
                          style={{ color: 'var(--foreground)' }}
                        >
                          Sign in to participate
                        </label>
                        <p className="text-xs" style={{ color: 'var(--muted)' }}>
                          Vote, rate books, RSVP, and more.
                        </p>
                      </div>
                      <input
                        ref={emailInputRef}
                        id={emailInputId}
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        placeholder="Type your email…"
                        required
                        disabled={signInState === 'sending'}
                        className="w-full rounded-lg px-3 py-2 text-sm disabled:opacity-50"
                        style={{
                          border: '1px solid var(--border)',
                          backgroundColor: 'var(--background)',
                          color: 'var(--foreground)',
                          minHeight: '44px',
                        }}
                        aria-invalid={signInState.startsWith('error')}
                      />
                      <button
                        type="submit"
                        disabled={signInState === 'sending' || !email.trim()}
                        className="w-full text-sm px-4 py-2 rounded-lg disabled:opacity-40"
                        style={{ backgroundColor: 'var(--accent)', color: '#fff', minHeight: '44px' }}
                      >
                        {signInState === 'sending' ? 'Sending…' : 'Send sign-in link'}
                      </button>
                      {signInError && (
                        <p className="text-sm" style={{ color: '#dc2626' }} role="alert">
                          {signInError}
                        </p>
                      )}
                    </form>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Screen reader announcement when sign-out completes */}
          <span role="status" aria-live="polite" className="sr-only">
            {signOutAnnouncement}
          </span>
        </div>
      </div>
    </header>
  )
}
