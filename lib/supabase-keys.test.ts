import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { supabasePublicKey, supabaseSecretKey } from './supabase-keys'

const NAMES = [
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
]
beforeEach(() => NAMES.forEach(name => vi.stubEnv(name, '')))
afterEach(() => vi.unstubAllEnvs())

describe('Supabase keys', () => {
  it('reads the newer names, which are all Vercel fills in', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_x')
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_x')
    expect(supabasePublicKey()).toBe('sb_publishable_x')
    expect(supabaseSecretKey()).toBe('sb_secret_x')
  })

  it('keeps using the older names where a club already has them', () => {
    NAMES.forEach(name => vi.stubEnv(name, name))
    expect(supabasePublicKey()).toBe('NEXT_PUBLIC_SUPABASE_ANON_KEY')
    expect(supabaseSecretKey()).toBe('SUPABASE_SERVICE_ROLE_KEY')
  })

  // A file reading one name directly would work here and break on a new club.
  it('are only read in one place', () => {
    const root = join(__dirname, '..')
    const readers = ['app', 'components', 'lib', '.'].flatMap(dir =>
      readdirSync(join(root, dir), { recursive: dir !== '.' })
        .map(f => join(dir, String(f)))
        .filter(f => /\.tsx?$/.test(f) && !f.includes('.test.')),
    ).filter(f => NAMES.some(name => readFileSync(join(root, f), 'utf-8').includes(`process.env.${name}`)))
    expect(readers).toEqual(['lib/supabase-keys.ts'])
  })
})
