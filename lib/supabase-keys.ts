/**
 * Supabase's two API keys, under either name (#106). Supabase has older names
 * (anon, service_role) and newer ones (publishable, secret). A database created
 * through Vercel fills in only the newer ones.
 *
 * Each name is written out in full because Next.js only puts a NEXT_PUBLIC_
 * value in browser code where it sees the whole name.
 */

/** The key that's safe in the browser. */
export function supabasePublicKey(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
}

/** Server only: this key bypasses every row security rule. */
export function supabaseSecretKey(): string | undefined {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
}
