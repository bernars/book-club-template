import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { supabaseSecretKey } from './supabase-keys'

/**
 * Server-side Supabase client using the service role key.
 * Bypasses RLS — only use in server-side code (API routes, server actions).
 * Never import this from client components.
 */

let _adminClient: SupabaseClient | undefined

function getAdminClient(): SupabaseClient {
  if (!_adminClient) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = supabaseSecretKey()
    if (!url || !key) {
      throw new Error(
        'Supabase admin credentials are not configured. ' +
          'Copy .env.local.example to .env.local and fill in ' +
          'NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.'
      )
    }
    _adminClient = createClient(url, key)
  }
  return _adminClient
}

export const supabaseAdmin = new Proxy({} as SupabaseClient, {
  get(_target, prop: string | symbol) {
    const client = getAdminClient()
    const value = (client as unknown as Record<string | symbol, unknown>)[prop]
    return typeof value === 'function' ? value.bind(client) : value
  },
})
