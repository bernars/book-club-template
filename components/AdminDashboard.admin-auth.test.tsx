import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

// AdminDashboard is rendered only for the admin, who is not a Supabase-authenticated
// user. The browser supabase client (lib/supabase) and lib/data (which also uses it)
// return empty results for unauthenticated callers due to RLS `to authenticated` policies.
// All data reads in admin-facing code must go through API routes using supabaseAdmin.

const src = readFileSync(resolve(__dirname, 'AdminDashboard.tsx'), 'utf-8')

describe('AdminDashboard — admin auth constraints', () => {
  it('does not import the browser supabase client', () => {
    expect(src).not.toMatch(/from ['"]@\/lib\/supabase['"]/)
  })

  it('does not import lib/data (which uses the browser supabase client)', () => {
    expect(src).not.toMatch(/from ['"]@\/lib\/data['"]/)
  })

  it('does not call supabase.from() directly', () => {
    expect(src).not.toMatch(/supabase\.from\(/)
  })
})
