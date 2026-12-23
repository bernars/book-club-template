import type { NextRequest } from 'next/server'
import { completeSignIn, signInFailed } from '@/lib/complete-sign-in'

/**
 * Signs someone in with a link the app emailed (#106). The Sign in button on
 * /auth/confirm posts here. It only answers POST: email scanners open links,
 * and a GET would let them use up the one-time token before the member does.
 */
export async function POST(request: NextRequest) {
  // Another site could post its own token here and sign a visitor in as someone else.
  const from = request.headers.get('origin')
  if (from && from !== new URL(request.url).origin) return signInFailed(request, '1')

  const tokenHash = (await request.formData().catch(() => null))?.get('token_hash')
  if (typeof tokenHash !== 'string' || !tokenHash) return signInFailed(request, '1')

  // 'email' covers a first-ever sign-in too, which Supabase treats as a sign-up.
  return completeSignIn(request, auth => auth.verifyOtp({ token_hash: tokenHash, type: 'email' }))
}
