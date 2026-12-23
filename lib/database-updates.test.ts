import { it, expect, vi } from 'vitest'
import nextConfig from '../next.config'
import { EXPECTED_MIGRATIONS } from './expected-tables'
import { readUpdateSql } from './database-updates'

it('has the text of every update the app can report missing, in order', async () => {
  const sql = await readUpdateSql([...EXPECTED_MIGRATIONS].reverse())
  const recorded = [...sql!.matchAll(/INSERT INTO public\.applied_migrations \(id\) VALUES \('(\d+)'\)/g)].map(m => m[1])
  expect(recorded).toEqual([...EXPECTED_MIGRATIONS].sort())
})

it('gives nothing, not part of it, when one is not there', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await readUpdateSql(['031', '999'])).toBeNull()
})

// Vercel leaves out files that code only opens by path.
it('is included in what Vercel deploys', () => {
  expect(nextConfig.outputFileTracingIncludes).toEqual({ '/api/admin/setup-checks': ['./supabase/migrations/*.sql'] })
})
