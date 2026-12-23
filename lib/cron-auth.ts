/**
 * Authorises a Vercel cron invocation.
 *
 * Vercel sends the project's CRON_SECRET as an `Authorization: Bearer` header
 * automatically when it invokes a cron path, so the secret never appears in a
 * URL and never needs to live in `vercel.json`. It used to be passed as a query
 * parameter, which meant the live secret was committed to the repo (#174).
 *
 * Fails closed: with no CRON_SECRET configured, nothing is authorised. An
 * unprotected endpoint that mails the whole club is worse than a broken one.
 */
export function isCronRequest(request: Request): boolean {
  const configured = process.env.CRON_SECRET
  if (!configured) return false
  return request.headers.get('authorization') === `Bearer ${configured}`
}
