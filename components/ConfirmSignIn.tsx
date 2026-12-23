'use client'

import { useEffect, useState } from 'react'

/**
 * The page a sign-in email opens (#106). Signing in takes a button press because
 * some email services open links to check them, which would use up a one-time
 * link that worked on opening.
 *
 * An ordinary form, so it works before the page's JavaScript has loaded.
 */
export default function ConfirmSignIn({ tokenHash, club }: { tokenHash: string; club: string }) {
  const [signingIn, setSigningIn] = useState(false)

  // Coming back with the browser's Back button can restore the page as it was
  // left, with the button still disabled.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => {
      if (e.persisted) setSigningIn(false)
    }
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])

  return (
    <div className="w-full max-w-md mx-auto px-5 pt-16 pb-10 space-y-6">
      <h1 className="text-[1.7rem] sm:text-[2rem] font-bold leading-[1.15] tracking-tight">
        Finish signing in to {club}
      </h1>
      <form method="post" action="/api/auth/confirm" onSubmit={() => setSigningIn(true)}>
        <input type="hidden" name="token_hash" value={tokenHash} />
        <button
          type="submit"
          disabled={signingIn}
          className="disabled:opacity-50"
          style={{
            backgroundColor: 'var(--accent)',
            color: '#fff',
            borderRadius: '0.625rem',
            padding: '0.7rem 1.35rem',
            minHeight: '48px',
            fontSize: '0.95rem',
            fontWeight: 600,
          }}
        >
          {signingIn ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}
