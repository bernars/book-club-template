/**
 * The app's own address, for links that sign someone in (#106). Null when the
 * app doesn't know it.
 *
 * It comes from the deployment's settings, never from the request. A request
 * can claim any host, and a sign-in link built from that would hand the
 * member's one-time token to whoever sent the request.
 *
 * A Vercel preview uses its own branch address. NEXT_PUBLIC_APP_URL could name
 * the live site there, which uses a different database. Local development has the
 * same problem and no address of its own to use instead, so it gets null.
 */
export function trustedAppUrl(): string | null {
  if (process.env.NODE_ENV === 'development') return null
  if (process.env.VERCEL_ENV === 'preview') {
    return process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : null
  }
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, '')
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  return null
}

/**
 * The app's address for ordinary links in emails. These don't sign anyone in, so
 * local development can use whatever address its settings give.
 */
export function appBaseUrl(): string {
  return trustedAppUrl() ?? (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000')
}
