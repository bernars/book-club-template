import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import type { NextRequest, NextResponse } from 'next/server'
import { supabasePublicKey, supabaseSecretKey } from './supabase-keys'

function getCredentials() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = supabasePublicKey()
  if (!url || !key) throw new Error('Supabase credentials not configured')
  return { url, key }
}

/**
 * Server-side Supabase client (Route Handlers + Server Components).
 * Reads/writes session from Next.js cookie store.
 */
export async function createSupabaseServerClient() {
  const { url, key } = getCredentials()
  const cookieStore = await cookies()

  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        } catch {
          // Can't set cookies in a Server Component — safe to ignore,
          // the middleware refresh handles token rotation.
        }
      },
    },
  })
}

/**
 * Middleware Supabase client — reads from request, writes to response.
 */
export function createSupabaseMiddlewareClient(
  request: NextRequest,
  response: NextResponse
) {
  const { url, key } = getCredentials()

  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        )
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        )
      },
    },
  })
}

/**
 * Service-role admin client (server-only). Used for privileged writes
 * like linking auth_user_id to a member after magic link sign-in.
 * Never expose to the browser.
 */
export function createSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = supabaseSecretKey()
  if (!url || !serviceKey) throw new Error('Supabase admin credentials not configured')
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}
